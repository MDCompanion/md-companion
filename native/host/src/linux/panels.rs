// SPDX-License-Identifier: GPL-3.0-only
//! A handheld's panels, driven directly through KMS and GBM, because there is no window system. Buffers are shown by
//! page flips, so there is no tearing.

use super::sys::*;
use crate::pace::monotonic;
use crate::picture::Window;
use crate::{note, Size};
use core::ffi::CStr;
use core::ptr::null_mut;
use std::cell::{Cell, RefCell};
use std::fs::File;
use std::io::{Error, Read};
use std::os::fd::{AsRawFd, RawFd};
use std::os::unix::fs::OpenOptionsExt;
use std::rc::Rc;
use std::time::Duration;

/// In millimetres, for a panel that reports no size a handheld can have: four inches.
const DIAGONAL: f32 = 101.6;

struct Card {
    file: File,
    gbm: Ptr,
}

impl Card {
    fn fd(&self) -> RawFd {
        self.file.as_raw_fd()
    }
}

impl Drop for Card {
    fn drop(&mut self) {
        // SAFETY: the card is open. `gbm` is not destroyed, because the graphics driver uses it until the process ends.
        unsafe { drmDropMaster(self.fd()) };
    }
}

struct Panel {
    card: Rc<Card>,
    connector: u32,
    crtc: u32,
    /// The index of `crtc` in the card's list.
    index: u32,
    mode: Mode,
    size: Size,
    /// The CRTC's state before this program, to be restored.
    before: *mut Crtc,
    /// The mode is set and the panel shows our buffers.
    on: Cell<bool>,
    surface: Cell<Ptr>,
    /// The surface's buffers, with the id of the framebuffer for each.
    framebuffers: RefCell<Vec<(Ptr, u32)>>,
    /// The buffer on the screen before `shown`, to be released.
    last: Cell<Ptr>,
    shown: Cell<Ptr>,
    /// The buffer whose page flip is pending.
    pending: Cell<Ptr>,
    /// An error was logged. Further ones are not.
    logged: Cell<bool>,
}

impl Panel {
    /// Destroys the surface, if there is one.
    fn destroy_surface(&self) {
        // Removing the active framebuffer disables the CRTC. The next surface needs a modeset.
        self.on.set(false);
        for (_, id) in self.framebuffers.take() {
            // SAFETY: made by `framebuffer`, and removed here only.
            unsafe { drmModeRmFB(self.card.fd(), id) };
        }
        for buffer in [&self.last, &self.shown, &self.pending] {
            buffer.set(null_mut());
        }
        let surface = self.surface.replace(null_mut());
        if !surface.is_null() {
            // SAFETY: made by `handle`, and nothing draws on it now.
            unsafe { gbm_surface_destroy(surface) };
        }
    }

    /// The id of the framebuffer for this buffer, which is created the first time.
    fn framebuffer(&self, buffer: Ptr) -> Option<u32> {
        if let Some((_, id)) = self.framebuffers.borrow().iter().find(|(known, _)| *known == buffer) {
            return Some(*id);
        }
        let (width, height, fd) = (u32::from(self.mode.width), u32::from(self.mode.height), self.card.fd());
        let mut id = 0;
        // SAFETY: the buffer is locked, and the lists have an entry for each of the four planes.
        let failed = unsafe {
            let handles = [gbm_bo_get_handle(buffer) as u32, 0, 0, 0];
            let strides = [gbm_bo_get_stride(buffer), 0, 0, 0];
            let modifiers = [gbm_bo_get_modifier(buffer), 0, 0, 0];
            let offsets = [0; 4];
            let (handles, strides, offsets) = (handles.as_ptr(), strides.as_ptr(), offsets.as_ptr());
            (modifiers[0] == NO_MODIFIER
                || drmModeAddFB2WithModifiers(
                    fd, width, height, XRGB8888, handles, strides, offsets, modifiers.as_ptr(), &mut id, FB_MODIFIERS,
                ) != 0)
                && drmModeAddFB2(fd, width, height, XRGB8888, handles, strides, offsets, &mut id, 0) != 0
        };
        if failed {
            return None;
        }
        self.framebuffers.borrow_mut().push((buffer, id));
        Some(id)
    }

