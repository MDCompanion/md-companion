// SPDX-License-Identifier: GPL-3.0-only
//! What the cartridges and work RAM say about the stage, the finds, Sparkster and the guardians.

use shared::Bytes;

pub struct Release {
    /// The routine that writes the sprite list, and the one that draws the next column.
    builder: i32,
    column: i32,
    /// The pictures of things, and the table of what stands in each area.
    pub shapes: i32,
    pub things: i32,
    /// The four steps of difficulty as the menu calls them, and how many of them it offers.
    pub steps: [&'static str; 4],
    pub offered: usize,
    /// The easiest step ends the story before the last fight.
    pub short: bool,
    pub name: &'static str,
}

pub static RELEASES: [Release; 3] = [
    Release {
        builder: 0x1fee,
        column: 0x2dbc,
        shapes: 0x0bafc6,
        things: 0x86be,
        steps: ["Easy", "Hard", "Very hard", "Crazy hard"],
        offered: 2,
        short: true,
        name: "European",
    },
    Release {
        builder: 0x1fea,
        column: 0x2db8,
        shapes: 0x0bafc6,
        things: 0x8662,
        steps: ["Children", "Easy", "Normal", "Hard"],
        offered: 4,
        short: true,
        name: "US",
    },
    Release {
        builder: 0x2038,
        column: 0x2e06,
        shapes: 0x0ba852,
        things: 0x87ea,
        steps: ["Normal", "Hard", "Very hard", "Crazy hard"],
        offered: 2,
        short: false,
        name: "Japanese",
    },
];

/// The release whose code stands in this cartridge: another copy keeps the console's picture and has no pages.
pub fn release_of(rom: &[u8]) -> Option<&'static Release> {
    RELEASES.iter().find(|r| {
        rom.u16(r.builder) == 0x47f9
            && rom.u32(r.builder + 2) == r.shapes as u32
            && rom.u16(r.column) == 0x2078
            && rom.u16(r.column + 2) == 0xb1fa
    })
}

const MODE: i32 = 0xb002;
pub const AREA: i32 = 0xfb12;
const HERO: i32 = 0xc000;
pub const CAMERA_X: i32 = 0xb1d2;
pub const CAMERA_Y: i32 = 0xb1d6;
pub const CHARGE: i32 = HERO + 0x5c;
/// The points of one crystal, and the full charge the game stops at.
pub const CRYSTAL: u32 = 500;
pub const FULL: i32 = 63;
/// The game lets the rocket go from this charge on.
pub const READY: i32 = 0x3b;

/// A stage is being played, not the title, the demonstration or the story.
pub fn in_game(ram: &[u8]) -> bool {
    ram.u16(MODE) == 4 && ram.u16(HERO) != 0
}

/// The land of each area ($FFFB12) inside the plan it shares with others: stage, part, and boxes of left, top, right and
/// bottom in pixels. The rest of a plan belongs to other areas, whose tiles are not in video memory. The flights, some
/// guardians and the story have no plan and no entry.
fn part(area: i32) -> Option<(i32, i32, &'static [[i32; 4]])> {
    Some(match area {
        1 => (1, 1, &[[0, 0, 8192, 256]]),
        2 => (1, 2, &[[0, 256, 2048, 736]]),
        3 => (1, 3, &[[0, 768, 768, 1280], [0, 1536, 2048, 2048]]),
        11 => (1, 4, &[[1024, 0, 2048, 1024]]),
        5 | 37 => (2, 1, &[[0, 0, 6400, 512]]),
        6 => (2, 2, &[[0, 0, 1024, 1024]]),
        7 | 8 => (2, 3, &[[0, 0, 8192, 512]]),
        9 | 10 => (2, 4, &[[0, 0, 5632, 512]]),
        40 => (3, 1, &[[0, 512, 3776, 768]]),
        41 => (3, 2, &[[0, 0, 4096, 256], [3456, 256, 4096, 1024]]),
        42 => (3, 3, &[[0, 256, 3456, 512]]),
        13 => (4, 1, &[[8192, 0, 8960, 256]]),
        12 | 36 => (4, 2, &[[0, 192, 4096, 832]]),
        14 => (4, 3, &[[8960, 0, 11520, 256]]),
        24 => (5, 2, &[[0, 3584, 1024, 4096]]),
        16 => (5, 3, &[[0, 0, 1024, 256]]),
        17 => (5, 4, &[[704, 256, 1024, 2528]]),
        18 => (5, 5, &[[0, 2528, 1024, 3072]]),
        19 => (5, 6, &[[32, 256, 352, 2528]]),
        20 => (5, 7, &[[0, 0, 4032, 512]]),
        21 => (5, 8, &[[4096, 0, 8192, 512]]),
        27 => (7, 1, &[[0, 0, 1024, 256]]),
        28 => (7, 2, &[[0, 256, 2048, 512]]),
        29 => (7, 3, &[[1504, 512, 2048, 1024]]),
        30 => (7, 4, &[[0, 512, 1280, 768]]),
        31 => (7, 5, &[[2048, 0, 3072, 1024]]),
        33 => (7, 7, &[[3584, 0, 4096, 1024]]),
        _ => return None,
    })
}

