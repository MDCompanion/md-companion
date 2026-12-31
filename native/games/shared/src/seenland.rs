// SPDX-License-Identifier: GPL-3.0-only
//! What the console's picture has shown of each map of a game with a `blockmap::Layout`, for the widescreen picture to hide
//! the rest. It is part of every saved state, goes back with a rewind, and is kept for each of the game's own saves.

use crate::blockmap::{MapCopy, Layout};
use crate::fnv;
use mdpages::console::is_dark;
use mdpages::explored::{cells_shown, Cells};
use mdpages::fog::{Fog, Slot};
use mdpages::{Console, Kept};
use serde_json::Value;
use widescreen::Machine;

/// The name in `Kept` of what belongs to the game's own saves.
pub const SAVES: &str = "saves";
/// Frames from one read of the map to the next.
const EVERY: u64 = 4;
/// Frames within which a save that began is complete.
const WRITING: u32 = 8;

/// Where the game keeps its own saves in the cartridge's memory.
pub struct SaveSlots {
    pub count: usize,
    pub bytes: usize,
    /// What a slot holds of work RAM: from where, where in the slot, and how many bytes.
    pub pieces: &'static [[usize; 3]],
    /// Whether these bytes of a slot are a finished save.
    pub finished: fn(&[u8]) -> bool,
    /// How many bytes may differ between work RAM and a slot that was just saved or loaded.
    pub near: usize,
    /// Work RAM that the game changes again after a load.
    pub rewritten: fn(usize) -> bool,
    /// The slot chosen in the game's menus, where it is known.
    pub chosen: fn(&[u8]) -> Option<usize>,
    /// Two slots may hold the same bytes for different places, so the slot's number counts too.
    pub numbered: bool,
}

/// Watches for the game writing or reading one of them.
#[derive(Default)]
struct Watch {
    /// The cartridge's memory before the save under way.
    before: Vec<u8>,
    writing: u32,
    told: bool,
    /// For each of the last frames, the newest in the lowest bit, whether work RAM was unlike every finished slot.
    unlike: u8,
}

impl SaveSlots {
    /// How many bytes of a slot differ from work RAM, counted up to `most`.
    fn differ(&self, c: &Console, slot: usize, most: usize) -> usize {
        let Some(slot) = c.battery.get(slot * self.bytes..(slot + 1) * self.bytes) else { return most };
        let of = |&[ram, at, count]: &[usize; 3]| (0..count).filter(move |i| slot[at + i] != c.ram[ram + i] && !(self.rewritten)(ram + i));
        self.pieces.iter().flat_map(of).take(most).count()
    }

    fn is_finished(&self, c: &Console, slot: usize) -> bool {
        (self.finished)(&c.battery[slot * self.bytes..][..self.bytes])
    }

    /// The finished slot most like work RAM, of those that `may` be it.
    fn like_ram(&self, c: &Console, may: impl Fn(usize) -> bool) -> Option<usize> {
        let near = |slot: usize| {
            let differ = self.differ(c, slot, self.near + 1);
            (may(slot) && differ <= self.near && self.is_finished(c, slot)).then_some((differ, slot))
        };
        let chosen = (self.chosen)(c.ram).filter(|&slot| slot < self.count && near(slot).is_some());
        chosen.or_else(|| (0..self.count).filter_map(near).min().map(|(_, slot)| slot))
    }

    fn key(&self, c: &Console, slot: usize) -> u32 {
        let bytes = self.pieces.iter().flat_map(|&[_, at, count]| &c.battery[slot * self.bytes + at..][..count]).copied();
        fnv(bytes.chain(self.numbered.then_some(slot as u8)))
    }

    /// The checksums of the saves in the cartridge now. That of an empty slot belongs to no record.
    fn keys(&self, c: &Console) -> Vec<u32> {
        (0..self.count).map(|slot| self.key(c, slot)).collect()
    }

