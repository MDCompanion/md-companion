// SPDX-License-Identifier: GPL-3.0-only
//! The graphics driver's own OpenGL, behind the names of the EGL functions that `picture` calls. The EGL display is a
//! `Display`, the native window a window handle, and a surface the window's device context.

#![allow(non_snake_case)]

use crate::gl::{find, glDisable, load, Ptr};
use crate::note;
use core::ffi::{c_char, CStr};
use core::ptr::null_mut;
use std::cell::Cell;
use std::io::Error;

/// `PIXELFORMATDESCRIPTOR`.
#[repr(C)]
struct PixelFormat {
    size: u16,
    version: u16,
    flags: u32,
    kind: u8,
    colour_bits: u8,
    /// Bits and shifts of the single colours, and buffers that are not used here.
    more: [u8; 18],
    masks: [u32; 3],
}
const _: () = assert!(size_of::<PixelFormat>() == 40);

/// To a window, by OpenGL, with two buffers and no need for a depth buffer.
const PFD_FLAGS: u32 = 0x4 | 0x20 | 0x1 | 0x2000_0000;

#[link(name = "user32", kind = "raw-dylib")]
extern "system" {
    fn GetDC(window: Ptr) -> Ptr;
    fn ReleaseDC(window: Ptr, dc: Ptr) -> i32;
}

#[link(name = "gdi32", kind = "raw-dylib")]
extern "system" {
    fn ChoosePixelFormat(dc: Ptr, wanted: *const PixelFormat) -> i32;
    fn SetPixelFormat(dc: Ptr, format: i32, wanted: *const PixelFormat) -> i32;
    fn SwapBuffers(dc: Ptr) -> i32;
}

#[link(name = "opengl32", kind = "raw-dylib")]
extern "system" {
    fn wglCreateContext(dc: Ptr) -> Ptr;
    fn wglDeleteContext(context: Ptr) -> i32;
    fn wglMakeCurrent(dc: Ptr, context: Ptr) -> i32;
    fn glGetString(name: u32) -> *const c_char;
}

/// `wglCreateContextAttribsARB`.
type CreateContext = unsafe extern "system" fn(Ptr, Ptr, *const i32) -> Ptr;

const WGL_CONTEXT_MAJOR_VERSION: i32 = 0x2091;
const WGL_CONTEXT_MINOR_VERSION: i32 = 0x2092;
const WGL_CONTEXT_PROFILE_MASK: i32 = 0x9126;
const WGL_CONTEXT_COMPATIBILITY_PROFILE: i32 = 2;
const WGL_CONTEXT_ES_PROFILE: i32 = 4;
const GL_RENDERER: u32 = 0x1F01;
const GL_VERSION: u32 = 0x1F02;
const GL_FRAMEBUFFER_SRGB: u32 = 0x8DB9;

/// A window prepared for OpenGL.
pub struct Display {
    window: Ptr,
    /// The context made by `open`, until `eglCreateContext` passes it on.
    ready: Cell<Ptr>,
}

impl Display {
    /// Prepares a window, once in its life, and makes the first context, so that a driver without a usable OpenGL is
    /// noticed before anything is shown. All drawing has to be done on the calling thread.
    pub fn open(window: Ptr) -> Result<Display, String> {
        let wanted = PixelFormat {
            size: size_of::<PixelFormat>() as u16,
            version: 1,
            flags: PFD_FLAGS,
            kind: 0,
            colour_bits: 24,
            more: [0; 18],
            masks: [0; 3],
        };
        // SAFETY: the structure outlives the calls, and a device context that is missing is an error in each of them.
        let made = unsafe {
            let dc = GetDC(window);
            let format = ChoosePixelFormat(dc, &wanted);
            let made = if format == 0 || SetPixelFormat(dc, format, &wanted) == 0 {
                Err(format!("no pixel format: {}", Error::last_os_error()))
            } else {
                create(dc)
            };
            ReleaseDC(window, dc);
            made
        };
        Ok(Display { window, ready: Cell::new(made?) })
    }

    /// For `eglGetDisplay`.
    pub fn as_ptr(&self) -> Ptr {
        (&raw const *self).cast_mut().cast()
    }
}

impl Drop for Display {
    fn drop(&mut self) {
        let context = self.ready.get();
        if !context.is_null() {
            // SAFETY: never passed on, so this is the only one who deletes it.
            unsafe { wglDeleteContext(context) };
        }
    }
}

/// # Safety
/// A context is current.
unsafe fn text(name: u32) -> String {
    let text = glGetString(name);
    if text.is_null() { String::new() } else { CStr::from_ptr(text).to_string_lossy().into_owned() }
}

/// Makes a context that can run the shaders. None is current afterwards.
///
/// # Safety
/// `dc` belongs to a window with a pixel format.
unsafe fn create(dc: Ptr) -> Result<Ptr, String> {
    // The function that makes the wanted context can only be found while another one is current.
    let plain = wglCreateContext(dc);
    if plain.is_null() {
        return Err(format!("no OpenGL: {}", Error::last_os_error()));
    }
    let made = if wglMakeCurrent(dc, plain) != 0 {
        create_from(dc, plain)
    } else {
        Err(format!("OpenGL does not start: {}", Error::last_os_error()))
    };
    wglMakeCurrent(null_mut(), null_mut());
    wglDeleteContext(plain);
    made
}

