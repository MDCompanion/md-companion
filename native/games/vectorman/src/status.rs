// SPDX-License-Identifier: GPL-3.0-only
//! What the second screen shows, read from work RAM.

use crate::facts::*;
use crate::map::Layer;
use shared::{Bytes, View};
use std::sync::Arc;

/// What the player has tapped to see on the map and the weapons page; all off at first, and kept.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Asked {
    pub sets: bool,
    pub ways: bool,
    pub photons: bool,
    pub whole: bool,
    pub morphs: bool,
    pub beat: bool,
    pub more: bool,
}

#[derive(Clone)]
pub struct Status {
    pub day: i32,
    pub level: i32,
    pub energy: i32,
    pub full: i32,
    pub lives: i32,
    pub score: u32,
    pub next_life: u32,
    pub seconds: i32,
    pub photons: i32,
    pub photons_of: i32,
    pub sets: i32,
    pub sets_of: i32,
    pub times: i32,
    pub times_left: i32,
    pub weapon: i32,
    pub shots: i32,
    /// 0, or the shape Vectorman has taken.
    pub form: i32,
    pub form_left: i32,
    /// A shot was fired on this day.
    pub fired: bool,
    /// What the buttons do, as chosen in the game's options: 0 to 2.
    pub controls: i32,
}
say::fields!(Status {
    day, level, energy, full, lives, score, next_life, seconds, photons, photons_of, sets, sets_of, times, times_left, weapon,
    shots, form, form_left, fired, controls,
});

#[derive(Clone, Copy)]
pub struct Me {
    pub x: i32,
    pub y: i32,
}
say::fields!(Me { x, y });

#[derive(Clone)]
pub struct TvSet {
    pub x: i32,
    pub y: i32,
    pub kind: &'static str,
    /// On the map, short; and in full.
    pub tag: String,
    pub text: String,
    pub weapon: i32,
}
say::fields!(TvSet { x, y, kind, tag, text, weapon });

