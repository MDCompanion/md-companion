// SPDX-License-Identifier: GPL-3.0-only
//! The window and its messages, as the Windows headers declare them.

use super::{folder, input, Told};
use crate::gl::Ptr;
use crate::{picture, Size};
use core::ptr::{null, null_mut};
use std::cell::OnceCell;
use std::io::Error;
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::time::Duration;

type Procedure = unsafe extern "system" fn(Ptr, u32, usize, isize) -> isize;

/// `WNDCLASSEXW`.
#[repr(C)]
struct Class {
    size: u32,
    style: u32,
    procedure: Procedure,
    class_extra: i32,
    window_extra: i32,
    instance: Ptr,
    icon: Ptr,
    cursor: Ptr,
    background: Ptr,
    menu: *const u16,
    name: *const u16,
    small_icon: Ptr,
}

/// `MSG`.
#[repr(C)]
struct Message {
    window: Ptr,
    message: u32,
    w: usize,
    l: isize,
    time: u32,
    point: [i32; 2],
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Rect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

#[link(name = "user32", kind = "raw-dylib")]
extern "system" {
    fn SetProcessDpiAwarenessContext(context: Ptr) -> i32;
    fn LoadCursorW(instance: Ptr, name: *const u16) -> Ptr;
    fn RegisterClassExW(class: *const Class) -> u16;
    fn CreateWindowExW(
        extended: u32,
        class: *const u16,
        title: *const u16,
        style: u32,
        x: i32,
        y: i32,
        width: i32,
        height: i32,
        parent: Ptr,
        menu: Ptr,
        instance: Ptr,
        extra: Ptr,
    ) -> Ptr;
    fn ShowWindow(window: Ptr, how: i32) -> i32;
    fn SetWindowPos(window: Ptr, after: Ptr, x: i32, y: i32, width: i32, height: i32, flags: u32) -> i32;
    fn DestroyWindow(window: Ptr) -> i32;
    fn IsWindow(window: Ptr) -> i32;
    fn IsIconic(window: Ptr) -> i32;
    fn GetMessageW(message: *mut Message, window: Ptr, first: u32, last: u32) -> i32;
    fn PeekMessageW(message: *mut Message, window: Ptr, first: u32, last: u32, flags: u32) -> i32;
    fn DispatchMessageW(message: *const Message) -> isize;
    fn DefWindowProcW(window: Ptr, message: u32, w: usize, l: isize) -> isize;
    fn PostMessageW(window: Ptr, message: u32, w: usize, l: isize) -> i32;
    fn PostQuitMessage(code: i32);
    fn ValidateRect(window: Ptr, rect: *const Rect) -> i32;
    fn GetClientRect(window: Ptr, rect: *mut Rect) -> i32;
    fn GetDpiForWindow(window: Ptr) -> u32;
    fn MessageBoxW(owner: Ptr, text: *const u16, title: *const u16, kind: u32) -> i32;
}

#[link(name = "kernel32", kind = "raw-dylib")]
extern "system" {
    fn GetModuleHandleW(name: *const u16) -> Ptr;
}

const PER_MONITOR_AWARE_V2: isize = -4;
/// The window has one device context for good, which the program's thread draws with.
const CS_OWNDC: u32 = 0x20;
const IDC_ARROW: usize = 32512;
const WS_OVERLAPPEDWINDOW: u32 = 0x00CF_0000;
/// Both are needed for OpenGL.
const WS_CLIP: u32 = 0x0200_0000 | 0x0400_0000;
const CW_USEDEFAULT: i32 = i32::MIN;
const SW_SHOWNORMAL: i32 = 1;
const SWP_NOZORDER: u32 = 4;
const SWP_NOACTIVATE: u32 = 0x10;
const MB_ICONERROR: u32 = 0x10;

const WM_DESTROY: u32 = 0x0002;
const WM_SIZE: u32 = 0x0005;
const WM_PAINT: u32 = 0x000F;
const WM_CLOSE: u32 = 0x0010;
const WM_ENDSESSION: u32 = 0x0016;
const PM_QS_SENDMESSAGE: u32 = 0x0040 << 16;
const WM_ERASEBKGND: u32 = 0x0014;
const WM_ACTIVATEAPP: u32 = 0x001C;
const WM_DPICHANGED: u32 = 0x02E0;
const WM_APP: u32 = 0x8000;
/// From the program's thread: the window can be shown.
pub const READY: u32 = WM_APP;
/// From the program's thread: it no longer uses the window.
pub const DONE: u32 = WM_APP + 1;
/// From the program's thread: the player is to choose a folder. `w` is the tag of the question.
pub const PICK_FOLDER: u32 = WM_APP + 2;

const TITLE: &str = "MD Companion";

thread_local! {
    /// The way to the program's thread, for `procedure`, which Windows calls on the thread that made the window.
    static TELL: OnceCell<Sender<Told>> = const { OnceCell::new() };
    static CLOSED: OnceCell<Receiver<()>> = const { OnceCell::new() };
}

pub(super) fn tell(told: Told) {
    // After the program's thread has ended nobody listens.
    let _ = TELL.with(|tell| tell.get().map(|tell| tell.send(told)));
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

/// Makes the window, hidden. This thread has to `serve` it.
pub fn open(tell: Sender<Told>) -> Result<Ptr, String> {
    let _ = TELL.with(|cell| cell.set(tell));
    let (name, title) = (wide("MDCompanion"), wide(TITLE));
    // SAFETY: the structure and both strings outlive the calls, and `procedure` has the signature that Windows wants.
    unsafe {
        // Without this Windows would stretch the picture on a screen with large text.
        SetProcessDpiAwarenessContext(PER_MONITOR_AWARE_V2 as Ptr);
        let instance = GetModuleHandleW(null());
        let class = Class {
            size: size_of::<Class>() as u32,
            style: CS_OWNDC,
            procedure,
            class_extra: 0,
            window_extra: 0,
            instance,
            icon: null_mut(),
            cursor: LoadCursorW(null_mut(), IDC_ARROW as *const u16),
            background: null_mut(),
            menu: null(),
            name: name.as_ptr(),
            small_icon: null_mut(),
        };
        if RegisterClassExW(&class) == 0 {
            return Err(format!("no window class: {}", Error::last_os_error()));
        }
        let window = CreateWindowExW(
            0,
            name.as_ptr(),
            title.as_ptr(),
            WS_OVERLAPPEDWINDOW | WS_CLIP,
            CW_USEDEFAULT,
            CW_USEDEFAULT,
            CW_USEDEFAULT,
            CW_USEDEFAULT,
            null_mut(),
            null_mut(),
            instance,
            null_mut(),
        );
        if window.is_null() { Err(format!("no window: {}", Error::last_os_error())) } else { Ok(window) }
    }
}

/// Handles this thread's messages until the window is gone.
pub fn serve(closed: Receiver<()>) {
    CLOSED.with(|cell| { let _ = cell.set(closed); });
    let mut message = Message { window: null_mut(), message: 0, w: 0, l: 0, time: 0, point: [0; 2] };
    // SAFETY: the structure has room for the message, and only a message that was read is passed on.
    unsafe {
        while GetMessageW(&mut message, null_mut(), 0, 0) > 0 {
            DispatchMessageW(&message);
        }
    }
}

/// # Safety
/// Only Windows calls this, with the parameters that belong to the message.
unsafe extern "system" fn procedure(window: Ptr, message: u32, w: usize, l: isize) -> isize {
    if let Some(answer) = input::message(window, message, w, l) {
        return answer;
    }
    match message {
        WM_SIZE => tell(Told::Screen),
        WM_PAINT => {
            // `BeginPaint` would use the device context, which belongs to the other thread.
            ValidateRect(window, null());
            tell(Told::Screen);
        }
        // Nothing is erased, because the picture covers the whole window.
        WM_ERASEBKGND => return 1,
        WM_DPICHANGED => {
            // The size that Windows suggests for the new screen.
            let to = *(l as *const Rect);
            let flags = SWP_NOZORDER | SWP_NOACTIVATE;
            SetWindowPos(window, null_mut(), to.left, to.top, to.right - to.left, to.bottom - to.top, flags);
            tell(Told::Screen);
        }
        // Not for the program's own dialogs. It also comes once as the window is first shown.
        WM_ACTIVATEAPP if w != 0 => tell(Told::Front),
        // The window stays until the program has written its files and sends `DONE`.
        WM_CLOSE => tell(Told::Close),
        // A cancelled shutdown changes nothing. On logoff Windows can end the process as soon as we return.
        WM_ENDSESSION if w != 0 => {
            tell(Told::Close);
            CLOSED.with(|cell| {
                let Some(closed) = cell.get() else { return };
                // Let synchronous calls from the renderer finish. Do not dispatch queued input or destroy
                // the window here. The channel disconnects after the app and the graphics have shut down.
                while let Err(RecvTimeoutError::Timeout) = closed.recv_timeout(Duration::from_millis(10)) {
                    let mut message = core::mem::MaybeUninit::<Message>::uninit();
                    PeekMessageW(message.as_mut_ptr(), null_mut(), 0, 0, PM_QS_SENDMESSAGE);
                }
            });
        }
        READY => {
            ShowWindow(window, SW_SHOWNORMAL);
        }
        DONE => {
            DestroyWindow(window);
        }
        PICK_FOLDER => {
            input::dialog(window, true);
            let place = folder::pick(window).unwrap_or_else(|why| {
                say_over(window, &why);
                None
            });
            input::dialog(window, false);
            tell(Told::Picked { tag: w as u16, place });
            // If the program ended meanwhile, the dialog may have taken the message that ends `serve`.
            if IsWindow(window) == 0 {
                PostQuitMessage(0);
            }
        }
        WM_DESTROY => PostQuitMessage(0),
        _ => return DefWindowProcW(window, message, w, l),
    }
    0
}

pub fn post(window: Ptr, message: u32, w: usize) -> bool {
    // SAFETY: any thread may post, and a window that is gone is only an error.
    unsafe { PostMessageW(window, message, w, 0) != 0 }
}

/// The size of the window's inside; none while it is minimised.
pub fn size(window: Ptr) -> Option<Size> {
    // A minimised window may retain its previous client dimensions.
    if unsafe { IsIconic(window) } != 0 {
        return None;
    }
    let mut inside = Rect::default();
    // SAFETY: there is room for the answer, any thread may ask, and a window that is gone is only an error.
    let (read, dpi) = unsafe { (GetClientRect(window, &mut inside), GetDpiForWindow(window)) };
    let Rect { right: width, bottom: height, .. } = inside;
    (read != 0 && dpi > 0 && width > 0 && height > 0).then(|| Size { width, height, per_mm: dpi as f32 / 25.4 })
}

/// A plain message, until the player closes it.
pub fn say(text: &str) {
    say_over(null_mut(), text);
}

/// The same in front of the window `owner`, which takes no input meanwhile.
fn say_over(owner: Ptr, text: &str) {
    let (text, title) = (wide(text), wide(TITLE));
    // SAFETY: both strings end with 0 and outlive the call, and an owner that is gone is only an error.
    unsafe { MessageBoxW(owner, text.as_ptr(), title.as_ptr(), MB_ICONERROR) };
}

/// The window as the renderer sees it.
pub struct Pane {
    pub handle: Ptr,
    pub size: Size,
}

impl picture::Window for Pane {
    fn handle(&self) -> Ptr {
        self.handle
    }

    fn size(&self) -> Size {
        self.size
    }

    /// Nothing is drawn while the window is minimised. Restoring it asks for a new picture.
    fn free(&mut self) -> bool {
        size(self.handle).is_some()
    }
}
