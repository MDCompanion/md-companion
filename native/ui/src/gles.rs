// SPDX-License-Identifier: GPL-3.0-only
//! Draws a list of shapes with OpenGL ES 3. There are three shader programs: a cheap one for glyphs, pictures and plain
//! boxes, one for round boxes, lines and triangles, and one for tile maps. Neighbouring shapes that share one of the first
//! two are one instanced draw call; each map has its own.

use crate::land::{Land, Unseen, ACROSS, SLOTS, TILE};
use crate::letters::Atlas;
use crate::shape::{fill, is_empty, union, intersect, Clip, Colour, List, Shape, FILL, LAND, ROUND};
use std::ffi::{c_char, c_void, CStr};
use std::mem::{offset_of, size_of, size_of_val};
use std::ptr::null_mut;
#[cfg(target_os = "windows")]
use std::sync::atomic::Ordering::Relaxed;

type Enum = u32;

const ARRAY_BUFFER: Enum = 0x8892;
const BLEND: Enum = 0x0BE2;
const COLOR_BUFFER_BIT: u32 = 0x4000;
const COMPILE_STATUS: Enum = 0x8B81;
const FLOAT: Enum = 0x1406;
const FRAGMENT_SHADER: Enum = 0x8B30;
const LINK_STATUS: Enum = 0x8B82;
const NEAREST: i32 = 0x2600;
const ONE_MINUS_SRC_ALPHA: Enum = 0x0303;
const R16UI: Enum = 0x8234;
const R8: Enum = 0x8229;
const RED: Enum = 0x1903;
const RED_INTEGER: Enum = 0x8D94;
const RGBA8: Enum = 0x8058;
const RGBA: Enum = 0x1908;
const SCISSOR_TEST: Enum = 0x0C11;
const SHORT: Enum = 0x1402;
const SRC_ALPHA: Enum = 0x0302;
const STREAM_DRAW: Enum = 0x88E0;
const TEXTURE0: Enum = 0x84C0;
const TEXTURE_2D: Enum = 0x0DE1;
const TEXTURE_MAG_FILTER: Enum = 0x2800;
const TEXTURE_MIN_FILTER: Enum = 0x2801;
const TRIANGLE_STRIP: Enum = 5;
const UNPACK_ALIGNMENT: Enum = 0x0CF5;
const UNSIGNED_BYTE: Enum = 0x1401;
const UNSIGNED_INT: Enum = 0x1405;
const UNSIGNED_SHORT: Enum = 0x1403;
const VERTEX_SHADER: Enum = 0x8B31;

#[cfg(not(target_os = "windows"))]
#[cfg_attr(target_os = "android", link(name = "GLESv3"))]
#[cfg_attr(target_os = "linux", link(name = "GLESv2"))]
extern "C" {
    fn glActiveTexture(unit: Enum);
    fn glAttachShader(program: u32, shader: u32);
    fn glBindBuffer(target: Enum, buffer: u32);
    fn glBindTexture(target: Enum, texture: u32);
    fn glBindVertexArray(array: u32);
    fn glBlendFunc(from: Enum, to: Enum);
    fn glBufferData(target: Enum, size: isize, data: *const c_void, usage: Enum);
    fn glClear(mask: u32);
    fn glClearColor(r: f32, g: f32, b: f32, a: f32);
    fn glCompileShader(shader: u32);
    fn glCreateProgram() -> u32;
    fn glCreateShader(kind: Enum) -> u32;
    fn glDeleteShader(shader: u32);
    fn glDeleteTextures(n: i32, textures: *const u32);
    fn glDisable(what: Enum);
    fn glDrawArraysInstanced(mode: Enum, first: i32, count: i32, instances: i32);
    fn glEnable(what: Enum);
    fn glEnableVertexAttribArray(index: u32);
    fn glFlush();
    fn glGenBuffers(n: i32, buffers: *mut u32);
    fn glGenTextures(n: i32, textures: *mut u32);
    fn glGenVertexArrays(n: i32, arrays: *mut u32);
    fn glGetProgramiv(program: u32, name: Enum, value: *mut i32);
    fn glGetShaderInfoLog(shader: u32, room: i32, length: *mut i32, text: *mut c_char);
    fn glGetShaderiv(shader: u32, name: Enum, value: *mut i32);
    fn glGetUniformLocation(program: u32, name: *const c_char) -> i32;
    fn glLinkProgram(program: u32);
    fn glPixelStorei(name: Enum, value: i32);
    fn glScissor(x: i32, y: i32, w: i32, h: i32);
    fn glShaderSource(shader: u32, count: i32, text: *const *const c_char, length: *const i32);
    fn glTexParameteri(target: Enum, name: Enum, value: i32);
    fn glTexStorage2D(target: Enum, levels: i32, format: Enum, w: i32, h: i32);
    fn glTexSubImage2D(target: Enum, level: i32, x: i32, y: i32, w: i32, h: i32, format: Enum, kind: Enum, data: *const c_void);
    fn glUniform1i(place: i32, value: i32);
    fn glUniform2f(place: i32, a: f32, b: f32);
    fn glUseProgram(program: u32);
    fn glVertexAttribDivisor(index: u32, divisor: u32);
    fn glVertexAttribIPointer(index: u32, size: i32, kind: Enum, stride: i32, at: *const c_void);
    fn glVertexAttribPointer(index: u32, size: i32, kind: Enum, normal: u8, stride: i32, at: *const c_void);
    fn glViewport(x: i32, y: i32, w: i32, h: i32);
}