/// Asks for OpenGL ES 3, for which the shaders are written, and then for the first desktop version that takes them too. Of
/// that only the compatibility profile will do, because the game is drawn without a vertex array object.
///
/// # Safety
/// `plain` is current on `dc`.
unsafe fn create_from(dc: Ptr, plain: Ptr) -> Result<Ptr, String> {
    let Some(create) = find(c"wglCreateContextAttribsARB".as_ptr()) else {
        return Err(format!("only OpenGL {}, {}", text(GL_VERSION), text(GL_RENDERER)));
    };
    // The WGL_ARB_create_context extension gives the function this signature.
    let create = std::mem::transmute::<Ptr, CreateContext>(create);
    let mut faults = Vec::new();
    for (way, es, [major, minor], profile) in [
        ("OpenGL ES 3.0", true, [3, 0], WGL_CONTEXT_ES_PROFILE),
        ("OpenGL 4.3 compatibility", false, [4, 3], WGL_CONTEXT_COMPATIBILITY_PROFILE),
    ] {
        let wanted =
            [WGL_CONTEXT_MAJOR_VERSION, major, WGL_CONTEXT_MINOR_VERSION, minor, WGL_CONTEXT_PROFILE_MASK, profile, 0];
        let context = create(dc, null_mut(), wanted.as_ptr());
        if context.is_null() {
            faults.push(format!("{way}: {}", Error::last_os_error()));
            continue;
        }
        let checked = if wglMakeCurrent(dc, context) == 0 {
            Err(Error::last_os_error().to_string())
        } else if !enough(&text(GL_VERSION), es) {
            // A driver may ignore the profile it was asked for.
            Err(format!("got {}", text(GL_VERSION)))
        } else {
            load()
        };
        match checked {
            Ok(()) => {
                note(&format!("picture: {}, {}, asked for {way}", text(GL_VERSION), text(GL_RENDERER)));
                // OpenGL ES may take the colours for linear light and brighten them. Desktop OpenGL does not.
                glDisable(GL_FRAMEBUFFER_SRGB);
                return Ok(context);
            }
            Err(why) => faults.push(format!("{way}: {why}")),
        }
        wglMakeCurrent(dc, plain);
        wglDeleteContext(context);
    }
    Err(faults.join("; "))
}

/// Whether a `GL_VERSION` is OpenGL ES 3, or desktop OpenGL 4.3 or later.
fn enough(version: &str, es: bool) -> bool {
    if es {
        return version.starts_with("OpenGL ES 3");
    }
    let mut numbers = version.split(|c: char| !c.is_ascii_digit()).map(|n| n.parse::<u32>().unwrap_or(0));
    (numbers.next().unwrap_or(0), numbers.next().unwrap_or(0)) >= (4, 3)
}

// The functions of EGL. `picture` calls them as the EGL specification asks, on the thread that called `Display::open`,
// and only while that `Display` lives.

/// `native` is `Display::as_ptr`.
pub unsafe fn eglGetDisplay(native: Ptr) -> Ptr {
    native
}

pub unsafe fn eglInitialize(_: Ptr, _: *mut i32, _: *mut i32) -> u32 {
    1
}

/// The window has its one format already.
pub unsafe fn eglChooseConfig(_: Ptr, _: *const i32, _: *mut Ptr, _: i32, count: *mut i32) -> u32 {
    *count = 1;
    1
}

/// Only asked where the windows need a certain format.
pub unsafe fn eglGetConfigAttrib(_: Ptr, _: Ptr, _: i32, _: *mut i32) -> u32 {
    0
}

pub unsafe fn eglCreateContext(display: Ptr, _: Ptr, _: Ptr, _: *const i32) -> Ptr {
    let display = &*display.cast::<Display>();
    let ready = display.ready.replace(null_mut());
    if !ready.is_null() {
        return ready;
    }
    let dc = GetDC(display.window);
    let made = create(dc);
    ReleaseDC(display.window, dc);
    made.unwrap_or_else(|why| {
        note(&format!("picture: {why}"));
        null_mut()
    })
}

pub unsafe fn eglDestroyContext(_: Ptr, context: Ptr) -> u32 {
    wglDeleteContext(context) as u32
}

pub unsafe fn eglCreateWindowSurface(_: Ptr, _: Ptr, window: Ptr, _: *const i32) -> Ptr {
    GetDC(window)
}

pub unsafe fn eglDestroySurface(display: Ptr, surface: Ptr) -> u32 {
    ReleaseDC((*display.cast::<Display>()).window, surface) as u32
}

pub unsafe fn eglMakeCurrent(_: Ptr, draw: Ptr, _: Ptr, context: Ptr) -> u32 {
    wglMakeCurrent(draw, context) as u32
}

pub unsafe fn eglSwapBuffers(_: Ptr, surface: Ptr) -> u32 {
    SwapBuffers(surface) as u32
}

/// Not available. Only a second screen would need it; the main one keeps WGL's default, which waits for the vsync.
pub unsafe fn eglSwapInterval(_: Ptr, _: i32) -> u32 {
    0
}

/// The last error of Windows.
pub unsafe fn eglGetError() -> i32 {
    Error::last_os_error().raw_os_error().unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::enough;

    #[test]
    fn versions() {
        assert!(enough("OpenGL ES 3.2 NVIDIA 560.94", true));
        assert!(!enough("4.6.0 NVIDIA 560.94", true) && !enough("OpenGL ES 2.0", true));
        assert!(enough("4.6.0 NVIDIA 560.94", false) && enough("4.3.0 - Build 20.19", false));
        assert!(!enough("4.2.0", false) && !enough("1.1.0", false) && !enough("", false));
    }
}
