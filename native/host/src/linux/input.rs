// SPDX-License-Identifier: GPL-3.0-only
//! Buttons, sticks and touch screens through evdev. The devices are not grabbed, because the system reads its own keys
//! from them.

use super::sys::*;
use crate::pad::{self, Axes, Pads};
use crate::{note, Event, Screen, Size, Touch};
use core::ffi::{c_int, c_ulong};
use std::fs::{read_dir, File};
use std::io::{ErrorKind, Read};
use std::os::fd::{AsRawFd, FromRawFd, RawFd};
use std::os::unix::fs::OpenOptionsExt;

/// The kernel names the four face buttons by position, `pad` by the letters on these handhelds: A on the right, B below.
const BUTTONS: [(u16, u32); 16] = [
    (0x130, pad::B),
    (0x131, pad::A),
    (0x133, pad::X),
    (0x134, pad::Y),
    (0x136, pad::L1),
    (0x137, pad::R1),
    (0x138, pad::L2),
    (0x139, pad::R2),
    (0x13a, pad::SELECT),
    (0x13b, pad::START),
    (0x13d, pad::L3),
    (0x13e, pad::R3),
    (0x220, pad::UP),
    (0x221, pad::DOWN),
    (0x222, pad::LEFT),
    (0x223, pad::RIGHT),
];
/// The button labelled F.
const BTN_MODE: u16 = 0x13c;

const EV_SYN: u16 = 0;
const EV_KEY: u16 = 1;
const EV_ABS: u16 = 3;
const SYN_REPORT: u16 = 0;
const SYN_DROPPED: u16 = 3;

const X: u16 = 0;
const Y: u16 = 1;
const Z: u16 = 2;
const RX: u16 = 3;
const RY: u16 = 4;
const RZ: u16 = 5;
const HAT_X: u16 = 0x10;
const HAT_Y: u16 = 0x11;
const STICKS: [u16; 8] = [X, Y, Z, RX, RY, RZ, HAT_X, HAT_Y];
const MT_SLOT: u16 = 0x2f;
const MT_X: u16 = 0x35;
const MT_Y: u16 = 0x36;
const MT_ID: u16 = 0x39;

/// `struct input_event` on a 64-bit system.
#[repr(C)]
#[derive(Clone, Copy)]
struct InputEvent {
    time: [i64; 2],
    kind: u16,
    code: u16,
    value: i32,
}

/// `struct input_absinfo`.
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct AbsInfo {
    value: i32,
    least: i32,
    most: i32,
    more: [i32; 3],
}

impl AbsInfo {
    /// `value` scaled to 0 to 1.
    fn scale(&self, value: i32) -> f32 {
        let whole = (self.most - self.least).max(1) as f32;
        ((value - self.least) as f32 / whole).clamp(0.0, 1.0)
    }
}

/// An evdev request that reads a `T`: `_IOR('E', number, T)`.
fn evioc<T>(fd: RawFd, number: u32, out: &mut T) -> bool {
    let request = 2 << 30 | (size_of::<T>() as u32) << 16 | 0x45 << 8 | number;
    // SAFETY: the kernel writes no more than the size in the request.
    unsafe { ioctl(fd, c_ulong::from(request), out as *mut T) >= 0 }
}

fn has(bits: &[u8], bit: u16) -> bool {
    bits[usize::from(bit / 8)] >> (bit % 8) & 1 != 0
}

/// `EVIOCGABS`.
fn abs_info(fd: RawFd, code: u16) -> AbsInfo {
    let mut info = AbsInfo::default();
    evioc(fd, 0x40 + u32::from(code), &mut info);
    info
}

#[derive(Clone, Copy, Default)]
struct Finger {
    /// The kernel's tracking id; None while no finger touches.
    id: Option<i32>,
    /// `id` at the last report.
    was: Option<i32>,
    x: i32,
    y: i32,
    moved: bool,
}