#[cfg(not(target_os = "windows"))]
#[link(name = "EGL")]
extern "C" {
    fn eglGetCurrentDisplay() -> *mut c_void;
    fn eglGetCurrentSurface(which: i32) -> *mut c_void;
    fn eglGetProcAddress(name: *const c_char) -> *mut c_void;
    fn eglQueryString(display: *mut c_void, name: i32) -> *const c_char;
    fn eglQuerySurface(display: *mut c_void, surface: *mut c_void, name: i32, value: *mut i32) -> u32;
}

/// The functions of OpenGL 1.1, which Windows itself has.
#[cfg(target_os = "windows")]
#[link(name = "opengl32", kind = "raw-dylib")]
extern "system" {
    fn wglGetProcAddress(name: *const c_char) -> *mut c_void;
    fn glBindTexture(target: Enum, texture: u32);
    fn glBlendFunc(from: Enum, to: Enum);
    fn glClear(mask: u32);
    fn glClearColor(r: f32, g: f32, b: f32, a: f32);
    fn glDeleteTextures(n: i32, textures: *const u32);
    fn glDisable(what: Enum);
    fn glEnable(what: Enum);
    fn glFlush();
    fn glGenTextures(n: i32, textures: *mut u32);
    fn glPixelStorei(name: Enum, value: i32);
    fn glScissor(x: i32, y: i32, w: i32, h: i32);
    fn glTexParameteri(target: Enum, name: Enum, value: i32);
    fn glTexSubImage2D(target: Enum, level: i32, x: i32, y: i32, w: i32, h: i32, format: Enum, kind: Enum, data: *const c_void);
    fn glViewport(x: i32, y: i32, w: i32, h: i32);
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
        unsafe fn load() -> Result<(), String> {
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
            unsafe fn $name($($arg: $kind),*) $(-> $out)? {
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
unsafe fn find(name: *const c_char) -> Option<*mut c_void> {
    let found = wglGetProcAddress(name);
    // Some drivers answer with a small number or -1 instead of null.
    (!(-1..=3).contains(&(found as isize))).then_some(found)
}

#[cfg(target_os = "windows")]
from_driver! {
    fn glActiveTexture(unit: Enum);
    fn glAttachShader(program: u32, shader: u32);
    fn glBindBuffer(target: Enum, buffer: u32);
    fn glBindVertexArray(array: u32);
    fn glBufferData(target: Enum, size: isize, data: *const c_void, usage: Enum);
    fn glCompileShader(shader: u32);
    fn glCreateProgram() -> u32;
    fn glCreateShader(kind: Enum) -> u32;
    fn glDeleteShader(shader: u32);
    fn glDrawArraysInstanced(mode: Enum, first: i32, count: i32, instances: i32);
    fn glEnableVertexAttribArray(index: u32);
    fn glGenBuffers(n: i32, buffers: *mut u32);
    fn glGenVertexArrays(n: i32, arrays: *mut u32);
    fn glGetProgramiv(program: u32, name: Enum, value: *mut i32);
    fn glGetShaderInfoLog(shader: u32, room: i32, length: *mut i32, text: *mut c_char);
    fn glGetShaderiv(shader: u32, name: Enum, value: *mut i32);
    fn glGetUniformLocation(program: u32, name: *const c_char) -> i32;
    fn glLinkProgram(program: u32);
    fn glShaderSource(shader: u32, count: i32, text: *const *const c_char, length: *const i32);
    fn glTexStorage2D(target: Enum, levels: i32, format: Enum, w: i32, h: i32);
    fn glUniform1i(place: i32, value: i32);
    fn glUniform2f(place: i32, a: f32, b: f32);
    fn glUseProgram(program: u32);
    fn glVertexAttribDivisor(index: u32, divisor: u32);
    fn glVertexAttribIPointer(index: u32, size: i32, kind: Enum, stride: i32, at: *const c_void);
    fn glVertexAttribPointer(index: u32, size: i32, kind: Enum, normal: u8, stride: i32, at: *const c_void);
}

/// Windows has no EGL. Without a display nothing tells the age of a buffer, and every page is drawn whole.
#[cfg(target_os = "windows")]
#[allow(non_snake_case)]
mod no_egl {
    use std::ffi::{c_char, c_void};
    use std::ptr::{null, null_mut};

    pub unsafe fn eglGetCurrentDisplay() -> *mut c_void {
        null_mut()
    }
    pub unsafe fn eglGetCurrentSurface(_: i32) -> *mut c_void {
        null_mut()
    }
    pub unsafe fn eglGetProcAddress(_: *const c_char) -> *mut c_void {
        null_mut()
    }
    pub unsafe fn eglQueryString(_: *mut c_void, _: i32) -> *const c_char {
        null()
    }
    pub unsafe fn eglQuerySurface(_: *mut c_void, _: *mut c_void, _: i32, _: *mut i32) -> u32 {
        0
    }
}
#[cfg(target_os = "windows")]
use no_egl::*;

const EGL_BUFFER_AGE: i32 = 0x313D;
const EGL_DRAW: i32 = 0x3059;
const EGL_EXTENSIONS: i32 = 0x3055;

type SetRegion = unsafe extern "C" fn(*mut c_void, *mut c_void, *mut i32, i32) -> u32;

/// Glyphs, pictures and plain boxes, nearly all of a page: one atlas texel times a colour. The clip is applied by
/// cutting the quad, so that one call draws them all.
const PLAIN_VERTEX: &str = "#version 300 es
layout(location = 0) in highp vec4 to;
layout(location = 1) in highp vec4 from;
layout(location = 2) in lowp vec4 colour;
layout(location = 3) in highp vec4 clip;
uniform highp vec2 screen;
out highp vec2 texel;
flat out lowp vec4 v_colour;
void main() {
  vec2 at = mix(to.xy, to.xy + to.zw, vec2(gl_VertexID & 1, gl_VertexID >> 1));
  at = clamp(at, clip.xy, clip.zw);
  texel = from.xy + (at - to.xy) / to.zw * from.zw;
  gl_Position = vec4(at.x / screen.x * 2.0 - 1.0, 1.0 - at.y / screen.y * 2.0, 0.0, 1.0);
  v_colour = colour;
}";

const PLAIN_FRAGMENT: &str = "#version 300 es
precision highp float;
uniform lowp sampler2D atlas;
in highp vec2 texel;
flat in lowp vec4 v_colour;
out lowp vec4 result;
void main() {
  result = v_colour * texelFetch(atlas, ivec2(texel), 0);
}";

/// Tile maps: looks up the tile of each cell, then the pixel in the tile. Four points are sampled per screen pixel, so
/// that a map drawn small or at an odd size does not lose lines.
const LAND_VERTEX: &str = "#version 300 es
layout(location = 0) in highp vec4 to;
layout(location = 2) in lowp vec4 colour;
layout(location = 3) in highp vec4 clip;
uniform highp vec2 screen;
flat out highp vec4 v_to;
flat out lowp vec4 v_colour;
out highp vec2 at;
void main() {
  at = clamp(mix(to.xy, to.xy + to.zw, vec2(gl_VertexID & 1, gl_VertexID >> 1)), clip.xy, clip.zw);
  gl_Position = vec4(at.x / screen.x * 2.0 - 1.0, 1.0 - at.y / screen.y * 2.0, 0.0, 1.0);
  v_to = to; v_colour = colour;
}";

/// Must compute the same as `Canvas::land` in `memory`.
const LAND_FRAGMENT: &str = "#version 300 es
precision highp float;
precision highp int;
uniform highp usampler2D grid;
uniform lowp sampler2D tiles;
uniform lowp sampler2D unseen;
flat in highp vec4 v_to;
flat in lowp vec4 v_colour;
in highp vec2 at;
out lowp vec4 result;
vec4 look(vec2 point) {
  ivec2 size = textureSize(grid, 0) * 8;
  ivec2 p = clamp(ivec2((point - v_to.xy) / v_to.zw * vec2(size)), ivec2(0), size - 1);
  int tile = int(texelFetch(grid, p >> 3, 0).r);
  vec4 land = texelFetch(tiles, ivec2(tile & 127, tile >> 7) * 8 + (p & 7), 0);
  float dark = texelFetch(unseen, p * textureSize(unseen, 0) / size, 0).r * v_colour.a;
  return vec4(v_colour.rgb * dark + land.rgb * land.a * (1.0 - dark), dark + land.a * (1.0 - dark));
}
void main() {
  vec4 all = look(at + vec2(-0.25, -0.25)) + look(at + vec2(0.25, -0.25)) + look(at + vec2(-0.25, 0.25)) + look(at + vec2(0.25, 0.25));
  result = vec4(all.rgb / max(all.a, 0.001), all.a / 4.0);
}";

/// Round boxes, outlines, lines and triangles, by the distance of each pixel from the edge.
const SOFT_VERTEX: &str = "#version 300 es
layout(location = 0) in highp vec4 to;
layout(location = 2) in lowp vec4 colour;
layout(location = 3) in highp vec4 clip;
layout(location = 4) in highp vec2 soft;
layout(location = 5) in highp uint kind;
uniform highp vec2 screen;
flat out highp vec4 v_to;
flat out lowp vec4 v_colour;
flat out highp vec2 v_soft;
flat out highp uint v_kind;
out highp vec2 at;
void main() {
  vec4 box = vec4(to.xy, to.xy + to.zw);
  if (kind == 2u) {
    float grow = soft.y / 2.0 + 1.0;
    box = vec4(min(to.xy, to.zw) - grow, max(to.xy, to.zw) + grow);
  } else if ((kind & 7u) == 3u) {
    box = vec4(min(min(to.xy, to.zw), soft) - 1.0, max(max(to.xy, to.zw), soft) + 1.0);
  }
  at = clamp(mix(box.xy, box.zw, vec2(gl_VertexID & 1, gl_VertexID >> 1)), clip.xy, clip.zw);
  gl_Position = vec4(at.x / screen.x * 2.0 - 1.0, 1.0 - at.y / screen.y * 2.0, 0.0, 1.0);
  v_to = to; v_colour = colour; v_soft = soft; v_kind = kind;
}";

/// Must compute the same as `Canvas::soft` in `memory`.
const SOFT_FRAGMENT: &str = "#version 300 es
precision highp float;
precision highp int;
flat in highp vec4 v_to;
flat in lowp vec4 v_colour;
flat in highp vec2 v_soft;
flat in highp uint v_kind;
in highp vec2 at;
out lowp vec4 result;
float side(vec2 a, vec2 b, bool outer) {
  bool turned = b.x < a.x || (b.x == a.x && b.y < a.y);
  vec2 from = turned ? b : a;
  vec2 way = turned ? a - b : b - a;
  float far = ((at.x - from.x) * way.y - (at.y - from.y) * way.x) * (turned ? -1.0 : 1.0);
  if (outer) return far / max(length(way), 1e-6);
  return far > 0.0 || (far == 0.0 && turned) ? 9.0 : -9.0;
}
void main() {
  float d;
  if ((v_kind & 7u) == 3u) {
    d = max(max(side(v_to.xy, v_to.zw, (v_kind & 256u) != 0u), side(v_to.zw, v_soft, (v_kind & 512u) != 0u)), side(v_soft, v_to.xy, (v_kind & 1024u) != 0u));
  } else if (v_kind == 2u) {
    vec2 way = v_to.zw - v_to.xy;
    float along = clamp(dot(at - v_to.xy, way) / max(dot(way, way), 1e-6), 0.0, 1.0);
    d = length(at - v_to.xy - along * way) - v_soft.y / 2.0;
  } else {
    vec2 half_size = v_to.zw / 2.0;
    float corner = min(v_soft.x, min(half_size.x, half_size.y));
    vec2 q = abs(at - v_to.xy - half_size) - half_size + corner;
    d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - corner;
    if (v_soft.y > 0.0) d = max(d, -d - v_soft.y);
  }
  result = vec4(v_colour.rgb, v_colour.a * clamp(0.5 - d, 0.0, 1.0));
}";

/// A shader program, and the location of its uniform `screen`.
struct Program {
    id: u32,
    screen: i32,
}

/// The textures of one tile map: grid, tiles and unseen mask, with the numbers of the map and the mask they hold.
#[derive(Default, Clone, Copy)]
struct MapTextures {
    grid: u32,
    tiles: u32,
    unseen: u32,
    land_number: u32,
    unseen_number: u32,
}

/// How many frames of damage history are kept. A surface seldom has more than three buffers.
const HISTORY: usize = 4;

/// The GL objects, and the damage history of one surface. They are lost with the context they were made in.
pub struct Painter {
    /// Number of the atlas the texture holds.
    atlas: u32,
    plain: Program,
    soft: Program,
    land: Program,
    array: u32,
    buffer: u32,
    texture: u32,
    maps: [MapTextures; SLOTS],
    /// The mask for a map with nothing unexplored: one pixel.
    all_seen: u32,
    /// Whether the surface reports its buffer age.
    ages: bool,
    /// `eglSetDamageRegionKHR`, where the display has it: announces the part that will be drawn.
    set_region: Option<SetRegion>,
    /// Background colour, shapes and size of the last list drawn.
    ground: Colour,
    before: Vec<Shape>,
    size: (i32, i32),
    /// What changed in each of the last frames, the newest first.
    history: [Clip; HISTORY],
    /// How many entries of `history` are valid.
    known: usize,
    /// Reused buffer for the shapes of a partial redraw.
    part: Vec<Shape>,
}

unsafe fn program(vertex: &str, fragment: &str) -> Result<Program, String> {
    let id = glCreateProgram();
    for (kind, text) in [(VERTEX_SHADER, vertex), (FRAGMENT_SHADER, fragment)] {
        let shader = glCreateShader(kind);
        glShaderSource(shader, 1, &text.as_ptr().cast(), &(text.len() as i32));
        glCompileShader(shader);
        let mut done = 0;
        glGetShaderiv(shader, COMPILE_STATUS, &mut done);
        if done == 0 {
            let mut why = [0u8; 512];
            let mut length = 0;
            glGetShaderInfoLog(shader, why.len() as i32, &mut length, why.as_mut_ptr().cast());
            return Err(String::from_utf8_lossy(&why[..length.clamp(0, 512) as usize]).into_owned());
        }
        glAttachShader(id, shader);
        glDeleteShader(shader);
    }
    glLinkProgram(id);
    let mut done = 0;
    glGetProgramiv(id, LINK_STATUS, &mut done);
    if done == 0 {
        return Err("a shader program does not link".into());
    }
    Ok(Program { id, screen: glGetUniformLocation(id, c"screen".as_ptr()) })
}

/// Uploads a picture as a new texture and deletes the old one.
unsafe fn texture(old: u32, form: Enum, [width, height]: [usize; 2], (parts, kind): (Enum, Enum), data: *const c_void) -> u32 {
    let mut new = 0;
    glDeleteTextures(1, &old);
    glGenTextures(1, &mut new);
    glBindTexture(TEXTURE_2D, new);
    glTexStorage2D(TEXTURE_2D, 1, form, width as i32, height as i32);
    glTexParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, NEAREST);
    glTexParameteri(TEXTURE_2D, TEXTURE_MAG_FILTER, NEAREST);
    glPixelStorei(UNPACK_ALIGNMENT, 1);
    glTexSubImage2D(TEXTURE_2D, 0, 0, 0, width as i32, height as i32, parts, kind, data);
    new
}

impl MapTextures {
    unsafe fn upload(&mut self, land: Option<&Land>, unseen: Option<&Unseen>) {
        if let Some(land) = land.filter(|l| l.number != self.land_number) {
            let size = [land.columns, land.rows];
            self.grid = texture(self.grid, R16UI, size, (RED_INTEGER, UNSIGNED_SHORT), land.grid.as_ptr().cast());
            // The texture has `ACROSS` tiles per row.
            let rows = (land.tiles.len() / (TILE * TILE)).div_ceil(ACROSS);
            let mut sheet = vec![[0u8; 4]; ACROSS * TILE * rows * TILE];
            for (i, line) in land.tiles.chunks_exact(TILE).enumerate() {
                let (tile, y) = (i / TILE, i % TILE);
                let at = (tile / ACROSS * TILE + y) * ACROSS * TILE + tile % ACROSS * TILE;
                sheet[at..at + TILE].copy_from_slice(line);
            }
            self.tiles = texture(self.tiles, RGBA8, [ACROSS * TILE, rows * TILE], (RGBA, UNSIGNED_BYTE), sheet.as_ptr().cast());
            self.land_number = land.number;
        }
        if let Some(unseen) = unseen.filter(|u| u.number != self.unseen_number) {
            self.unseen = texture(self.unseen, R8, [unseen.columns, unseen.rows], (RED, UNSIGNED_BYTE), unseen.cells.as_ptr().cast());
        }
        self.unseen_number = unseen.map_or(0, |u| u.number);
    }
}

/// Whether the display reports the buffer age, and the function that announces a partial redraw.
unsafe fn partial_drawing() -> (bool, Option<SetRegion>) {
    let names = eglQueryString(eglGetCurrentDisplay(), EGL_EXTENSIONS);
    if names.is_null() {
        return (false, None);
    }
    let has = |name: &[u8]| CStr::from_ptr(names).to_bytes().split(|b| *b == b' ').any(|n| n == name);
    if !has(b"EGL_KHR_partial_update") {
        return (has(b"EGL_EXT_buffer_age"), None);
    }
    let found = eglGetProcAddress(c"eglSetDamageRegionKHR".as_ptr());
    // The specification of EGL_KHR_partial_update gives the function this signature.
    (true, (!found.is_null()).then(|| std::mem::transmute::<*mut c_void, SetRegion>(found)))
}

impl Painter {
    /// Compiles the shaders and uploads the atlas. This is slow the first time, so do it before a page is needed.
    ///
    /// # Safety
    /// An OpenGL ES 3 context must be current on this thread, with the surface to be drawn on.
    pub unsafe fn new(atlas: &mut Atlas) -> Result<Painter, String> {
        #[cfg(target_os = "windows")]
        load()?;
        let plain = program(PLAIN_VERTEX, PLAIN_FRAGMENT)?;
        let soft = program(SOFT_VERTEX, SOFT_FRAGMENT)?;
        let land = program(LAND_VERTEX, LAND_FRAGMENT)?;
        glUseProgram(land.id);
        for (unit, name) in [c"grid", c"tiles", c"unseen"].iter().enumerate() {
            glUniform1i(glGetUniformLocation(land.id, name.as_ptr()), unit as i32);
        }
        let all_seen = texture(0, R8, [1, 1], (RED, UNSIGNED_BYTE), [0u8].as_ptr().cast());
        let (mut array, mut buffer, mut texture) = (0, 0, 0);
        glGenVertexArrays(1, &mut array);
        glBindVertexArray(array);
        glGenBuffers(1, &mut buffer);
        for index in 0..6 {
            glEnableVertexAttribArray(index);
            glVertexAttribDivisor(index, 1);
        }
        glGenTextures(1, &mut texture);
        glBindTexture(TEXTURE_2D, texture);
        glTexStorage2D(TEXTURE_2D, 1, RGBA8, Atlas::SIDE as i32, Atlas::SIDE as i32);
        glTexParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, NEAREST);
        glTexParameteri(TEXTURE_2D, TEXTURE_MAG_FILTER, NEAREST);
        let (ages, set_region) = partial_drawing();
        let mut painter = Painter {
            atlas: 0,
            plain,
            soft,
            land,
            array,
            buffer,
            texture,
            maps: Default::default(),
            all_seen,
            ages,
            set_region,
            ground: [0; 4],
            before: Vec::new(),
            size: (0, 0),
            history: [[0; 4]; HISTORY],
            known: 0,
            part: Vec::new(),
        };
        // Drivers finish compiling a program at its first draw, so one pixel is drawn with each, outside the screen.
        painter.upload(atlas);
        let dot = fill([-9.0, -9.0, 1.0, 1.0], [0, 0, 0, 1]);
        painter.shapes(&[dot, Shape { kind: ROUND, ..dot }, Shape { kind: LAND, ..dot }], 1, 1);
        glFlush();
        Ok(painter)
    }

    /// Forces a full redraw next time: needed after something else drew on the surface.
    pub fn forget(&mut self) {
        self.known = 0;
        self.size = (0, 0);
    }

    /// Forces a full redraw when the atlas is another one or a picture in it was repainted: then equal shapes can look
    /// different.
    fn use_atlas(&mut self, atlas: &mut Atlas) {
        if self.atlas != atlas.number {
            self.atlas = atlas.number;
            atlas.all_changed();
            self.forget();
        }
        if std::mem::take(&mut atlas.repainted) {
            self.forget();
        }
    }

    /// Draws a whole list over what is on the surface.
    ///
    /// # Safety
    /// As for `draw`.
    pub unsafe fn draw_over(&mut self, list: &List, atlas: &mut Atlas, width: i32, height: i32) {
        self.upload(atlas);
        self.shapes(&list.shapes, width, height);
    }

    /// Draws a whole page into a rectangle of the surface, given by its top left corner and size, over what is there. The
    /// last argument is the size of the surface, to which the viewport is set back.
    ///
    /// # Safety
    /// As for `draw`.
    pub unsafe fn draw_in(&mut self, list: &List, atlas: &mut Atlas, [x, y, width, height]: [i32; 4], [wide, high]: [i32; 2]) {
        self.upload(atlas);
        let up = high - y - height;
        glViewport(x, up, width, height);
        glEnable(SCISSOR_TEST);
        glScissor(x, up, width, height);
        let [r, g, b, _] = list.ground.map(|n| f32::from(n) / 255.0);
        glClearColor(r, g, b, 1.0);
        glClear(COLOR_BUFFER_BIT);
        self.shapes(&list.shapes, width, height);
        glDisable(SCISSOR_TEST);
        glViewport(0, 0, wide, high);
    }

    /// Uploads what is new in the atlas and its maps. Also used to prepare a page before it is drawn.
    ///
    /// # Safety
    /// As for `draw`.
    pub unsafe fn upload(&mut self, atlas: &mut Atlas) {
        self.use_atlas(atlas);
        for (maps, laid) in self.maps.iter_mut().zip(&atlas.lands) {
            maps.upload(laid.land.as_deref(), laid.unseen.as_deref());
        }
        glBindTexture(TEXTURE_2D, self.texture);
        let rows = atlas.take_changed();
        if !rows.is_empty() {
            let from = atlas.pixels[rows.start * Atlas::SIDE * 4..].as_ptr().cast();
            glTexSubImage2D(TEXTURE_2D, 0, 0, rows.start as i32, Atlas::SIDE as i32, rows.len() as i32, RGBA, UNSIGNED_BYTE, from);
        }
    }

    /// Draws a list on the surface. Only the part that changed is redrawn where the surface still holds an earlier frame.
    /// The buffers must be swapped after each call.
    ///
    /// # Safety
    /// The context and the surface the painter was made with must be current on this thread.
    pub unsafe fn draw(&mut self, list: &List, atlas: &mut Atlas, width: i32, height: i32) {
        self.draw_on(list, atlas, width, height, None);
    }

    /// As `draw`, but `beneath` draws the background in place of the list's ground colour, limited by the scissor set here.
    /// Call `forget` first when it draws something else than last time.
    ///
    /// # Safety
    /// As for `draw`; `beneath` leaves the scissor as it is.
    pub unsafe fn draw_on(&mut self, list: &List, atlas: &mut Atlas, width: i32, height: i32, beneath: Option<&mut dyn FnMut()>) {
        self.use_atlas(atlas);
        let screen = [0, 0, width, height];
        let same_size = self.size == (width, height);
        let changed = if same_size { list.changed(self.ground, &self.before, screen) } else { screen };
        if !same_size {
            self.known = 0;
        }
        let part = self.damage(changed, screen);
        self.history.rotate_right(1);
        self.history[0] = changed;
        self.known = (self.known + 1).min(HISTORY);
        self.size = (width, height);
        self.ground = list.ground;
        self.before.clear();
        self.before.extend_from_slice(&list.shapes);

        glViewport(0, 0, width, height);
        if part == screen {
            glDisable(SCISSOR_TEST);
        } else {
            glEnable(SCISSOR_TEST);
            glScissor(part[0], height - part[3], part[2] - part[0], part[3] - part[1]);
        }
        match beneath {
            Some(draw) => draw(),
            None => {
                let [r, g, b, _] = list.ground.map(|n| f32::from(n) / 255.0);
                glClearColor(r, g, b, 1.0);
                glClear(COLOR_BUFFER_BIT);
            }
        }
        self.upload(atlas);
        if part == screen {
            self.shapes(&list.shapes, width, height);
        } else {
            let mut some = std::mem::take(&mut self.part);
            some.clear();
            some.extend(list.shapes.iter().filter(|s| !is_empty(intersect(s.bounds(), part))));
            self.shapes(&some, width, height);
            self.part = some;
        }
    }

    /// The part of the back buffer that does not hold the new picture yet, by its age: all of it when that is not known.
    unsafe fn damage(&self, changed: Clip, screen: Clip) -> Clip {
        if !self.ages {
            return screen;
        }
        let (display, surface) = (eglGetCurrentDisplay(), eglGetCurrentSurface(EGL_DRAW));
        let mut age = 0;
        if eglQuerySurface(display, surface, EGL_BUFFER_AGE, &mut age) == 0 {
            return screen;
        }
        // The buffer holds the frame of `age` swaps ago; 0 means its contents are undefined.
        let Some(missed) = usize::try_from(age).ok().and_then(|a| a.checked_sub(1)).filter(|m| *m < self.known) else {
            return screen;
        };
        let part = intersect(self.history[..missed].iter().fold(changed, |all, one| union(all, *one)), screen);
        // With no change one pixel is drawn, because an empty region would mean the whole surface.
        let part = if is_empty(part) { [0, 0, 1, 1] } else { part };
        if let Some(set_region) = self.set_region {
            // EGL counts from the bottom left corner. If the call fails the picture is still right, only slower.
            let mut region = [part[0], screen[3] - part[3], part[2] - part[0], part[3] - part[1]];
            set_region(display, surface, region.as_mut_ptr(), 1);
        }
        part
    }

    /// Draws shapes in order, as many as possible per draw call.
    unsafe fn shapes(&self, shapes: &[Shape], width: i32, height: i32) {
        if shapes.is_empty() {
            return;
        }
        glEnable(BLEND);
        glBlendFunc(SRC_ALPHA, ONE_MINUS_SRC_ALPHA);
        glBindVertexArray(self.array);
        glBindBuffer(ARRAY_BUFFER, self.buffer);
        glBufferData(ARRAY_BUFFER, size_of_val(shapes) as isize, shapes.as_ptr().cast(), STREAM_DRAW);
        let mut first = 0;
        for run in shapes.chunk_by(|a, b| a.kind != LAND && b.kind != LAND && (a.kind == FILL) == (b.kind == FILL)) {
            let program = match run[0].kind {
                FILL => &self.plain,
                LAND => &self.land,
                _ => &self.soft,
            };
            if run[0].kind == LAND {
                let maps = &self.maps[usize::from(run[0].from[0])];
                let unseen = if maps.unseen_number == 0 { self.all_seen } else { maps.unseen };
                for (unit, texture) in [maps.grid, maps.tiles, unseen].into_iter().enumerate().rev() {
                    glActiveTexture(TEXTURE0 + unit as u32);
                    glBindTexture(TEXTURE_2D, texture);
                }
            } else {
                glBindTexture(TEXTURE_2D, self.texture);
            }
            glUseProgram(program.id);
            glUniform2f(program.screen, width as f32, height as f32);
            let stride = size_of::<Shape>();
            let at = |field: usize| null_mut::<u8>().wrapping_add(first * stride + field).cast::<c_void>().cast_const();
            let stride = stride as i32;
            glVertexAttribPointer(0, 4, FLOAT, 0, stride, at(offset_of!(Shape, to)));
            glVertexAttribPointer(1, 4, UNSIGNED_SHORT, 0, stride, at(offset_of!(Shape, from)));
            glVertexAttribPointer(2, 4, UNSIGNED_BYTE, 1, stride, at(offset_of!(Shape, colour)));
            glVertexAttribPointer(3, 4, SHORT, 0, stride, at(offset_of!(Shape, clip)));
            glVertexAttribPointer(4, 2, FLOAT, 0, stride, at(offset_of!(Shape, round)));
            glVertexAttribIPointer(5, 1, UNSIGNED_INT, stride, at(offset_of!(Shape, kind)));
            glDrawArraysInstanced(TRIANGLE_STRIP, 0, 4, run.len() as i32);
            first += run.len();
        }
    }
}
