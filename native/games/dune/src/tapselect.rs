// SPDX-License-Identifier: GPL-3.0-only
//! Dune's tap to select and command: a tap or click on the battlefield becomes the game's own
//! select or order at that place. Tap one of your units: it is selected. Tap ground or an enemy with
//! a unit selected: that is its order. Tap your building: its menu opens. The game decides what
//! the tap means; this only puts the cursor there and presses A for one frame, through the pad.
//!
//! It writes the game's memory, and only this way:
//!   - the cursor's two words, $BF12 (x) / $BF14 (y), in the console's screen pixels, held to the
//!     cursor's own limits ($BF1A-$BF20). The game then pulls the cursor back toward the middle band
//!     and scrolls the view by the same amount, so it stays over the same ground;
//!   - for a tap outside the cursor's reach (widescreen's margin, or the picture's outer edge):
//!     first the camera jump of jump.rs, centred on the tapped place, then on a later frame the
//!     cursor and A as above;
//!   - only when the player taps, only between two passes of the game's work (jump.rs: between
//!     two frames in the game's own wait loop, or inside a frame at its main loop's pacer, the cursor
//!     then and A on the next frame), and only on the battlefield in play (jump.rs's jump_refusal: not in a menu, a
//!     briefing or a dark screen). Otherwise it is refused with a short note and writes nothing.
//! A tap on the side panel (sprites over the picture's right) is not taken; a tap on the radar box
//! moves the view there (radar_place, with menuinput.rs), as the jump of jump.rs.

use crate::build::A;
use crate::jump::*;
use crate::menuinput::Step;
use crate::panels::{CAMERA_X, CAMERA_Y};
use crate::wideview::{SCREEN_HEIGHT, SCREEN_WIDTH};
use shared::touch::{Change, Moment};
use shared::Bytes;
use widescreen::Machine;

pub const CURSOR_X: i32 = 0xbf12;
pub const CURSOR_Y: i32 = 0xbf14;
/// The cursor's limits: least x, least y, greatest x, greatest y (24, 24, 296, 200 in play).
pub const CURSOR_LIMITS: i32 = 0xbf1a;
/// The side panel's pictures and the radar box, in the console's screen pixels (x, y, width,
/// height), measured from the game's sprite buffer in play. A tap there is not taken.
pub static SIDE_PANEL: &[[i32; 4]] = &[[256, 16, 48, 96], [240, 144, 64, 64]];
/// The radar box (x, y, width, height) on the console's picture: the last of SIDE_PANEL.
pub const RADAR: [i32; 4] = SIDE_PANEL[1];

/// The world pixel that a point of the radar box stands for, or None off the box or off the
/// battlefield. Measured in mission 1 from the cursor's dot (sprite $7A1 in the sprite buffer): the
/// box shows the camera's whole range (its least place to its greatest plus one screen), one pixel
/// of the box for 16 of the world, the dot at 240 + (cursor x - least x) / 16 and the same for y.
/// Measured on one mission, with a square range; other sizes are not checked.
pub fn radar_place(ram: &[u8], x: i32, y: i32) -> Option<(i32, i32)> {
    let [left, top, width, height] = RADAR;
    let limits = camera_limits(ram).filter(|_| (left..left + width).contains(&x) && (top..top + height).contains(&y))?;
    let place = |at: i32, size: i32, low: i32, high: i32, screen: i32| {
        (low as f64 + (at as f64 + 0.5) * (high - low + screen) as f64 / size as f64 + 0.5).floor() as i32
    };
    let across = place(x - left, width, limits.min_x, limits.max_x, SCREEN_WIDTH);
    Some((across, place(y - top, height, limits.min_y, limits.max_y, SCREEN_HEIGHT)))
}

/// The cursor's limits (least x, least y, greatest x, greatest y), or None when they are not sane for the console's picture.
fn cursor_limits(ram: &[u8]) -> Option<[i32; 4]> {
    let limits @ [min_x, min_y, max_x, max_y] = [0, 2, 4, 6].map(|n| ram.u16(CURSOR_LIMITS + n));
    (min_x < max_x && min_y < max_y && max_x <= SCREEN_WIDTH && max_y <= SCREEN_HEIGHT).then_some(limits)
}