enum Kind {
    Pad {
        /// For each of `STICKS`; the range of a missing axis is empty.
        ranges: [AbsInfo; STICKS.len()],
        /// `BTN_MODE` is held.
        mode: bool,
    },
    TouchScreen {
        screen: Screen,
        size: Size,
        ranges: [AbsInfo; 2],
        fingers: [Finger; 10],
        slot: usize,
    },
}

struct Device {
    file: File,
    name: String,
    /// The id that the program sees.
    number: i32,
    kind: Kind,
    /// The kernel dropped events (`SYN_DROPPED`): everything up to the next report is ignored.
    dropped: bool,
}

pub enum Action {
    Event(Event),
    /// F and Start together.
    Leave,
}

pub struct Input {
    devices: Vec<Device>,
    pub pads: Pads,
    /// An inotify descriptor that watches `/dev/input`.
    watch: Option<File>,
    /// How many devices were opened so far.
    count: i32,
    touch_screens: Vec<(Screen, Size)>,
}

impl Input {
    /// `touch_screens`: the panels, the upper one first.
    pub fn new(touch_screens: Vec<(Screen, Size)>) -> Input {
        // SAFETY: nothing else owns the new file descriptor, and the path ends in a zero byte.
        let watch = unsafe {
            let fd = inotify_init1(NONBLOCK | CLOEXEC);
            (fd >= 0).then(|| {
                inotify_add_watch(fd, c"/dev/input".as_ptr(), IN_CREATE | IN_ATTRIB);
                File::from_raw_fd(fd)
            })
        };
        Input { devices: Vec::new(), pads: Pads::new(), watch, count: 0, touch_screens }
    }

    pub fn fds(&self) -> impl Iterator<Item = RawFd> + '_ {
        self.watch.iter().chain(self.devices.iter().map(|d| &d.file)).map(|file| file.as_raw_fd())
    }

    /// Opens the devices connected since the last call.
    pub fn open_new(&mut self, tell: &mut dyn FnMut(Action)) {
        let mut names: Vec<String> = read_dir("/dev/input").into_iter().flatten().flatten().filter_map(|e| e.file_name().into_string().ok()).collect();
        names.retain(|name| name.starts_with("event") && !self.devices.iter().any(|d| d.name == *name));
        names.sort_by_key(|name| (name.len(), name.clone()));
        for name in names {
            let options = File::options().read(true).custom_flags(NONBLOCK).open(format!("/dev/input/{name}"));
            let Ok(file) = options else { continue };
            let fd = file.as_raw_fd();
            let (mut keys, mut axes, mut label) = ([0u8; 96], [0u8; 8], [0u8; 128]);
            // `EVIOCGBIT` and `EVIOCGNAME`.
            evioc(fd, 0x20 + u32::from(EV_KEY), &mut keys);
            evioc(fd, 0x20 + u32::from(EV_ABS), &mut axes);
            evioc(fd, 0x06, &mut label);
            let label = String::from_utf8_lossy(&label).trim_end_matches('\0').to_string();
            let kind = if has(&keys, BUTTONS[0].0) {
                let ranges = STICKS.map(|code| if has(&axes, code) { abs_info(fd, code) } else { AbsInfo::default() });
                Kind::Pad { ranges, mode: false }
            } else if has(&axes, MT_X) && has(&axes, MT_ID) {
                // The bus of the lower touch screen tells the two apart.
                let lower = std::env::var("BANANA_TOUCH").ok().filter(|bus| !bus.is_empty()).unwrap_or("fe5e0000.i2c".into());
                let path = std::fs::canonicalize(format!("/sys/class/input/{name}")).unwrap_or_default();
                let which = usize::from(path.to_string_lossy().contains(&lower)).min(self.touch_screens.len() - 1);
                let (screen, size) = self.touch_screens[which];
                let ranges = [abs_info(fd, MT_X), abs_info(fd, MT_Y)];
                Kind::TouchScreen { screen, size, ranges, fingers: Default::default(), slot: 0 }
            } else {
                continue;
            };
            let use_ = match &kind {
                Kind::Pad { .. } => "buttons".to_string(),
                Kind::TouchScreen { screen, .. } => format!("touch, {screen:?}"),
            };
            note(&format!("input {name}, {label}: {use_}"));
            self.count += 1;
            if matches!(kind, Kind::Pad { .. }) {
                tell(Action::Event(Event::Controller { pad: self.count, name: Some(label) }));
            }
            let mut device = Device { file, name, number: self.count, kind, dropped: false };
            if matches!(device.kind, Kind::Pad { .. }) {
                // What it holds already is no press.
                device.resync(&mut self.pads, &mut |_| {});
                tell(Action::Event(Event::LetGo(None)));
            } else {
                device.resync(&mut self.pads, tell);
            }
            self.devices.push(device);
        }
    }

    pub fn read(&mut self, tell: &mut dyn FnMut(Action)) {
        let pads = &mut self.pads;
        self.devices.retain_mut(|device| device.read(pads, tell));
        // Only now, because a device that was reconnected may have the name of one just removed.
        let mut some = [0u8; 4096];
        if self.watch.as_mut().is_some_and(|watch| watch.read(&mut some).is_ok()) {
            self.open_new(tell);
        }
    }
}