#[derive(Clone)]
pub struct Way {
    pub kind: &'static str,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}
say::fields!(Way { kind, x, y, w, h });

#[derive(Clone)]
pub struct Floor {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub one_way: bool,
}
say::fields!(Floor { x, y, w, one_way });

#[derive(Clone)]
pub struct Guardian {
    pub name: &'static str,
    pub left: i32,
    pub full: i32,
    /// Shots do harm at this moment.
    pub open: bool,
    pub tip: &'static str,
}
say::fields!(Guardian { name, left, full, open, tip });

#[derive(Clone, Default)]
pub struct Seen {
    pub status: Option<Status>,
    pub me: Option<Me>,
    pub guardian: Option<Guardian>,
    pub sets: Vec<TvSet>,
    /// The set close by, once the sets are asked for.
    pub near: Option<TvSet>,
    pub ways: Vec<Way>,
    pub photons: Vec<[i32; 2]>,
    /// Day 9 draws its floors on the other plane, so the map needs their outlines.
    pub floors: Vec<Floor>,
}
say::fields!(Seen { status, me, guardian, sets, near, ways, photons, floors });

/// The day being played, if one is.
pub fn day_of(ram: &[u8]) -> Option<i32> {
    Some(ram.u8(DAY)).filter(|&day| day < 16)
}

/// The cartridge holds the lists, the figures and the capitals where this was read from.
fn known(rom: &[u8]) -> bool {
    let lists = [0x17774, SET, PHOTON_LIST];
    lists.iter().zip(CHECK.chunks(4)).all(|(&at, bytes)| rom.get(at as usize..).is_some_and(|b| b.starts_with(bytes)))
        && rom.u16(0x1939a) == 0x7213
        && rom.u16(0xdd792) == 0x7788
}

/// The game's own figures, capitals, balls of energy, life and weapons, as tiles one after another.
fn art(rom: &[u8]) -> Vec<u8> {
    ART.iter().flat_map(|&[at, tiles]| rom.get(at as usize..(at + tiles * 32) as usize).unwrap_or_default()).copied().collect()
}

fn status(ram: &[u8]) -> Option<Status> {
    let day = day_of(ram)?;
    let me = ram.u16(PLAYER);
    let shape = ram.u8(me + 1);
    let form = if FORMS.iter().any(|f| f.id == shape) { shape } else { 0 };
    let lasts = match form {
        6 => ram.u16(0xe8ce),
        7 => ram.u16(0xe8d0),
        _ => FORM_FRAMES.get(form).copied().unwrap_or(0),
    };
    let held = ram.u16(0xe884);
    // The word is empty for the moments its picture blinks.
    let weapon = if held < 6 { held } else { ram.u16(0xf65a) };
    let seconds_of = |frames: i32| (frames.max(0) + 59) / 60;
    Some(Status {
        day,
        level: ram.u8(0x1a).min(2),
        energy: ram.u16(0xe878).min(10),
        full: ram.u16(0xe87a).min(10),
        lives: (ram.u8(0xe87d) - 1).max(0),
        score: ram.u32(0xe864),
        next_life: ram.u32(0xe868),
        seconds: ram.u8(0xe890) * 60 + ram.u8(0xe891),
        photons: ram.u16(0xe874),
        photons_of: ram.u16(0xe876),
        sets: ram.u8(0xe88c),
        sets_of: ram.u8(0xe88d),
        times: ram.u16(0xe880).max(1),
        times_left: seconds_of(ram.u16(0xe882)),
        weapon: if weapon < 6 { weapon } else { 0 },
        shots: ram.u16(0xe886),
        form,
        form_left: seconds_of(lasts - ram.u16(me + 0x124)),
        fired: ram.u8(0xe88e) != 0,
        controls: ram.u8(0x1d).min(2),
    })
}

/// What the TV set of this kind holds.
fn held(kind: i32, sub: i32, x: i32, y: i32) -> Option<TvSet> {
    let weapon = WEAPONS.get(sub as usize);
    let (what, tag, text): (&str, String, String) = match kind {
        1 => ("points", "Photons".into(), "Photons".into()),
        2 => ("points", format!("x{sub}"), format!("Everything counts {sub} times")),
        3 => ("body", "Energy".into(), "Energy".into()),
        4 => ("body", "More energy".into(), "One more energy ball, and all full".into()),
        5 => ("body", "Life".into(), "A life".into()),
        6 => ("weapon", weapon?.name.into(), weapon?.name.into()),
        7 => {
            let name = FORMS.iter().find(|f| f.id == sub)?.name;
            ("form", name.into(), name.into())
        }
        8 => ("body", "Full".into(), "All energy".into()),
        9 => ("restart", "Restart".into(), "You come back here after a lost life".into()),
        10 => ("points", "2 minutes".into(), "Two more minutes".into()),
        _ => return None,
    };
    Some(TvSet { x, y, kind: what, tag, text, weapon: if kind == 6 { sub } else { 0 } })
}

/// The things of the day, as the game goes through them.
fn things(ram: &[u8]) -> impl Iterator<Item = i32> + '_ {
    let good = move |&link: &i32| link > 0x100 && link < 0xffc0 && ram.u16(link + 2) != 0;
    let first = Some(ram.u16(THINGS)).filter(good);
    std::iter::successors(first, move |&link| Some(ram.u16(link + 2)).filter(good)).take(300).map(|link| link - 2)
}