#[derive(Clone)]
pub struct Place {
    pub stage: i32,
    pub part: i32,
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
    /// The same for as long as the same land is played.
    pub key: String,
}
say::fields!(Place { stage, part, left, top, width, height, key });

pub fn place(ram: &[u8]) -> Option<Place> {
    let (stage, number, boxes) = part(ram.u16(AREA)).filter(|_| in_game(ram))?;
    let left = boxes.iter().map(|b| b[0]).min()?;
    let top = boxes.iter().map(|b| b[1]).min()?;
    let width = boxes.iter().map(|b| b[2]).max()? - left;
    let height = boxes.iter().map(|b| b[3]).max()? - top;
    Some(Place { stage, part: number, left, top, width, height, key: format!("{stage}-{number}") })
}

/// Whether a pixel of the plan belongs to the part being played.
pub fn belongs(ram: &[u8], x: i32, y: i32) -> bool {
    let inside = |b: &[i32; 4]| x >= b[0] && x < b[2] && y >= b[1] && y < b[3];
    part(ram.u16(AREA)).is_some_and(|(_, _, boxes)| boxes.iter().any(inside))
}

/// The doors and lifts that lead to the next part.
const WAYS_ON: [i32; 17] = [0x38, 0x39, 0x3a, 0x62, 0x6f, 0x91, 0xa5, 0x165, 0x89, 0x8a, 0x8b, 0x8c, 0x8d, 0xb7, 0x111, 0x112, 0x114];

/// A bit for every thing that has come into the picture; it is taken back when the thing is left behind untouched.
const WOKEN: i32 = 0xb880;
const THINGS: i32 = 0xc100;
const THINGS_END: i32 = 0xe000;
const RECORD: usize = 0x80;

#[derive(Clone)]
pub struct Thing {
    /// "life", "apple", "banana", "crystal" or "way".
    pub find: &'static str,
    pub x: i32,
    pub y: i32,
}
say::fields!(Thing { find, x, y });

/// What the area's table lists and is still there, in pixels of the plan. The table holds, for each square of 256
/// pixels, where its list begins; a list has eight bytes a thing: across, down, kind, place in memory, number in the
/// square.
pub fn things(ram: &[u8], rom: &[u8], release: &Release) -> Vec<Thing> {
    let table = rom.u32(release.things + ram.u16(AREA) * 4) as i32;
    let across = (ram.u16(crate::map::MASK_X) + 32) >> 8;
    let squares = (across * ((ram.u16(crate::map::MASK_Y) + 32) >> 8)).min(64);
    let mut out = Vec::new();
    if table <= 0 || table > rom.len() as i32 - 256 || across < 1 {
        return out;
    }
    // The things awake in memory, by square and number.
    let awake: Vec<i32> = (THINGS..THINGS_END)
        .step_by(RECORD)
        .filter(|&a| ram.u16(a) != 0 && ram.u8(a + 0x27) & 8 != 0)
        .map(|a| ((ram.u16(a + 0x32) - WOKEN) >> 2) * 32 + (ram.u16(a + 0x34) & 31))
        .collect();
    for square in 0..squares {
        let to = table + rom.u16(table + square * 2 + 2);
        let mut at = table + rom.u16(table + square * 2);
        while at < to && at + 8 <= rom.len() as i32 {
            let (x, y) = (rom.u16(at), rom.u16(at + 2));
            let kind = rom.u16(at + 4);
            let number = rom.u8(at + 7) & 31;
            at += 8;
            let find = match kind {
                0x68 | 0x17c => "life",
                0x64 => "apple",
                0x65 | 0x128 => "banana",
                0x66 | 0x67 => "crystal",
                kind if WAYS_ON.contains(&kind) => "way",
                _ => continue,
            };
            let woken = ram.u32(WOKEN + square * 4) >> number & 1 != 0;
            if belongs(ram, x, y) && (find == "way" || !woken || awake.contains(&(square * 32 + number))) {
                out.push(Thing { find, x, y });
            }
        }
    }
    out
}

/// Two decimal digits a byte.
fn bcd(ram: &[u8], at: i32, bytes: i32) -> u32 {
    (0..bytes).fold(0, |n, i| n * 100 + (ram.u8(at + i) >> 4) as u32 * 10 + (ram.u8(at + i) & 15) as u32)
}