impl Device {
    /// False when the device was disconnected.
    fn read(&mut self, pads: &mut Pads, tell: &mut dyn FnMut(Action)) -> bool {
        const ONE: usize = size_of::<InputEvent>();
        let mut bytes = [0u8; 64 * ONE];
        loop {
            let count = match self.file.read(&mut bytes) {
                Ok(count @ 1..) => count,
                Err(why) if why.kind() == ErrorKind::WouldBlock => return true,
                Err(why) if why.kind() == ErrorKind::Interrupted => continue,
                _ => {
                    if let Some(change) = pads.gone(self.number) {
                        tell(Action::Event(Event::LetGo(Some(self.number))));
                        change.events().for_each(|event| tell(Action::Event(event)));
                    }
                    if matches!(self.kind, Kind::Pad { .. }) {
                        tell(Action::Event(Event::Controller { pad: self.number, name: None }));
                    }
                    return false;
                }
            };
            for one in bytes[..count].chunks_exact(ONE) {
                // SAFETY: the chunk has the size of an `InputEvent`, and any bytes are valid for it.
                self.take(unsafe { one.as_ptr().cast::<InputEvent>().read_unaligned() }, pads, tell);
            }
        }
    }

    fn take(&mut self, input: InputEvent, pads: &mut Pads, tell: &mut dyn FnMut(Action)) {
        match (input.kind, input.code) {
            (EV_SYN, SYN_DROPPED) => self.dropped = true,
            (EV_SYN, SYN_REPORT) if core::mem::take(&mut self.dropped) => self.resync(pads, tell),
            (EV_SYN, SYN_REPORT) => self.touches(tell),
            _ if self.dropped => {}
            // 2 is a repeat of a key that is held.
            (EV_KEY, code) if input.value != 2 => self.key(code, input.value != 0, pads, tell),
            (EV_ABS, code) => self.axis(code, input.value, pads, tell),
            _ => {}
        }
    }

    fn key(&mut self, code: u16, down: bool, pads: &mut Pads, tell: &mut dyn FnMut(Action)) {
        let Kind::Pad { mode, .. } = &mut self.kind else { return };
        if code == BTN_MODE && *mode != down {
            *mode = down;
            if down {
                tell(Action::Event(Event::Back));
            }
        }
        let Some((_, button)) = BUTTONS.iter().find(|(c, _)| *c == code) else { return };
        if *mode && down && *button == pad::START {
            return tell(Action::Leave);
        }
        pads.key(self.number, *button, down).events().for_each(|event| tell(Action::Event(event)));
    }