    /// Sets the mode with this framebuffer, or turns the panel off.
    fn set_mode(&self, framebuffer: Option<u32>) -> bool {
        let mut connector = self.connector;
        let fd = self.card.fd();
        // SAFETY: mode and connector live longer than the call.
        let failed = unsafe {
            match framebuffer {
                Some(id) => drmModeSetCrtc(fd, self.crtc, id, 0, 0, &mut connector, 1, &self.mode),
                None => drmModeSetCrtc(fd, self.crtc, 0, 0, 0, null_mut(), 0, core::ptr::null()),
            }
        };
        self.on.set(failed == 0 && framebuffer.is_some());
        failed == 0
    }

    /// The page flip has completed.
    fn flipped(&self) {
        let pending = self.pending.replace(null_mut());
        if !pending.is_null() {
            self.last.set(self.shown.replace(pending));
        }
    }

    /// Shows the buffer just rendered. False asks the renderer to rebuild the surface and redraw.
    fn swapped(&self) -> bool {
        // SAFETY: `eglSwapBuffers` was called just now, and the buffers live as long as the surface.
        let buffer = unsafe {
            let last = self.last.replace(null_mut());
            if !last.is_null() {
                gbm_surface_release_buffer(self.surface.get(), last);
            }
            gbm_surface_lock_front_buffer(self.surface.get())
        };
        if buffer.is_null() {
            return false;
        }
        self.pending.set(buffer);
        let framebuffer = self.framebuffer(buffer);
        if let Some(id) = framebuffer.filter(|_| self.on.get()) {
            // SAFETY: the kernel only returns the pointer in its event.
            let failed = unsafe { drmModePageFlip(self.card.fd(), self.crtc, id, PAGE_FLIP_EVENT, null_mut()) };
            if failed == 0 {
                return true;
            }
        }
        // The first buffer, or a failed flip. Setting the mode takes effect at once.
        if !framebuffer.is_some_and(|id| self.set_mode(Some(id))) {
            if !self.logged.replace(true) {
                note(&format!("panel {}: a picture could not be shown: {}", self.index, Error::last_os_error()));
            }
            // The previous buffer can still be on screen. Keep it locked until teardown.
            self.pending.set(null_mut());
            // SAFETY: we just locked this buffer and the display never accepted it.
            unsafe { gbm_surface_release_buffer(self.surface.get(), buffer) };
            return false;
        }
        self.flipped();
        true
    }
}

impl Drop for Panel {
    fn drop(&mut self) {
        // SAFETY: from `drmModeGetCrtc`, and nothing else uses it. It is not freed, because the program ends now.
        let before = unsafe { self.before.as_ref() };
        match before.filter(|b| b.buffer != 0 && b.mode_valid != 0) {
            Some(before) => {
                let mut connector = self.connector;
                // SAFETY: as in `set_mode`.
                unsafe {
                    drmModeSetCrtc(self.card.fd(), self.crtc, before.buffer, before.x, before.y, &mut connector, 1, &before.mode)
                };
            }
            None => _ = self.set_mode(None),
        }
        self.destroy_surface();
    }
}

struct PanelWindow(Rc<Panel>);

impl Window for PanelWindow {
    /// A new surface each time, because EGL accepts each only once.
    fn handle(&self) -> Ptr {
        let panel = &self.0;
        panel.destroy_surface();
        let (width, height) = (u32::from(panel.mode.width), u32::from(panel.mode.height));
        // SAFETY: the device lives as long as the card, which the panel holds.
        panel.surface.set(unsafe { gbm_surface_create(panel.card.gbm, width, height, XRGB8888, GBM_SCANOUT | GBM_RENDERING) });
        panel.surface.get()
    }

    fn size(&self) -> Size {
        self.0.size
    }

    fn free(&mut self) -> bool {
        self.0.pending.get().is_null()
    }

    fn swapped(&mut self) -> bool {
        self.0.swapped()
    }
}

impl Drop for PanelWindow {
    fn drop(&mut self) {
        self.0.set_mode(None);
        self.0.destroy_surface();
    }
}

pub struct Panels {
    card: Rc<Card>,
    /// The upper one, then the lower one where there is one.
    all: Vec<Rc<Panel>>,
    /// The refresh period of the upper panel, in nanoseconds.
    pub period: i64,
    /// A vblank event was requested and has not arrived.
    asked: bool,
    /// When the next vblank is expected, if the panel gives no event for it.
    due: Option<i64>,
    tick: Option<Tick>,
}