    fn after_frame(&self, watch: &mut Watch, c: &Console, written: bool) -> Option<Slot> {
        if c.battery.len() < self.count * self.bytes {
            return None;
        }
        if written {
            watch.writing = WRITING;
        } else {
            watch.writing = watch.writing.saturating_sub(1);
            if watch.writing == 0 && (watch.told || watch.before.is_empty()) {
                watch.before = c.battery.to_vec();
                watch.told = false;
            }
        }
        let far = self.near * 4 + 64;
        let was_unlike = watch.unlike & 0b111 != 0;
        // An empty slot may well be like the cleared memory of a title screen.
        let unlike = (0..self.count).all(|slot| self.differ(c, slot, far) == far || !self.is_finished(c, slot));
        watch.unlike = watch.unlike << 1 | u8::from(unlike);
        if watch.told {
            return None;
        }
        if watch.writing > 0 {
            let range = |slot: usize| slot * self.bytes..(slot + 1) * self.bytes;
            let changed: Vec<usize> = (0..self.count).filter(|&s| watch.before.get(range(s)) != Some(&c.battery[range(s)])).collect();
            let slot = self.like_ram(c, |slot| changed.len() != 1 || changed == [slot])?;
            watch.told = true;
            return Some(Slot::Saved(self.key(c, slot)));
        }
        if !was_unlike || watch.unlike & 1 != 0 {
            return None;
        }
        let slot = self.like_ram(c, |_| true)?;
        watch.unlike = 0;
        Some(Slot::Loaded(self.key(c, slot)))
    }
}

pub struct SeenLand {
    layout: &'static Layout,
    slots: &'static SaveSlots,
    fog: Fog,
    map: MapCopy,
    /// The checksum of the map last read; None while it is still to be computed.
    sum: Option<u32>,
    /// The checksum of the map last shown.
    shown: Option<u32>,
    /// The number of the map on the screen. The game takes the next one's before the old map is gone.
    number: Option<i32>,
    watch: Watch,
    written: bool,
    next: u64,
}

impl SeenLand {
    pub fn new(layout: &'static Layout, slots: &'static SaveSlots, kept: &Kept) -> SeenLand {
        let mut fog = Fog::default();
        fog.take_kept(kept.get(SAVES).unwrap_or(""));
        SeenLand {
            layout,
            slots,
            fog,
            map: MapCopy::default(),
            sum: None,
            shown: None,
            number: None,
            watch: Watch::default(),
            written: false,
            next: 0,
        }
    }

    /// See `mdpages::Game::save_written`.
    pub fn save_written(&mut self) {
        self.written = true;
    }

    /// To be called after every frame.
    pub fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        let jumped = std::mem::replace(&mut self.next, c.frame + 1) != c.frame;
        if jumped {
            (self.number, self.shown, self.watch) = (None, None, Watch::default());
        }
        let slot = self.slots.after_frame(&mut self.watch, c, std::mem::take(&mut self.written));
        self.fog.frame(c.frame, slot);
        match slot {
            Some(Slot::Saved(_)) => kept.set(SAVES, &self.fog.keep(&self.slots.keys(c))),
            Some(Slot::Loaded(_)) => self.number = None,
            None => {}
        }
        if is_dark(c.vdp) {
            self.number = Some((self.layout.map)(c.ram));
        } else if c.frame % EVERY == EVERY - 1 || self.number.is_none() {
            self.look(c);
        }
    }

    fn look(&mut self, c: &Console) {
        if self.map.take(self.layout, c.ram) {
            self.sum = None;
        }
        if !self.map.shown(&Machine { rom: c.rom, ram: c.ram, vdp: c.vdp }) {
            return;
        }
        let map = &self.map;
        let sum = *self.sum.get_or_insert_with(|| map.layouts_sum());
        if self.number.is_none() || self.shown != Some(sum) {
            self.number = Some(map.map);
        }
        self.shown = Some(sum);
        let shown = cells_shown(map.cameras[0], [if c.vdp.h40() { 320 } else { 256 }, 224]);
        self.fog.seen(self.number.unwrap_or(map.map), map.columns as usize * 4, map.rows as usize * 4, shown);
    }

    /// Of the map on the screen.
    pub fn seen(&self) -> Option<&Cells> {
        self.fog.explored().map(self.number?)
    }

    /// For a saved state, in the form that earlier versions wrote too.
    pub fn state(&mut self) -> String {
        self.fog.save()
    }

    /// `frame` is the next one played.
    pub fn set_state(&mut self, state: &str, frame: u64) {
        self.fog.load(Some(state).filter(|s| !s.is_empty()), frame);
        (self.number, self.shown, self.watch) = (None, None, Watch::default());
        self.next = frame;
    }
}