    fn axis(&mut self, code: u16, value: i32, pads: &mut Pads, tell: &mut dyn FnMut(Action)) {
        match &mut self.kind {
            Kind::Pad { ranges, .. } => {
                let Some(at) = STICKS.iter().position(|c| *c == code) else { return };
                ranges[at].value = value;
                let exists = |n: usize| ranges[n].most > ranges[n].least;
                let trigger = |n: usize| if exists(n) { ranges[n].scale(ranges[n].value) } else { 0.0 };
                let stick = |n: usize| if exists(n) { trigger(n) * 2.0 - 1.0 } else { 0.0 };
                // If the right stick is on RX and RY, then Z and RZ are the triggers.
                let (right, triggers) =
                    if exists(3) { ([stick(3), stick(4)], [trigger(2), trigger(5)]) } else { ([stick(2), stick(5)], [0.0; 2]) };
                let axes = Axes { sticks: [stick(0), stick(1), right[0], right[1]], hat: [stick(6), stick(7)], triggers };
                pads.axes(self.number, &axes).events().for_each(|event| tell(Action::Event(event)));
            }
            Kind::TouchScreen { fingers, slot, .. } => match code {
                MT_SLOT => *slot = (value.max(0) as usize).min(fingers.len() - 1),
                MT_ID => fingers[*slot].id = (value >= 0).then_some(value),
                MT_X => (fingers[*slot].x, fingers[*slot].moved) = (value, true),
                MT_Y => (fingers[*slot].y, fingers[*slot].moved) = (value, true),
                _ => {}
            },
        }
    }

    /// Sends what the fingers did since the last report.
    fn touches(&mut self, tell: &mut dyn FnMut(Action)) {
        let Kind::TouchScreen { screen, size, ranges, fingers, .. } = &mut self.kind else { return };
        for (n, finger) in fingers.iter_mut().enumerate() {
            let (x, y) = (ranges[0].scale(finger.x) * size.width as f32, ranges[1].scale(finger.y) * size.height as f32);
            let mut send = |touch| tell(Action::Event(Event::Touch { screen: *screen, finger: n as i32, touch, x, y }));
            let moved = core::mem::take(&mut finger.moved);
            // One finger may be lifted and another put down in the same slot within one report.
            if finger.was != finger.id {
                if finger.was.is_some() {
                    send(Touch::Up);
                }
                if finger.id.is_some() {
                    send(Touch::Down);
                }
                finger.was = finger.id;
            } else if moved && finger.id.is_some() {
                send(Touch::Move);
            }
        }
    }

    /// Reads the device's current state from the kernel: at the start, and after events were dropped.
    fn resync(&mut self, pads: &mut Pads, tell: &mut dyn FnMut(Action)) {
        let fd = self.file.as_raw_fd();
        match &mut self.kind {
            Kind::TouchScreen { fingers, slot, .. } => {
                // Events report only changes, so the current slot and positions must be known.
                *slot = (abs_info(fd, MT_SLOT).value.max(0) as usize).min(fingers.len() - 1);
                // `EVIOCGMTSLOTS`: the code, which the kernel leaves as it is, then a value for each slot.
                let [mut x, mut y] = [MT_X, MT_Y].map(|code| {
                    let mut slots = [0; 11];
                    slots[0] = i32::from(code);
                    evioc(fd, 0x0a, &mut slots);
                    slots.into_iter().skip(1)
                });
                for finger in fingers.iter_mut() {
                    (finger.id, finger.x, finger.y) = (None, x.next().unwrap_or(0), y.next().unwrap_or(0));
                }
                self.touches(tell);
            }
            Kind::Pad { mode, .. } => {
                // `EVIOCGKEY`.
                let mut keys = [0u8; 96];
                evioc(fd, 0x18, &mut keys);
                *mode = has(&keys, BTN_MODE);
                for (code, button) in BUTTONS {
                    // Start may still be held from the system menu that started the program.
                    self.key(code, button != pad::START && has(&keys, code), pads, tell);
                }
                for code in STICKS {
                    let now: c_int = abs_info(fd, code).value;
                    self.axis(code, now, pads, tell);
                }
            }
        }
    }
}