/// The TV sets not opened yet and the photons left, on the picture of the day.
fn treasure(rom: &[u8], ram: &[u8]) -> (Vec<TvSet>, Vec<[i32; 2]>) {
    let (mut sets, mut photons) = (Vec::new(), Vec::new());
    let end = rom.len() as i32;
    for t in things(ram) {
        let code = ram.u32(t + 8) & 0xff_ffff;
        if code == SET_LIST as u32 {
            let from = ram.address(t + 0x10);
            for i in 0..=ram.u16(t + 0xe) {
                let at = from.wrapping_add(i * 16);
                if at < 0 || at > end - 16 {
                    break;
                }
                if rom.u32(at + 8) != SET as u32 || ram.u8(0xf6a8 + rom.u8(at + 14)) & 1 != 0 {
                    continue;
                }
                let y = rom.u16(at + 2) - ORIGIN + if rom.u8(at + 15) & 0x40 != 0 { 0 } else { 20 };
                sets.extend(held(rom.u8(at + 12), rom.u8(at + 13), rom.u16(at) - ORIGIN, y));
            }
        } else if code == PHOTON_LIST as u32 {
            let from = ram.address(t + 0x32);
            let mut left: Vec<i32> = (0..=ram.u8(t + 0x2f)).filter(|&i| ram.u8(t + 0x5e + (i >> 3)) & (1 << (i & 7)) != 0).collect();
            for i in 0..ram.u8(t + 0x3b).min(64) {
                let one = ram.u8((ram.address(t + 0xea + i * 4) & 0xffff) + 5);
                if !left.contains(&one) {
                    left.push(one);
                }
            }
            for i in left {
                let at = from.wrapping_add(i * 4);
                if at >= 0 && at <= end - 4 {
                    photons.push([rom.u16(at) - ORIGIN, rom.u16(at + 2) - ORIGIN]);
                }
            }
        }
    }
    (sets, photons)
}

/// The ground's blocks: how many across, and what kind each is (0 is air).
fn blocks(rom: &[u8], ram: &[u8]) -> Option<(i32, i32, Vec<u8>)> {
    let at = ram.u16(GROUND);
    day_of(ram)?;
    Layer::read(rom, ram, at, 32)?;
    let (wide, high) = (ram.u16(at + 6), ram.u16(at + 8));
    let from = ram.address(at + 0xe) & 0xff_ffff;
    let (bytes, first) = if from >= 0xff0000 { (ram, from & 0xffff) } else { (rom, from) };
    let kinds = (0..high)
        .flat_map(|y| {
            let row = ram.u16(at + 0x50 + y * 2);
            (0..wide).map(move |x| (bytes.u8(first + (row + x) * 2) >> 3) as u8)
        })
        .collect();
    Some((wide, high, kinds))
}

fn floors(rom: &[u8], ram: &[u8]) -> Vec<Floor> {
    if day_of(ram) != Some(8) {
        return Vec::new();
    }
    let Some((wide, high, kinds)) = blocks(rom, ram) else { return Vec::new() };
    let mut found = Vec::new();
    for y in 1..high {
        // The normal player's foot probe ($A63A) ignores kind 2 on the way up but
        // catches its top on the way down ($9C42). Kind 8 acts as ground until drilled.
        // Only show tops exposed to air or a marker the falling probe ignores.
        let floor = |x: i32| {
            let i = (y * wide + x) as usize;
            if !matches!(kinds[i - wide as usize], 0 | 7 | 17 | 18 | 20) {
                return None;
            }
            match kinds[i] {
                1 | 8 => Some(false),
                2 => Some(true),
                _ => None,
            }
        };
        let mut x = 0;
        while x < wide {
            let Some(one_way) = floor(x) else {
                x += 1;
                continue;
            };
            let from = x;
            x += 1;
            while x < wide && floor(x) == Some(one_way) {
                x += 1;
            }
            found.push(Floor { x: from * BLOCK, y: y * BLOCK, w: (x - from) * BLOCK, one_way });
        }
    }
    found
}