/// The time of a vblank of the upper panel, and the deadline for the next picture, 0 when that is not known.
pub type Tick = (i64, i64);

impl Panels {
    /// Becomes DRM master and finds the panels. An error is a sentence for the log.
    pub fn open() -> Result<Panels, String> {
        const CARD: &str = "/dev/dri/card0";
        let mut options = File::options();
        let file = options.read(true).write(true).custom_flags(NONBLOCK).open(CARD).map_err(|e| format!("{CARD} could not be opened: {e}"))?;
        let fd = file.as_raw_fd();
        // The system's menu may not have released the card yet.
        // SAFETY: the card is open.
        let ours = (0..40).any(|_| unsafe {
            let ours = drmIsMaster(fd) != 0 || drmSetMaster(fd) == 0;
            if !ours {
                std::thread::sleep(Duration::from_millis(50));
            }
            ours
        });
        if !ours {
            return Err("another program holds the panels".into());
        }
        // SAFETY: the card is open.
        let gbm = unsafe { gbm_create_device(fd) };
        if gbm.is_null() {
            return Err("the graphics driver was not found".into());
        }
        let card = Rc::new(Card { file, gbm });
        // SAFETY: the card is open.
        let all = unsafe { find(&card) }?;
        let mode = &all[0].mode;
        let period = i64::from(mode.htotal) * i64::from(mode.vtotal) * 1_000_000 / i64::from(mode.clock.max(1));
        Ok(Panels { card, all, period, asked: false, due: None, tick: None })
    }

    pub fn fd(&self) -> RawFd {
        self.card.fd()
    }

    /// The `EGLNativeDisplayType`.
    pub fn display(&self) -> Ptr {
        self.card.gbm
    }

    pub fn count(&self) -> usize {
        self.all.len()
    }

    /// The panel goes dark when the window is dropped.
    pub fn window(&self, number: usize) -> Option<Box<dyn Window>> {
        self.all.get(number).map(|panel| Box::new(PanelWindow(panel.clone())) as _)
    }

    /// Requests an event at the next vblank.
    pub fn ask_tick(&mut self) {
        if self.asked || self.due.is_some() {
            return;
        }
        // The CRTC's index is in bits 1 to 5.
        let kind = VBLANK_RELATIVE | VBLANK_EVENT | self.all[0].index << 1;
        let mut wait = Vblank { kind, sequence: 1, signal: 0, more: 0 };
        // SAFETY: the kernel writes its reply into `wait`.
        self.asked = self.all[0].on.get() && unsafe { drmWaitVBlank(self.fd(), &mut wait) } == 0;
        if !self.asked {
            self.due = Some(monotonic() + self.period);
        }
    }

    /// How long until the next vblank, if no event will come for it.
    pub fn left(&self) -> Option<Duration> {
        self.due.map(|due| Duration::from_nanos((due - monotonic()).max(0) as u64))
    }

    /// The vblank since the last call, if there was one.
    pub fn tick(&mut self) -> Option<Tick> {
        self.read();
        if let Some(due) = self.due.filter(|due| *due <= monotonic()) {
            (self.tick, self.due) = (Some((due, 0)), None);
        }
        self.tick.take()
    }

    /// Reads the card's events: vblanks and completed page flips.
    pub fn read(&mut self) {
        let mut bytes = [0u8; 1024];
        while let Ok(count @ 1..) = (&self.card.file).read(&mut bytes) {
            let mut left = &bytes[..count];
            while left.len() >= size_of::<DrmEvent>() {
                // SAFETY: `left` is long enough, and any bytes are valid for a `DrmEvent`.
                let event = unsafe { left.as_ptr().cast::<DrmEvent>().read_unaligned() };
                match event.kind {
                    EVENT_VBLANK => {
                        let at = i64::from(event.seconds) * 1_000_000_000 + i64::from(event.micros) * 1000;
                        (self.tick, self.asked) = (Some((at, at + self.period)), false);
                    }
                    EVENT_FLIP_COMPLETE => self.all.iter().filter(|p| p.crtc == event.crtc).for_each(|p| p.flipped()),
                    _ => {}
                }
                left = &left[(event.length as usize).clamp(1, left.len())..];
            }
        }
    }
}