/// Takes over what earlier versions kept beside the game's own saves, `view-cartridge.json`.
pub fn earlier(record: &Value, kept: &mut Kept) {
    let Some(saves) = record["snapshots"].as_array() else { return };
    let mut all = kept.get(SAVES).unwrap_or("").to_string();
    for (key, record) in saves.iter().filter_map(|save| Some((save["key"].as_str()?, save["record"].as_str()?))) {
        if !all.lines().any(|line| line.split(' ').next() == Some(key)) {
            all += &format!("{key} {record}\n");
        }
    }
    kept.set(SAVES, &all);
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdengine::vdp::Vdp;

    const SLOTS: SaveSlots = SaveSlots {
        count: 2,
        bytes: 0x200,
        pieces: &[[0x1000, 0, 0x180]],
        finished: |slot| slot[0x1ff] == 1,
        near: 0,
        rewritten: |_| false,
        chosen: |_| None,
        numbered: true,
    };

    /// The game saves over the same bytes, walks on, and loads after the title screen.
    #[test]
    fn the_games_own_saves() {
        let vdp = Vdp::new(false);
        let (mut ram, mut battery, mut watch) = (vec![7u8; 0x10000], vec![0u8; 0x400], Watch::default());
        let mut frame = 0;
        let mut step = |ram: &[u8], battery: &[u8], written: bool| {
            frame += 1;
            SLOTS.after_frame(&mut watch, &Console { rom: &[], ram, more: &[], vdp: &vdp, battery, frame }, written)
        };
        assert_eq!(step(&ram, &battery, false), None);
        battery[0x200..0x380].fill(7);
        assert_eq!(step(&ram, &battery, true), None, "not finished");
        battery[0x3ff] = 1;
        let Some(Slot::Saved(key)) = step(&ram, &battery, true) else { panic!("a save") };
        for _ in 0..20 {
            assert_eq!(step(&ram, &battery, false), None);
        }
        assert_eq!(step(&ram, &battery, true), Some(Slot::Saved(key)), "the same bytes once more");
        for _ in 0..20 {
            assert_eq!(step(&ram, &battery, false), None);
        }
        ram[0x1000] = 8;
        assert_eq!(step(&ram, &battery, false), None);
        ram[0x1000] = 7;
        assert_eq!(step(&ram, &battery, false), None, "alike again by chance is no load");
        ram[0x1000..0x1180].fill(0);
        assert_eq!(step(&ram, &battery, false), None);
        ram[0x1000..0x1180].fill(7);
        assert_eq!(step(&ram, &battery, false), Some(Slot::Loaded(key)));
        assert_eq!(step(&ram, &battery, false), None);
    }

    const LAND: Layout = Layout {
        on_map: |_| false,
        map: |_| 1,
        world_map: |_| false,
        size: |_| [0; 2],
        cameras: |_| [[0; 2]; 2],
        layouts: [0; 2],
        layout_bytes: 0,
        blocks: 0,
        block_bytes: 0,
        stride: 0,
        entries: 0,
    };

    /// The second slot's land, loaded after 33 saves in the first one, and how many records there are then. `record` is what
    /// was kept for the second slot.
    fn second_slot(record: &str) -> (Option<Cells>, usize) {
        // The display is off, so that nothing is seen in between.
        let vdp = Vdp::new(false);
        let (mut ram, mut battery) = (vec![0u8; 0x10000], vec![0u8; 0x400]);
        battery[0x200..0x380].fill(200);
        battery[0x3ff] = 1;
        let key = SLOTS.key(&Console { rom: &[], ram: &ram, more: &[], vdp: &vdp, battery: &battery, frame: 0 }, 1);
        let mut kept = Kept::default();
        kept.set(SAVES, &format!("{key:08x} {record}\n"));
        let mut land = SeenLand::new(&LAND, &SLOTS, &kept);
        let mut frame = 0;
        let mut step = |ram: &[u8], battery: &[u8], written: bool| {
            frame += 1;
            if written {
                land.save_written();
            }
            land.after_frame(&Console { rom: &[], ram, more: &[], vdp: &vdp, battery, frame }, &mut kept);
        };
        step(&ram, &battery, false);
        for n in 1..=33 {
            ram[0x1000..0x1180].fill(n);
            battery[..0x180].fill(n);
            battery[0x1ff] = 1;
            step(&ram, &battery, true);
            for _ in 0..20 {
                step(&ram, &battery, false);
            }
        }
        ram[0x1000..0x1180].fill(0);
        step(&ram, &battery, false);
        ram[0x1000..0x1180].fill(200);
        step(&ram, &battery, false);
        (land.seen().cloned(), kept.get(SAVES).unwrap_or("").lines().count())
    }

    #[test]
    fn a_slot_keeps_its_land_while_another_is_saved_to() {
        let (land, records) = second_slot("1;1:10:1:4,2");
        assert!(land.is_some_and(|l| l.has(4, 0) && l.has(5, 0) && !l.has(3, 0)));
        assert_eq!(records, 32);
        assert_eq!(second_slot("rubbish"), (None, 32), "a damaged record tells nothing");
    }
}
