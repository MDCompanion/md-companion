// SPDX-License-Identifier: GPL-3.0-only
//! Keyboard and the primary pointer, on the thread that owns the window. A key's physical
//! position is independent of the character produced by the active Windows keyboard layout.

use super::{window::tell, Told};
use crate::{gl::Ptr, Event, Screen, Touch};
use std::cell::{Cell, RefCell};

#[link(name = "user32", kind = "raw-dylib")]
extern "system" {
    fn GetFocus() -> Ptr;
    fn IsIconic(window: Ptr) -> i32;
    fn IsWindowEnabled(window: Ptr) -> i32;
    fn IsWindowVisible(window: Ptr) -> i32;
    fn GetCapture() -> Ptr;
    fn SetCapture(window: Ptr) -> Ptr;
    fn ReleaseCapture() -> i32;
    fn GetKeyboardState(keys: *mut u8) -> i32;
    fn ToUnicode(key: u32, scan: u32, keys: *const u8, out: *mut u16, length: i32, flags: u32) -> i32;
}

const WM_SIZE: u32 = 0x0005;
const WM_SETFOCUS: u32 = 0x0007;
const WM_KILLFOCUS: u32 = 0x0008;
const WM_ENABLE: u32 = 0x000a;
const WM_SHOWWINDOW: u32 = 0x0018;
const WM_CANCELMODE: u32 = 0x001f;
const WM_KEYDOWN: u32 = 0x0100;
const WM_KEYUP: u32 = 0x0101;
const WM_SYSKEYDOWN: u32 = 0x0104;
const WM_SYSKEYUP: u32 = 0x0105;
const WM_MOUSEMOVE: u32 = 0x0200;
const WM_LBUTTONDOWN: u32 = 0x0201;
const WM_LBUTTONUP: u32 = 0x0202;
const WM_XBUTTONDOWN: u32 = 0x020b;
const WM_XBUTTONUP: u32 = 0x020c;
const WM_ENTERMENULOOP: u32 = 0x0211;
const WM_EXITMENULOOP: u32 = 0x0212;
const WM_CAPTURECHANGED: u32 = 0x0215;
const WM_APPCOMMAND: u32 = 0x0319;
const VK_BROWSER_BACK: usize = 0xa6;

thread_local! {
    static FOCUSED: Cell<bool> = const { Cell::new(false) };
    static MODAL: Cell<u32> = const { Cell::new(0) };
    static KEYS: RefCell<Vec<&'static str>> = const { RefCell::new(Vec::new()) };
    static DRAG: Cell<Option<[f32; 2]>> = const { Cell::new(None) };
}

fn send(event: Event) {
    tell(Told::Input(event));
}

fn focus(window: Ptr, active: bool) {
    let active = active && MODAL.get() == 0;
    if FOCUSED.replace(active) == active {
        return;
    }
    // On loss the program thread sends LetGo and clears the pads before these key and touch events.
    tell(Told::Focus(active));
    if !active {
        KEYS.with_borrow_mut(|keys| {
            for name in keys.drain(..) {
                send(Event::Key { name, text: None, down: false, alone: true, again: false });
            }
        });
        cancel();
        release(window);
    }
}

fn resume(window: Ptr) {
    // SAFETY: queried only on the owner thread. A closed or hidden window cannot receive input.
    let active = unsafe {
        GetFocus() == window && IsIconic(window) == 0 && IsWindowVisible(window) != 0 && IsWindowEnabled(window) != 0
    };
    focus(window, active);
}

pub(super) fn dialog(window: Ptr, open: bool) {
    // A dialog can itself run a system menu and dispatch focus messages before returning.
    let depth = MODAL.get();
    MODAL.set(if open { depth + 1 } else { depth.saturating_sub(1) });
    resume(window);
}

fn touch(touch: Touch, [x, y]: [f32; 2]) {
    send(Event::Touch { screen: Screen::Main, finger: 0, touch, x, y });
}