/// Finds up to two connected panels, the upper one first, and a CRTC for each.
///
/// # Safety
/// The card is open.
unsafe fn find(card: &Rc<Card>) -> Result<Vec<Rc<Panel>>, String> {
    // libdrm's arrays have as many entries as it says, and those used here are never freed.
    unsafe fn list<'a, T>(first: *mut T, count: i32) -> &'a [T] {
        if first.is_null() { &[] } else { core::slice::from_raw_parts(first, count.max(0) as usize) }
    }
    let fd = card.fd();
    let resources = drmModeGetResources(fd).as_ref().ok_or("the card has no panels")?;
    let crtcs = list(resources.crtcs, resources.count_crtcs);
    let upper = std::env::var("BANANA_TOP").ok().filter(|name| !name.is_empty()).unwrap_or("DSI-2".into());
    let mut found: Vec<(String, &Connector)> = Vec::new();
    for id in list(resources.connectors, resources.count_connectors) {
        let Some(connector) = drmModeGetConnector(fd, *id).as_ref() else { continue };
        if connector.connection != CONNECTED || connector.count_modes < 1 {
            drmModeFreeConnector(core::ptr::from_ref(connector).cast_mut());
            continue;
        }
        let kind = drmModeGetConnectorTypeName(connector.kind);
        let kind = if kind.is_null() { "Unknown".into() } else { CStr::from_ptr(kind).to_string_lossy() };
        found.push((format!("{kind}-{}", connector.kind_id), connector));
    }
    found.sort_by_key(|(name, _)| *name != upper);
    found.truncate(2);

    let encoder = |id: u32| {
        let encoder = drmModeGetEncoder(fd, id);
        let known = encoder.as_ref().map(|e| (e.crtc, e.possible_crtcs));
        if !encoder.is_null() {
            drmModeFreeEncoder(encoder);
        }
        known
    };
    // Each keeps its current CRTC; one without takes any free one that its encoders can use.
    let mut taken: Vec<Option<u32>> = Vec::new();
    for (_, connector) in &found {
        let now = encoder(connector.encoder).map(|(crtc, _)| crtc).filter(|crtc| *crtc != 0 && !taken.contains(&Some(*crtc)));
        taken.push(now);
    }
    let mut all = Vec::new();
    for (n, (name, connector)) in found.iter().enumerate() {
        if taken[n].is_none() {
            let possible = list(connector.encoders, connector.count_encoders).iter().filter_map(|id| encoder(*id)).fold(0, |all, (_, some)| all | some);
            taken[n] = crtcs.iter().enumerate().find(|(i, crtc)| possible >> i & 1 != 0 && !taken.contains(&Some(**crtc))).map(|(_, crtc)| *crtc);
        }
        let Some(crtc) = taken[n] else { break };
        let before = drmModeGetCrtc(fd, crtc);
        let modes = list(connector.modes, connector.count_modes);
        // The current mode is kept.
        let mode = match before.as_ref().filter(|b| b.mode_valid != 0) {
            Some(before) => before.mode,
            None => *modes.iter().find(|m| m.kind & MODE_PREFERRED != 0).unwrap_or(&modes[0]),
        };
        let diagonal = f32::hypot(connector.mm_width as f32, connector.mm_height as f32);
        let diagonal = if (60.0..190.0).contains(&diagonal) { diagonal } else { DIAGONAL };
        let size = Size {
            width: mode.width.into(),
            height: mode.height.into(),
            per_mm: f32::hypot(mode.width.into(), mode.height.into()) / diagonal,
        };
        note(&format!(
            "panel {n}, {name}: {} by {}, {} times a second, {:.2} dots to a millimetre (it says {} by {} mm)",
            size.width, size.height, mode.refresh, size.per_mm, connector.mm_width, connector.mm_height
        ));
        all.push(Rc::new(Panel {
            card: card.clone(),
            connector: connector.id,
            crtc,
            index: crtcs.iter().position(|c| *c == crtc).unwrap_or(0) as u32,
            mode,
            size,
            before,
            on: Cell::new(false),
            surface: Cell::new(null_mut()),
            framebuffers: RefCell::default(),
            last: Cell::new(null_mut()),
            shown: Cell::new(null_mut()),
            pending: Cell::new(null_mut()),
            logged: Cell::new(false),
        }));
    }
    if all.is_empty() { Err("no panel is connected".into()) } else { Ok(all) }
}