#[derive(Clone)]
pub struct Hero {
    /// What is left of 64; a heart of the bar is 8.
    pub health: i32,
    /// 0 to 63.
    pub charge: i32,
    pub lives: u32,
    pub credits: i32,
    pub score: u32,
    pub next_life: u32,
    pub difficulty: i32,
    /// The console's buttons the options menu gave the sword and the jump.
    pub sword: &'static str,
    pub jump: &'static str,
}
say::fields!(Hero { health, charge, lives, credits, score, next_life, difficulty, sword, jump });

/// What the options menu gave the console's A, B and C: bit 6 is the sword, bit 4 the jump.
const GIVEN: i32 = 0xb07b;

/// Which of A, B and C has `bit`, or `usual` where none has.
fn given(ram: &[u8], bit: i32, usual: usize) -> usize {
    (0..3).find(|&n| ram.u8(GIVEN + n as i32) & bit != 0).unwrap_or(usual)
}

/// 0, 1 or 2 for A, B or C.
pub fn sword_of(ram: &[u8]) -> usize {
    given(ram, 0x40, 0)
}

pub fn hero(ram: &[u8]) -> Hero {
    const NAMES: [&str; 3] = ["A", "B", "C"];
    let health = ram.s16(HERO + 0x40);
    Hero {
        health: if health < 0 { 0 } else { (health + 1).min(64) },
        charge: ram.u16(CHARGE).min(FULL),
        lives: bcd(ram, 0xfb0d, 1),
        credits: ram.u16(0xfb1a),
        score: bcd(ram, 0xfb04, 4),
        next_life: bcd(ram, 0xfb08, 4),
        difficulty: ram.u16(0xfb16) & 3,
        sword: NAMES[sword_of(ram)],
        jump: NAMES[given(ram, 0x10, 1)],
    }
}

/// Hits of the usual strength (16, two hearts) that end a life, by difficulty: the game takes 1, 1 and 1½ times that,
/// and everything on the hardest.
pub fn hits_left(health: i32, difficulty: i32) -> i32 {
    match difficulty {
        3 => 1,
        2 => (health + 23) / 24,
        _ => (health + 15) / 16,
    }
}

/// What one blow takes from a guardian, by sword, rocket and spin. It cannot be hurt again until it has recovered.
pub const HARM: [i32; 3] = [12, 32, 1];
/// Weaker than this is an ordinary enemy; stronger than the most any guardian has is a mark for "cannot be hurt".
const LEAST: i32 = 24;
const MOST: i32 = 0x0a00;
/// The fish of the lava keeps its strength in the body while its mouth is shut.
pub const FISH: i32 = 0x105;
const MOUTH: i32 = 0x108;
// Axel Gear has a known object type. For the reactor we know only the room.
const AXEL: i32 = 0x118;
const REACTOR: i32 = 32;
/// Frames that one blow may touch for.
const ONE_BLOW: u64 = 14;

/// Encounters without a conventional strength bar. The duel counts only this phase of the fight.
#[derive(Clone, Copy)]
pub struct Encounter {
    pub name: &'static str,
    pub duel_points: Option<i32>,
}
say::fields!(Encounter { name, duel_points });

fn axel_duel(rom: &[u8], ram: &[u8]) -> Option<i32> {
    // The European object dispatcher at $23BA selects $3953C for Axel in slot $FFC600.
    // His introduction, the sequence after the duel and the next object all use the same slot.
    const AT: i32 = 0xc600;
    if !release_of(rom).is_some_and(|release| std::ptr::eq(release, &RELEASES[0]))
        || rom.u32(0x23dc + AXEL * 4) != 0x3953c
        || ram.u16(AT) != AXEL
        || ram.u8(AT + 0x1c) != 0
    {
        return None;
    }
    // +$40 signals a hit when negative. It is set high during recovery, then cleared again.
    let hit = ram.s16(AT + 0x40);
    match ram.u16(AT + 2) {
        0x0e..=0x18 if hit <= 0 => {}
        0x22 | 0x23 if hit > 0 => {}
        _ => return None,
    }
    // $39832 starts at 16. $39B6C and $39B9C take one point on the ground or two above it.
    // The jump clears pending damage as he starts falling ($3A12A, $3A138).
    // Only a negative result ends the duel, so a zero still needs one hit.
    let count = ram.s16(AT + 0x54);
    (0..=16).contains(&count).then_some(count + 1)
}

#[derive(Clone)]
pub struct Guardian {
    /// Its place in memory, so that the same one is known again.
    pub id: i32,
    pub kind: i32,
    pub left: i32,
    pub full: i32,
    /// It can be hurt just now.
    pub open: bool,
    /// What the last blow took, or 0 before the first.
    pub blow: i32,
}
say::fields!(Guardian { id, kind, left, full, open, blow });

