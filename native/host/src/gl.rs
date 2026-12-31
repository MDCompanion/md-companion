// SPDX-License-Identifier: GPL-3.0-only
//! The parts of EGL and OpenGL ES 3 used here, as their headers declare them.

use core::ffi::{c_char, c_void};
#[cfg(target_os = "windows")]
use core::sync::atomic::Ordering::Relaxed;

pub type Ptr = *mut c_void;

pub const EGL_NO: Ptr = core::ptr::null_mut();
pub const EGL_NONE: i32 = 0x3038;
pub const EGL_BLUE_SIZE: i32 = 0x3022;
pub const EGL_GREEN_SIZE: i32 = 0x3023;
pub const EGL_RED_SIZE: i32 = 0x3024;
pub const EGL_SURFACE_TYPE: i32 = 0x3033;
pub const EGL_RENDERABLE_TYPE: i32 = 0x3040;
pub const EGL_WINDOW_BIT: i32 = 4;
pub const EGL_OPENGL_ES3_BIT: i32 = 0x40;
pub const EGL_CONTEXT_CLIENT_VERSION: i32 = 0x3098;
pub const EGL_CONTEXT_LOST: i32 = 0x300E;
pub const EGL_NATIVE_VISUAL_ID: i32 = 0x302E;

#[cfg(target_os = "windows")]
pub use crate::windows::wgl::{
    eglChooseConfig, eglCreateContext, eglCreateWindowSurface, eglDestroyContext, eglDestroySurface, eglGetConfigAttrib,
    eglGetDisplay, eglGetError, eglInitialize, eglMakeCurrent, eglSwapBuffers, eglSwapInterval,
};

#[cfg(not(target_os = "windows"))]
#[link(name = "EGL")]
extern "C" {
    pub fn eglGetDisplay(display: Ptr) -> Ptr;
    pub fn eglInitialize(display: Ptr, major: *mut i32, minor: *mut i32) -> u32;
    pub fn eglChooseConfig(display: Ptr, wanted: *const i32, configs: *mut Ptr, size: i32, count: *mut i32) -> u32;
    pub fn eglGetConfigAttrib(display: Ptr, config: Ptr, what: i32, value: *mut i32) -> u32;
    pub fn eglCreateContext(display: Ptr, config: Ptr, share: Ptr, wanted: *const i32) -> Ptr;
    pub fn eglDestroyContext(display: Ptr, context: Ptr) -> u32;
    pub fn eglCreateWindowSurface(display: Ptr, config: Ptr, window: Ptr, wanted: *const i32) -> Ptr;
    pub fn eglDestroySurface(display: Ptr, surface: Ptr) -> u32;
    pub fn eglMakeCurrent(display: Ptr, draw: Ptr, read: Ptr, context: Ptr) -> u32;
    pub fn eglSwapBuffers(display: Ptr, surface: Ptr) -> u32;
    pub fn eglSwapInterval(display: Ptr, interval: i32) -> u32;
    pub fn eglGetError() -> i32;
}

pub const GL_TRIANGLE_STRIP: u32 = 5;
pub const GL_DEPTH_TEST: u32 = 0x0B71;
pub const GL_BLEND: u32 = 0x0BE2;
pub const GL_SCISSOR_TEST: u32 = 0x0C11;
pub const GL_CULL_FACE: u32 = 0x0B44;
pub const GL_UNPACK_ALIGNMENT: u32 = 0x0CF5;
pub const GL_TEXTURE_2D: u32 = 0x0DE1;
pub const GL_UNSIGNED_BYTE: u32 = 0x1401;
pub const GL_RGBA: u32 = 0x1908;
pub const GL_NEAREST: i32 = 0x2600;
pub const GL_TEXTURE_MAG_FILTER: u32 = 0x2800;
pub const GL_TEXTURE_MIN_FILTER: u32 = 0x2801;
pub const GL_COLOR_BUFFER_BIT: u32 = 0x4000;
pub const GL_RGBA8: i32 = 0x8058;
pub const GL_R8UI: i32 = 0x8232;
pub const GL_TEXTURE0: u32 = 0x84C0;
pub const GL_FRAGMENT_SHADER: u32 = 0x8B30;
pub const GL_VERTEX_SHADER: u32 = 0x8B31;
pub const GL_LINK_STATUS: u32 = 0x8B82;
pub const GL_RED_INTEGER: u32 = 0x8D94;
pub const GL_FRAMEBUFFER: u32 = 0x8D40;
pub const GL_PIXEL_UNPACK_BUFFER: u32 = 0x88EC;

