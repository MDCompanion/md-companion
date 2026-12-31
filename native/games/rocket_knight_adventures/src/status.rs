// SPDX-License-Identifier: GPL-3.0-only
//! What the second screen reads from work RAM.

use crate::facts::{self, in_game, release_of, Encounter, Guardian, Hero, Place, Thing, Watcher, CAMERA_X, CAMERA_Y};
use shared::{Bytes, View};

/// Sparkster and the console's picture, in pixels of the part's own map.
#[derive(Clone, Copy)]
pub struct At {
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
}
say::fields!(At { x, y, screen_x, screen_y });

#[derive(Clone, Default)]
pub struct Seen {
    /// Which release this is, or -1 for a copy the pages do not know.
    pub release: i32,
    pub hero: Option<Hero>,
    pub place: Option<Place>,
    pub at: Option<At>,
    pub things: Vec<Thing>,
    pub guardians: Vec<Guardian>,
    pub encounter: Option<Encounter>,
}
say::fields!(Seen { release, hero, place, at, things, guardians, encounter });

#[derive(Default)]
pub struct Reader {
    watcher: Watcher,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Seen {
        let Some(release) = release_of(rom) else { return Seen { release: -1, ..Seen::default() } };
        let number = facts::RELEASES.iter().position(|r| std::ptr::eq(r, release)).map_or(-1, |n| n as i32);
        let place = facts::place(ram);
        let at = place.as_ref().map(|p| At {
            x: ram.s16(0xc006) - p.left,
            y: ram.s16(0xc00a) - p.top,
            screen_x: ram.s16(CAMERA_X) - p.left,
            screen_y: ram.s16(CAMERA_Y) - p.top,
        });
        let things = place.as_ref().map_or_else(Vec::new, |p| {
            let all = facts::things(ram, rom, release).into_iter();
            all.map(|t| Thing { x: t.x - p.left, y: t.y - p.top, ..t }).collect()
        });
        let (guardians, encounter) = self.watcher.look(rom, ram, frame);
        Seen { release: number, hero: in_game(ram).then(|| facts::hero(ram)), place, at, things, guardians, encounter }
    }
}