/// Things with a strength count, and whether Axel Gear is present.
fn foes(ram: &[u8]) -> (Vec<Guardian>, bool) {
    let foe = |id, kind, left, open| Guardian { id, kind, left, full: left, open, blow: 0 };
    let mut out = Vec::new();
    let mut axel = false;
    let (mut body, mut mouth) = (0, 0);
    for at in (THINGS..THINGS_END).step_by(RECORD) {
        let kind = ram.u16(at);
        if kind == 0 {
            continue;
        }
        if kind == AXEL {
            // His hit signal is not a strength count.
            axel = true;
            continue;
        }
        let open = ram.u8(at + 0x27) & 0x40 != 0;
        let left = ram.s16(at + 0x40);
        match kind {
            FISH => body = ram.s16(at + 0x56),
            MOUTH => mouth = if open { left } else { 0 },
            _ if left > 0 && left <= MOST => out.push(foe(at, kind, left, open)),
            _ => {}
        }
    }
    if body > 0 && body <= MOST {
        out.insert(0, foe(THINGS, FISH, if mouth > 0 { mouth } else { body }, mouth > 0));
    }
    (out, axel)
}

struct Followed {
    now: Guardian,
    opened: bool,
    falling: i32,
    fell: u64,
}

/// Follows the guardians from one look at the memory to the next: their full strength and what each blow took.
#[derive(Default)]
pub struct Watcher {
    seen: Vec<Followed>,
    area: i32,
    last: u64,
}

impl Watcher {
    pub fn look(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> (Vec<Guardian>, Option<Encounter>) {
        let area = ram.u16(AREA);
        if area != self.area || frame < self.last || frame > self.last + 120 || !in_game(ram) {
            self.seen.clear();
        }
        (self.area, self.last) = (area, frame);
        if !in_game(ram) {
            return (Vec::new(), None);
        }
        let (now, axel) = foes(ram);
        let encounter = match () {
            _ if axel => Some(Encounter {
                name: "Axel Gear",
                duel_points: if area == REACTOR { None } else { axel_duel(rom, ram) },
            }),
            _ if area == REACTOR => Some(Encounter { name: "The reactor core", duel_points: None }),
            _ => None,
        };
        self.seen.retain(|s| now.iter().any(|f| f.id == s.now.id));
        for f in now {
            let known = self.seen.iter().position(|s| s.now.id == f.id);
            // Another thing in the same place, or strength given back: a new count.
            let n = match known.filter(|&n| self.seen[n].now.kind == f.kind && f.left <= self.seen[n].now.left) {
                Some(n) => n,
                None if f.left < LEAST => continue,
                None => {
                    let new = Followed { now: f.clone(), opened: false, falling: 0, fell: 0 };
                    match known {
                        Some(n) => self.seen[n] = new,
                        None => self.seen.push(new),
                    }
                    known.unwrap_or(self.seen.len() - 1)
                }
            };
            let s = &mut self.seen[n];
            if f.left < s.now.left {
                let taken = s.now.left - f.left;
                s.falling = if frame - s.fell <= ONE_BLOW { s.falling + taken } else { taken };
                s.fell = frame;
                s.now.blow = s.falling;
            }
            (s.now.left, s.now.open) = (f.left, f.open);
            s.opened |= f.open;
        }
        let mut all: Vec<Guardian> = self.seen.iter().filter(|s| s.opened || s.now.kind == FISH).map(|s| s.now.clone()).collect();
        if encounter.is_some() {
            // An anonymous bar could be mistaken for this target. Keep separately identified targets.
            all.retain(|g| known(g.kind).is_some());
        }
        all.sort_by_key(|g| -g.full);
        all.truncate(3);
        (all, encounter)
    }
}

/// The name and the weak place of the guardians looked at in the running game; the others are "Guardian".
pub fn known(kind: i32) -> Option<(&'static str, &'static str)> {
    Some(match kind {
        0x20 => ("The pigs' car", "Hit the pigs in the back of the car, not its front."),
        0x5a => ("Lake machine", "Only the red light in its middle counts."),
        0x5b => ("Chain worm", "Only the head counts. The rest of the chain takes nothing."),
        0x5d => ("Flying pig head", "Hit its face from below or beside. The blades take nothing."),
        FISH => ("Lava fish", "Only inside its open mouth, when it rises. Keep a charge ready for that."),
        0xac => ("Pig armour", "Only the red core in its belly, bared when it crouches. The rest takes nothing."),
        0x132 => ("Ship's gun", "Each gun has its own strength. Finish one before the next."),
        _ => return None,
    })
}