/// Neighbouring blocks of one kind are one way.
fn ways(rom: &[u8], ram: &[u8]) -> Vec<Way> {
    let Some((wide, high, kinds)) = blocks(rom, ram) else { return Vec::new() };
    let mut kinds: Vec<Option<&str>> = kinds.iter().map(|&kind| WAYS.get(kind as i32).copied()).collect();
    let mut found = Vec::new();
    for i in 0..kinds.len() {
        let Some(kind) = kinds[i].take() else { continue };
        let (mut left, mut right, mut top, mut bottom) = (wide, 0, high, 0);
        let mut next = vec![i as i32];
        while let Some(n) = next.pop() {
            let (x, y) = (n % wide, n / wide);
            (left, right, top, bottom) = (left.min(x), right.max(x), top.min(y), bottom.max(y));
            for (u, v) in [(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)] {
                if u < 0 || v < 0 || u >= wide || v >= high || kinds[(v * wide + u) as usize] != Some(kind) {
                    continue;
                }
                kinds[(v * wide + u) as usize] = None;
                next.push(v * wide + u);
            }
        }
        found.push(Way { kind, x: left * BLOCK, y: top * BLOCK, w: (right - left + 1) * BLOCK, h: (bottom - top + 1) * BLOCK });
    }
    found
}

/// Vectorman's middle on the picture of the day.
fn whereabouts(ram: &[u8]) -> Option<Me> {
    let me = ram.u16(PLAYER);
    day_of(ram).map(|_| Me { x: ram.u16(me + 0x3a) - ORIGIN, y: ram.u16(me + 0x3e) - ORIGIN - 24 })
}

fn guardian(ram: &[u8]) -> Option<Guardian> {
    let day = day_of(ram)?;
    let all = *GUARDIANS.get(day)?;
    let (mut body, mut which) = (ram.u16(0xecac), 0);
    if let Some(answers) = ANSWERS.get(day) {
        body = 0;
        for t in things(ram) {
            if let Some(n) = answers.iter().position(|&code| code as u32 == ram.u32(t + 0x26)) {
                (body, which) = (t, n);
            }
        }
    }
    let facts = all.get(which).filter(|_| body != 0)?;
    let full = facts.full[ram.u8(0x1a).min(2) as usize];
    let left = ram.u8(body + facts.at);
    let answer = ram.u32(body + facts.by.unwrap_or(0x26));
    let open = facts.hit.iter().any(|&code| code as u32 == answer);
    (left != 0 && left <= full).then_some(Guardian { name: facts.name, left, full, open, tip: facts.tip })
}

#[derive(Default)]
pub struct Reader {
    pub asked: Asked,
    /// None until the cartridge was looked at; empty for one that is not known.
    art: Option<Arc<[u8]>>,
}

impl Reader {
    /// The game's own pictures; empty for an unknown cartridge and before the first look.
    pub fn art(&self) -> Arc<[u8]> {
        self.art.clone().unwrap_or_default()
    }

    /// The cartridge was looked at and is not the one the pages were read from, so they show nothing.
    pub fn unknown(&self) -> bool {
        self.art.as_ref().is_some_and(|art| art.is_empty())
    }
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let art = self.art.get_or_insert_with(|| if known(rom) { art(rom).into() } else { Arc::default() });
        if art.is_empty() {
            return Seen::default();
        }
        let Some(status) = status(ram) else { return Seen::default() };
        let me = whereabouts(ram);
        let asked = self.asked;
        let (mut sets, mut photons) = if asked.sets || asked.photons { treasure(rom, ram) } else { Default::default() };
        if !asked.sets {
            sets.clear();
        }
        if !asked.photons {
            photons.clear();
        }
        let away = |t: &TvSet| me.map_or(f64::INFINITY, |me| f64::from(t.x - me.x).hypot(f64::from(t.y - me.y)));
        let near = sets.iter().filter(|t| away(t) < 200.0).min_by(|a, b| away(a).total_cmp(&away(b))).cloned();
        Seen {
            status: Some(status),
            me,
            guardian: guardian(ram),
            sets,
            near,
            ways: if asked.ways { ways(rom, ram) } else { Vec::new() },
            photons,
            floors: floors(rom, ram),
        }
    }
}