#[cfg(not(target_os = "windows"))]
#[cfg_attr(target_os = "android", link(name = "GLESv3"))]
#[cfg_attr(target_os = "linux", link(name = "GLESv2"))]
extern "C" {
    pub fn glCreateShader(kind: u32) -> u32;
    pub fn glShaderSource(shader: u32, count: i32, text: *const *const c_char, length: *const i32);
    pub fn glCompileShader(shader: u32);
    pub fn glDeleteShader(shader: u32);
    pub fn glCreateProgram() -> u32;
    pub fn glAttachShader(program: u32, shader: u32);
    pub fn glLinkProgram(program: u32);
    pub fn glGetProgramiv(program: u32, what: u32, out: *mut i32);
    pub fn glGetProgramInfoLog(program: u32, size: i32, length: *mut i32, out: *mut c_char);
    pub fn glUseProgram(program: u32);
    pub fn glGetUniformLocation(program: u32, name: *const c_char) -> i32;
    pub fn glUniform1i(at: i32, value: i32);
    pub fn glUniform1f(at: i32, value: f32);
    pub fn glUniform2f(at: i32, x: f32, y: f32);
    pub fn glGenTextures(count: i32, out: *mut u32);
    pub fn glDeleteTextures(count: i32, textures: *const u32);
    pub fn glActiveTexture(unit: u32);
    pub fn glBindTexture(target: u32, texture: u32);
    pub fn glTexParameteri(target: u32, name: u32, value: i32);
    pub fn glPixelStorei(name: u32, value: i32);
    pub fn glTexImage2D(
        target: u32,
        level: i32,
        inside: i32,
        width: i32,
        height: i32,
        border: i32,
        format: u32,
        kind: u32,
        from: *const c_void,
    );
    pub fn glTexSubImage2D(
        target: u32,
        level: i32,
        x: i32,
        y: i32,
        width: i32,
        height: i32,
        format: u32,
        kind: u32,
        from: *const c_void,
    );
    pub fn glBindVertexArray(array: u32);
    pub fn glBindFramebuffer(target: u32, buffer: u32);
    pub fn glBindBuffer(target: u32, buffer: u32);
    pub fn glDisable(what: u32);
    pub fn glViewport(x: i32, y: i32, width: i32, height: i32);
    pub fn glColorMask(red: u8, green: u8, blue: u8, alpha: u8);
    pub fn glClearColor(red: f32, green: f32, blue: f32, alpha: f32);
    pub fn glClear(what: u32);
    pub fn glDrawArrays(mode: u32, first: i32, count: i32);
}

/// The functions of OpenGL 1.1, which Windows itself has.
#[cfg(target_os = "windows")]
#[link(name = "opengl32", kind = "raw-dylib")]
extern "system" {
    fn wglGetProcAddress(name: *const c_char) -> Ptr;
    pub fn glGenTextures(count: i32, out: *mut u32);
    pub fn glDeleteTextures(count: i32, textures: *const u32);
    pub fn glBindTexture(target: u32, texture: u32);
    pub fn glTexParameteri(target: u32, name: u32, value: i32);
    pub fn glPixelStorei(name: u32, value: i32);
    pub fn glTexImage2D(
        target: u32,
        level: i32,
        inside: i32,
        width: i32,
        height: i32,
        border: i32,
        format: u32,
        kind: u32,
        from: *const c_void,
    );
    pub fn glTexSubImage2D(
        target: u32,
        level: i32,
        x: i32,
        y: i32,
        width: i32,
        height: i32,
        format: u32,
        kind: u32,
        from: *const c_void,
    );
    pub fn glDisable(what: u32);
    pub fn glViewport(x: i32, y: i32, width: i32, height: i32);
    pub fn glColorMask(red: u8, green: u8, blue: u8, alpha: u8);
    pub fn glClearColor(red: f32, green: f32, blue: f32, alpha: f32);
    pub fn glClear(what: u32);
    pub fn glDrawArrays(mode: u32, first: i32, count: i32);
}

/// Functions newer than OpenGL 1.1, which only the driver has. `load` has to find them before the first is called.
#[cfg(target_os = "windows")]
macro_rules! from_driver {
    ($(fn $name:ident($($arg:ident: $kind:ty),*) $(-> $out:ty)?;)*) => {
        /// The address of each function, null until it was found.
        #[allow(non_upper_case_globals)]
        mod place {
            use core::{ffi::c_void, ptr::null_mut, sync::atomic::AtomicPtr};
            $(pub static $name: AtomicPtr<c_void> = AtomicPtr::new(null_mut());)*
        }

        /// Finds all the functions. The error names the first that is missing.
        ///
        /// # Safety
        /// Without a current context none is found. The addresses hold for every context of the same pixel format.
        pub unsafe fn load() -> Result<(), String> {
            for (name, place) in [$((concat!(stringify!($name), "\0"), &place::$name)),*] {
                let Some(found) = find(name.as_ptr().cast()) else {
                    return Err(format!("the driver has no {}", name.trim_end_matches('\0')));
                };
                place.store(found, Relaxed);
            }
            Ok(())
        }

        $(
            #[allow(non_snake_case)]
            pub unsafe fn $name($($arg: $kind),*) $(-> $out)? {
                // `load` found the function, and the OpenGL specification gives it this signature.
                let function: unsafe extern "system" fn($($kind),*) $(-> $out)? =
                    core::mem::transmute(place::$name.load(Relaxed));
                function($($arg),*)
            }
        )*
    };
}

/// The driver's function with this name.
///
/// # Safety
/// The name ends with 0.
#[cfg(target_os = "windows")]
pub unsafe fn find(name: *const c_char) -> Option<Ptr> {
    let found = wglGetProcAddress(name);
    // Some drivers answer with a small number or -1 instead of null.
    (!(-1..=3).contains(&(found as isize))).then_some(found)
}

#[cfg(target_os = "windows")]
from_driver! {
    fn glCreateShader(kind: u32) -> u32;
    fn glShaderSource(shader: u32, count: i32, text: *const *const c_char, length: *const i32);
    fn glCompileShader(shader: u32);
    fn glDeleteShader(shader: u32);
    fn glCreateProgram() -> u32;
    fn glAttachShader(program: u32, shader: u32);
    fn glLinkProgram(program: u32);
    fn glGetProgramiv(program: u32, what: u32, out: *mut i32);
    fn glGetProgramInfoLog(program: u32, size: i32, length: *mut i32, out: *mut c_char);
    fn glUseProgram(program: u32);
    fn glGetUniformLocation(program: u32, name: *const c_char) -> i32;
    fn glUniform1i(at: i32, value: i32);
    fn glUniform1f(at: i32, value: f32);
    fn glUniform2f(at: i32, x: f32, y: f32);
    fn glActiveTexture(unit: u32);
    fn glBindVertexArray(array: u32);
    fn glBindFramebuffer(target: u32, buffer: u32);
    fn glBindBuffer(target: u32, buffer: u32);
}