fn cancel() {
    if let Some(at) = DRAG.take() {
        touch(Touch::Cancel, at);
    }
}

fn release(window: Ptr) {
    // SAFETY: only release our own capture. This may dispatch WM_CAPTURECHANGED synchronously.
    unsafe {
        if GetCapture() == window {
            ReleaseCapture();
        }
    }
}

fn position(l: isize) -> [f32; 2] {
    // With capture a drag can go outside the window. Both coordinates are signed.
    [f32::from(l as i16), f32::from((l >> 16) as i16)]
}

/// None leaves the message to the window, including Windows' own Alt shortcuts.
pub(super) fn message(window: Ptr, message: u32, w: usize, l: isize) -> Option<isize> {
    match message {
        WM_SETFOCUS => focus(window, true),
        WM_KILLFOCUS => focus(window, false),
        WM_ENTERMENULOOP | WM_EXITMENULOOP => dialog(window, message == WM_ENTERMENULOOP),
        WM_ENABLE if w == 0 => focus(window, false),
        WM_SIZE if w == 1 => focus(window, false), // SIZE_MINIMIZED
        WM_SHOWWINDOW if w == 0 => focus(window, false),
        WM_SIZE | WM_SHOWWINDOW | WM_ENABLE => resume(window),
        WM_CAPTURECHANGED | WM_CANCELMODE => cancel(),
        _ if !FOCUSED.get() => {}
        WM_KEYDOWN | WM_KEYUP | WM_SYSKEYDOWN | WM_SYSKEYUP => {
            let down = matches!(message, WM_KEYDOWN | WM_SYSKEYDOWN);
            let again = down && l & (1 << 30) != 0;
            if w == VK_BROWSER_BACK {
                if down && !again {
                    send(Event::Back);
                }
                return Some(0);
            }
            key(w as u32, ((l >> 16) & 0x1ff) as u32, down, again);
            if matches!(message, WM_KEYDOWN | WM_KEYUP) {
                return Some(0);
            }
        }
        WM_XBUTTONDOWN | WM_XBUTTONUP if w >> 16 == 1 => {
            if message == WM_XBUTTONDOWN {
                send(Event::Back);
            }
            // Do not let DefWindowProc turn the same press into a second Back.
            return Some(1);
        }
        WM_APPCOMMAND if (l >> 16) & 0xfff == 1 => {
            send(Event::Back);
            return Some(1);
        }
        WM_LBUTTONDOWN => {
            cancel();
            // SAFETY: this is the foreground window on the thread receiving the press.
            unsafe {
                SetCapture(window);
                if GetCapture() != window || !FOCUSED.get() {
                    return Some(0);
                }
            }
            let at = position(l);
            DRAG.set(Some(at));
            touch(Touch::Down, at);
            return Some(0);
        }
        WM_MOUSEMOVE if DRAG.get().is_some() => {
            let at = position(l);
            DRAG.set(Some(at));
            touch(Touch::Move, at);
            return Some(0);
        }
        WM_LBUTTONUP if DRAG.take().is_some() => {
            touch(Touch::Up, position(l));
            release(window);
            return Some(0);
        }
        _ => {}
    }
    None
}

fn key(virtual_key: u32, scan: u32, down: bool, again: bool) {
    let Some(name) = name(scan) else { return };
    let held = KEYS.with_borrow_mut(|keys| {
        let held = keys.contains(&name);
        if down && !held && !again {
            keys.push(name);
        } else if !down {
            keys.retain(|&key| key != name);
        }
        held
    });
    if !held && (!down || again) {
        return; // A key held through a dialog can repeat before its first real press here.
    }
    let mut state = [0; 256];
    // SAFETY: Windows writes exactly 256 bytes of keyboard state on success.
    let read = unsafe { GetKeyboardState(state.as_mut_ptr()) != 0 };
    // Control, Alt, left and right Windows. Shift alone still types and operates shortcuts.
    let alone = read && [0x11usize, 0x12, 0x5b, 0x5c].iter().all(|&key| state[key] & 0x80 == 0);
    let text = if down && read {
        let mut out = [0; 8];
        // SAFETY: both arrays cover the requested lengths. This window does not also use
        // TranslateMessage, so dead keys compose once and there is no duplicate WM_CHAR input.
        let n = unsafe { ToUnicode(virtual_key, scan & 0xff, state.as_ptr(), out.as_mut_ptr(), out.len() as i32, 0) };
        if n > 0 {
            char::decode_utf16(out[..n as usize].iter().copied()).next().and_then(Result::ok).filter(|c| !c.is_control())
        } else {
            None
        }
    } else {
        None
    };
    send(Event::Key { name, text, down, alone, again });
}