/// Why a tap may not be taken now, or None when it may.
pub fn tap_refusal(m: &Machine) -> Option<&'static str> {
    jump_refusal(m).or_else(|| cursor_limits(m.ram).is_none().then_some(OFF_BATTLEFIELD))
}

#[derive(Default)]
struct Tap {
    /// The world pixel tapped.
    x: i32,
    y: i32,
    jumped: bool,
    waited: i32,
    /// Set when it is to be made at the pacer: the frame counter before this frame.
    at_pass: Option<i32>,
    /// A jump was made inside the last frame, and the planes are still to draw.
    planes: bool,
    /// The factory request ended after the camera moved. Finish its redraw without selecting.
    redraw_only: bool,
    /// The cursor is placed, and A is due.
    press: bool,
}

/// The tap the player made, waiting for a safe moment between frames.
#[derive(Default)]
pub struct TapSelector(Option<Tap>);

impl TapSelector {
    pub fn waiting(&self) -> bool {
        self.0.is_some()
    }

    /// A tap at (x, y) of the console's picture. A newer tap replaces one not yet made. Fails with the reason.
    pub fn tap(&mut self, now: &Moment, x: i32, y: i32) -> Result<(), &'static str> {
        if let Some(why) = tap_refusal(&now.m) {
            return Err(why);
        }
        // The world pixel tapped, from the camera the picture was drawn with.
        let ram = now.m.ram;
        self.0 = Some(Tap { x: ram.u16(CAMERA_X) + x, y: ram.u16(CAMERA_Y) + y, ..Tap::default() });
        Ok(())
    }

    pub fn cancel(&mut self) {
        self.0 = None;
    }

    pub(crate) fn cancel_opening(&mut self) {
        if let Some(p) = self.0.as_mut().filter(|p| p.planes) {
            p.redraw_only = true;
        } else {
            self.cancel();
        }
    }

    /// Between two frames: the changes for the tap waiting, when they may be made; the buttons to press this frame, or why it
    /// was given up.
    pub fn frame(&mut self, now: &Moment, changes: &mut Vec<Change>) -> Step {
        let Some(mut p) = self.0.take() else { return Ok(0) };
        if p.press {
            return Ok(A);
        }
        let ram = now.m.ram;
        if p.planes {
            draw_planes(&now.m, ram.u16(CAMERA_X), ram.u16(CAMERA_Y), changes);
            if p.redraw_only {
                return Ok(0);
            }
            p.planes = false;
        } else if let Some(why) = tap_refusal(&now.m) {
            return Err(why.into());
        } else if waiting_for_frame(now) {
            if p.place(&now.m, None, changes) {
                return Ok(A);
            }
        } else {
            p.waited += 1;
            if p.waited > JUMP_PATIENCE {
                return Err(TOO_BUSY.into());
            }
            p.at_pass = Some(ram.u16(FRAMES));
        }
        self.0 = Some(p);
        Ok(0)
    }

    /// The game's main loop is at its pacer, inside a frame.
    pub fn at_pass(&mut self, now: &Moment, changes: &mut Vec<Change>) {
        let Some(p) = &mut self.0 else { return };
        if let Some(frames) = p.at_pass.take().filter(|_| tap_refusal(&now.m).is_none()) {
            p.press = p.place(&now.m, Some(frames), changes);
        }
    }
}

impl Tap {
    /// The changes for the tap: out of the cursor's reach the jump first (`frames` as in `jump`), otherwise the cursor.
    /// True when the cursor is placed.
    fn place(&mut self, m: &Machine, frames: Option<i32>, changes: &mut Vec<Change>) -> bool {
        let Some([min_x, min_y, max_x, max_y]) = cursor_limits(m.ram) else { return false };
        let (x, y) = (self.x - m.ram.u16(MASTER_X), self.y - m.ram.u16(MASTER_Y));
        // At the mission's edge the camera cannot bring it nearer: the cursor's nearest place.
        let near = (x.clamp(min_x, max_x), y.clamp(min_y, max_y));
        if near != (x, y) && !self.jumped {
            // Out of the cursor's reach: bring the place onto the picture first; the cursor next frame.
            self.planes = jump(m, self.x, self.y, frames, changes);
            (self.jumped, self.waited) = (true, 0);
            return false;
        }
        changes.extend([(CURSOR_X, near.0), (CURSOR_Y, near.1)].map(|(at, word)| Change::Work { at, word }));
        true
    }
}
