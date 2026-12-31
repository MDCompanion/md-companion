// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show: the stage, lives and health of one player, and where they are in the room.

use crate::level::{is_filled, is_one_screen, room, CAMERA, MODE};
use shared::stagemap::Place;
use shared::{Bytes, View};

const GAME_MODE: i32 = 0xffd0;
const STAGE: i32 = 0xffda;
const LIVES: i32 = 0xfd52;
/// Both solo choices initialise player one at $A000. The character goes in +$33 ($BCAA–$BCD4).
const PLAYER_ONE: i32 = 0xa000;
const PLAYER_SLOTS: [i32; 2] = [0xf280, 0xf282];

pub struct Status {
    pub stage: i32,
    pub lives: i32,
    pub cards: i32,
}
say::fields!(Status { stage, lives, cards });

pub struct Views {
    /// None outside a stage for one player.
    pub status: Option<Status>,
    /// None in a room of one screen.
    pub at: Option<Place>,
}
say::fields!(Views { status, at });

pub(super) fn status(ram: &[u8]) -> Option<Status> {
    let stage = ram.u16(STAGE);
    let playing = matches!(ram.u16(GAME_MODE), 3 | 0x800c) && ram.u8(MODE) & 2 == 0 && (1..=5).contains(&stage);
    playing.then(|| Status { stage, lives: ram.u16(LIVES), cards: ram.u8(PLAYER_ONE + 0x38) })
}

pub fn has_map(ram: &[u8]) -> bool {
    status(ram).is_some() && is_filled(ram, 0) && !is_one_screen(ram)
}

fn route(ram: &[u8]) -> [i32; 4] {
    [ram.u8(MODE), ram.u16(STAGE), ram.u16(STAGE + 2), ram.u16(STAGE + 4)]
}

/// Different entrances can lead into the same area.
pub fn room_key(ram: &[u8]) -> String {
    let [mode, stage, area, entrance] = route(ram);
    // The upper bits change on respawn without changing the room.
    let mode = mode & 3;
    let [left, right, top, bottom] = [0x08, 0x0c, 0x30, 0x34].map(|at| ram.s16(CAMERA[0] + at));
    format!("room {stage}.{area}.{entrance} p{mode} {left}-{right} {top}-{bottom}")
}

#[derive(PartialEq)]
pub(super) struct Marker {
    route: [i32; 4],
    room: [i32; 4],
    slot: i32,
}

pub(super) fn marker(ram: &[u8]) -> Option<Marker> {
    status(ram)?;
    // Co-op is ruled out by the mode flag. A leftover sprite in the other slot is irrelevant.
    if ram.u16(PLAYER_ONE) == 0 {
        return None;
    }
    let slot = PLAYER_SLOTS.into_iter().find(|&slot| ram.u16(slot) == PLAYER_ONE)?;
    Some(Marker { route: route(ram), room: room(ram), slot })
}

pub(super) fn place(ram: &[u8], marker: Option<&Marker>) -> Option<Place> {
    let marker = marker?;
    if !has_map(ram) {
        return None;
    }
    let [left, _, top, _] = marker.room.map(|cells| cells * 8);
    Some(Place {
        key: room_key(ram),
        x: ram.s16(PLAYER_ONE + 16) - left,
        // The game keeps the feet.
        y: ram.s16(PLAYER_ONE + 20) - 16 - top,
        screen_x: ram.s16(CAMERA[0]) - left,
        screen_y: ram.s16(CAMERA[1]) - top,
    })
}

pub struct Reader;

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Views {
        Views { status: status(ram), at: place(ram, marker(ram).as_ref()) }
    }
}