/// Set 1 scan codes with the extended bit in bit 8. Use the same position names as crate::keys.
fn name(scan: u32) -> Option<&'static str> {
    const NUMBERS: [&str; 10] = [
        "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0",
    ];
    const TOP: [&str; 10] = ["KeyQ", "KeyW", "KeyE", "KeyR", "KeyT", "KeyY", "KeyU", "KeyI", "KeyO", "KeyP"];
    const HOME: [&str; 9] = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK", "KeyL"];
    const BOTTOM: [&str; 7] = ["KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM"];
    const FUNCTION: [&str; 10] = ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10"];
    const NUMPAD: [&str; 13] = [
        "Numpad7", "Numpad8", "Numpad9", "NumpadSubtract", "Numpad4", "Numpad5", "Numpad6",
        "NumpadAdd", "Numpad1", "Numpad2", "Numpad3", "Numpad0", "NumpadDecimal",
    ];
    let code = scan as usize;
    Some(match code {
        0x01 => "Escape",
        0x02..=0x0b => NUMBERS[code - 0x02],
        0x0c => "Minus",
        0x0d => "Equal",
        0x0e => "Backspace",
        0x0f => "Tab",
        0x10..=0x19 => TOP[code - 0x10],
        0x1a => "BracketLeft",
        0x1b => "BracketRight",
        0x1c => "Enter",
        0x1d => "ControlLeft",
        0x1e..=0x26 => HOME[code - 0x1e],
        0x27 => "Semicolon",
        0x28 => "Quote",
        0x29 => "Backquote",
        0x2a => "ShiftLeft",
        0x2b => "Backslash",
        0x2c..=0x32 => BOTTOM[code - 0x2c],
        0x33 => "Comma",
        0x34 => "Period",
        0x35 => "Slash",
        0x36 => "ShiftRight",
        0x37 => "NumpadMultiply",
        0x38 => "AltLeft",
        0x39 => "Space",
        0x3b..=0x44 => FUNCTION[code - 0x3b],
        0x47..=0x53 => NUMPAD[code - 0x47],
        0x56 => "IntlBackslash",
        0x57 => "F11",
        0x58 => "F12",
        0x11c => "NumpadEnter",
        0x11d => "ControlRight",
        0x135 => "NumpadDivide",
        0x138 => "AltRight",
        0x147 => "Home",
        0x148 => "ArrowUp",
        0x149 => "PageUp",
        0x14b => "ArrowLeft",
        0x14d => "ArrowRight",
        0x14f => "End",
        0x150 => "ArrowDown",
        0x151 => "PageDown",
        0x152 => "Insert",
        0x153 => "Delete",
        0x15d => "ContextMenu",
        _ => return None,
    })
}

#[test]
fn extended_keys_and_drag_coordinates_keep_their_meaning() {
    assert_eq!(name(0x2c), Some("KeyZ"));
    assert_eq!(name(0x1c), Some("Enter"));
    assert_eq!(name(0x11c), Some("NumpadEnter"));
    assert_eq!(name(0x4b), Some("Numpad4"));
    assert_eq!(name(0x14b), Some("ArrowLeft"));
    assert_eq!(position(0xfffe_ffff_u32 as isize), [-1.0, -2.0]);
}
