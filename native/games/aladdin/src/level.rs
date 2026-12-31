// SPDX-License-Identifier: GPL-3.0-only
//! What the pages know of a level beyond the figures of the status display: what still lies in it and where, the foes near
//! Aladdin and what they take, the guardian's hits, the pedlar's prices, the Genie's bonus. From work RAM and the cartridge.
//!
//! Read from the game's code (USA ROM) and counted again on the running game:
//!   - each block of the layout has a mark byte at $FFAE86 + (layout word >> 1) and the thing waiting there in the next byte
//!     (sleeping.rs). A thing taken clears its byte; one that is awake keeps the block's number at +$32 and its kind at +$34 of
//!     its slot. A used restart pot is kind $FF.
//!   - marks $1B, $1C, $1D and $1F, touched, set $FFF16F to $FFF172: hidden hearts, gems, apples and lives (kinds $AB, $AC,
//!     $AD, $AF) are made from then on.
//!   - $FF7E26 the stage, $FF7E21 the difficulty (0 practice), $FF7E0A to $FF7E11 where a lost life starts again.
//!   - a foe's slot holds at +1 the hits it takes before the last one.

use crate::sleeping::{kind_art, objects, pieces, SLOTS, WAITING};
use crate::status::{aladdin_view, gems_and_lives, AladdinView, LEVELS, RAM};
use crate::wideview::{layout_of, GAME_STATE};
use shared::facts::Table;
use shared::{Bytes, View};

pub struct Foe {
    pub name: &'static str,
    /// Swings and apples it takes; None: that does nothing.
    pub sword: Option<i32>,
    pub apple: Option<i32>,
    pub note: &'static str,
}
pub struct Fight {
    pub name: &'static str,
    pub all: i32,
    pub with: &'static str,
    pub how: &'static str,
    pub after: Option<&'static str>,
}

pub const STAGE: i32 = 0x7e26;
pub const DIFFICULTY: i32 = 0x7e21;
pub const TOKENS: i32 = 0xf003;
/// The state while the Genie's bonus runs.
pub const BONUS: i32 = 0x9832;
pub static FINDS: Table<i32, &'static str> = Table(&[
    (9, "flute"), (0x40, "pot"), (0x41, "scarab"), (0x42, "scarab"), (0x50, "heart"), (0x51, "gem"), (0x53, "genie"), (0x55, "life"),
    (0x5f, "scarab"), (0x60, "apple"), (0x61, "spare"), (0x80, "pedlar"), (130, "carpet"), (177, "flute"), (178, "flute"), (179, "flute"),
    (180, "flute"), (181, "flute"), (0xc8, "abu"), (224, "carpet"), (225, "carpet"), (226, "carpet"), (228, "carpet"), (232, "carpet"),
    (233, "carpet"), (0xea, "lamp"), (249, "carpet"), (251, "carpet"),
]);
/// Kinds that are made only once their mark was touched: what they are, and the byte that says so.
pub static HIDDEN: Table<i32, (&'static str, i32)> = Table(&[
    (0xab, ("heart", 0xf16f)),
    (0xac, ("gem", 0xf170)),
    (0xad, ("apple", 0xf171)),
    (0xaf, ("life", 0xf172)),
]);
pub static CALLS: Table<i32, i32> = Table(&[(0x1b, 0xab), (0x1c, 0xac), (0x1d, 0xad), (0x1f, 0xaf)]);
/// The kind whose first frame stands for each find.
pub static PICTURES: Table<&'static str, i32> = Table(&[
    ("apple", 0x60), ("gem", 0x51), ("heart", 0x50), ("pot", 0x40), ("pedlar", 0x80), ("genie", 0x53), ("life", 0x55), ("abu", 0xc8),
    ("flute", 0x09), ("scarab", 0x5f), ("lamp", 0xea), ("carpet", 0x82), ("spare", 0x60),
]);
/// Where each stage ends, in the layout: the way out the code waits for, the thing or the foe that ends it.
pub static ENDS: Table<i32, [i32; 2]> = Table(&[
    (0, [2416, 64]),
    (1, [4760, 200]),
    (3, [7104, 192]),
    (4, [2281, 190]),
    (5, [3296, 304]),
    (7, [10197, 300]),
    (9, [7086, 420]),
    (10, [3162, 960]),
    (11, [816, 752]),
]);
/// By kind. Guards parry with the blade out; on Practice one swing is enough for the thin and the big one.
pub static FOES: Table<i32, Foe> = Table(&[
    (0x10, Foe { name: "Thin guard", sword: Some(2), apple: Some(2), note: "May parry your sword" }),
    (0x11, Foe { name: "Big guard", sword: Some(2), apple: Some(2), note: "May parry your sword" }),
    (0x12, Foe { name: "Round guard", sword: Some(1), apple: Some(1), note: "Strike the knife: it flies back" }),
    (0x13, Foe { name: "Man in a basket", sword: None, apple: None, note: "Nothing hurts him" }),
    (0x14, Foe { name: "Knife juggler", sword: Some(1), apple: Some(2), note: "Strike the knife: it flies back" }),
    (0x16, Foe { name: "Snake charmer", sword: Some(1), apple: Some(2), note: "" }),
    (0x19, Foe { name: "Thin guard", sword: Some(2), apple: Some(2), note: "May parry your sword" }),
    (0x1a, Foe { name: "Big guard", sword: Some(2), apple: Some(2), note: "May parry your sword" }),
    (0x1b, Foe { name: "Round guard", sword: Some(1), apple: Some(1), note: "Strike the knife: it flies back" }),
    (0x1c, Foe { name: "Skeleton", sword: Some(1), apple: Some(2), note: "Bursts by itself: keep away" }),
    (0x23, Foe { name: "Bat", sword: Some(1), apple: Some(2), note: "" }),
    (0x24, Foe { name: "Bat", sword: Some(1), apple: Some(2), note: "" }),
    (0x25, Foe { name: "Bat", sword: Some(1), apple: Some(1), note: "" }),
    (0x26, Foe { name: "Snake charmer", sword: Some(1), apple: Some(2), note: "" }),
    (0x2f, Foe { name: "Flying turban", sword: Some(1), apple: Some(1), note: "" }),
    (0x3c, Foe { name: "Statue", sword: None, apple: None, note: "Apples bounce off" }),
    (0x45, Foe { name: "Snake", sword: Some(2), apple: Some(3), note: "" }),
    (0x46, Foe { name: "Parrot", sword: Some(1), apple: Some(1), note: "" }),
    (0x63, Foe { name: "Thin guard", sword: Some(2), apple: Some(2), note: "May parry your sword" }),
    (0x64, Foe { name: "Big guard", sword: Some(2), apple: Some(2), note: "May parry your sword" }),
    (0x65, Foe { name: "Round guard", sword: Some(1), apple: Some(1), note: "Strike the knife: it flies back" }),
]);
pub static FIND_IDS: &[&'static str] = &[
    "apple", "gem", "heart", "pot", "pedlar", "genie", "life", "abu", "flute", "scarab", "lamp", "carpet", "spare",
];
pub static BY_KIND: Table<i32, Fight> = Table(&[
    (
        0x18,
        Fight {
            name: "Chief guard",
            all: 10,
            with: "blows or apples",
            how: "He stands high up and throws knives. Every hit counts, and a knife you strike flies back.",
            after: None,
        },
    ),
    (
        0x28,
        Fight {
            name: "Little swordsman",
            all: 11,
            with: "blows or apples",
            how: "Every hit counts, from the sword or an apple. Throw from a distance and stay out of reach of his blade.",
            after: None,
        },
    ),
]);
pub static BY_TYPE: Table<i32, Fight> = Table(&[
    (
        0x04,
        Fight {
            name: "Iago",
            all: 11,
            with: "apples",
            how: "The sword does nothing to him. Throw apples up at him and strike the turbans that come at you.",
            after: None,
        },
    ),
    (
        0x11,
        Fight {
            name: "Jafar the snake",
            all: 21,
            with: "apples",
            how: "Only apples hurt him. Jump over the flames. When you have none left, walk away and back: four new ones wait on each side.",
            after: None,
        },
    ),
    (
        0x12,
        Fight {
            name: "Jafar",
            all: 11,
            with: "apples",
            how: "Only apples hurt him. When you have none left, walk away and back: four new ones wait on each side of him.",
            after: Some("Then he turns into a snake: 21 apples more."),
        },
    ),
]);
pub static GOLD: Fight = Fight {
    name: "Golden statue",
    all: 10,
    with: "blows",
    how: "Apples bounce off. Strike it from in front. After each blow it sinks and comes up again, here or on the other pedestal.",
    after: None,
};

/// Object coordinates are the layout's plus these.
const OFFSET: (i32, i32) = (-16, 240);

/// Whether the cartridge has the code these facts were read from, by two places in it: the pedlar's price for a life and the
/// first hidden-things mark.
pub fn known_code(rom: &[u8]) -> bool {
    rom.u32(0x1afe46) == 0x0c79_3035 && rom.u16(0x1b744a) == 0x4a39
}

pub struct NearFoe {
    pub name: &'static str,
    pub sword: Option<i32>,
    pub apple: Option<i32>,
    pub note: &'static str,
    /// The object's kind.
    pub kind: i32,
}
say::fields!(NearFoe { name, sword, apple, note, kind });

pub struct Guardian {
    pub name: &'static str,
    pub left: i32,
    pub all: i32,
    /// What the hits are: "apples", "blows" or both.
    pub with: &'static str,
    /// What comes after this one, or "".
    pub after: &'static str,
    pub how: &'static str,
}
say::fields!(Guardian { name, left, all, with, after, how });

#[derive(Default)]
pub struct LevelMap {
    pub key: String,
    pub width: i32,
    pub height: i32,
    /// Each thing: x, y of its middle in the level, then its place in `FIND_IDS`.
    pub things: Vec<i32>,
    /// Those not there yet, the same way, and the marks that call them up.
    pub hidden: Vec<i32>,
    pub calls: Vec<i32>,
    /// Statues to hit in the cave.
    pub statues: Vec<i32>,
    /// Scarab halves still to find in the Desert.
    pub halves: i32,
    pub end: Option<[i32; 2]>,
    /// Where a lost life starts again.
    pub again: [i32; 2],
    pub x: i32,
    pub y: i32,
    pub view: [i32; 2],
}
say::fields!(LevelMap { key, width, height, things, hidden, calls, statues, halves, end, again, x, y, view });

pub struct Trade {
    pub gems: i32,
    pub lives: i32,
    pub wishes: i32,
    /// Lives after a continue at this difficulty.
    pub again: i32,
    pub tokens: i32,
    pub at_stall: bool,
    /// The Genie's bonus is on the screen.
    pub bonus: bool,
}
say::fields!(Trade { gems, lives, wishes, again, tokens, at_stall, bonus });

pub struct PagesView {
    pub on: bool,
    pub level: &'static str,
    pub apples: i32,
    pub gems: i32,
    pub lives: i32,
    pub health: i32,
    pub largest: i32,
    pub continues: i32,
    pub map: Option<LevelMap>,
    /// On the carpet: the level is not kept as a layout.
    pub ride: bool,
    pub foes: Vec<NearFoe>,
    pub guardian: Option<Guardian>,
    pub trade: Option<Trade>,
}
say::fields!(PagesView { on, level, apples, gems, lives, health, largest, continues, map, ride, foes, guardian, trade });

/// Top-left corner and size of a frame, from its object's place, unmirrored.
fn frame_box(rom: &[u8], frame: i32) -> Option<[i32; 4]> {
    let piece = |p: i32| {
        let size = rom.u8(rom.u16(p) + 6);
        let (x, y) = (rom.u8(p + 2) - 128, rom.u8(p + 3) - 128);
        [x, y, x + (size >> 2 & 3) * 8 + 8, y + (size & 3) * 8 + 8]
    };
    let all = pieces(rom, frame).map(piece);
    let [x0, y0, x1, y1] = all.reduce(|a, b| [a[0].min(b[0]), a[1].min(b[1]), a[2].max(b[2]), a[3].max(b[3])])?;
    Some([x0, y0, x1 - x0, y1 - y0])
}

/// A block of the layout that holds a thing or calls some up: its place, what waits there, and its mark.
struct Block {
    x: i32,
    y: i32,
    kind: i32,
    mark: i32,
}

fn blocks(ram: &[u8], rom_length: usize) -> Vec<Block> {
    let Some(layout) = layout_of(ram, rom_length) else { return Vec::new() };
    let awake: Vec<_> = objects(ram).map(|at| (ram.u16(at + 0x32), ram.u8(at + 0x34))).filter(|a| a.1 != 0).collect();
    let across = layout.stride >> 1;
    let block = |n: i32| {
        let block = ram.u16(n * 2) >> 1;
        let waits = ram.u8(WAITING + block);
        if block == 0 {
            return None;
        }
        // Of two that say they came from one block, the later slot counts.
        let kind = if waits != 0 { waits } else { awake.iter().rev().find(|a| a.0 == block).map_or(0, |a| a.1) };
        let mark = ram.u8(WAITING - 1 + block);
        (kind != 0 || CALLS.get(mark).is_some()).then_some(Block { x: n % across * 16, y: n / across * 16, kind, mark })
    };
    (0..across * layout.rows >> 1).filter_map(block).collect()
}

#[derive(Default)]
pub struct Reader {
    /// By kind: the offset from its block to the middle of its picture, looked up once.
    middles: Vec<Option<(i32, i32)>>,
}

impl Reader {
    fn middle(&mut self, rom: &[u8], kind: i32) -> (i32, i32) {
        self.middles.resize(256, None);
        *self.middles[kind as usize].get_or_insert_with(|| {
            let id = FINDS.get(kind).or(HIDDEN.get(kind).map(|h| &h.0));
            let art = kind_art(rom, id.and_then(|&id| PICTURES.get(id)).copied().unwrap_or(kind));
            let drawn = art.and_then(|art| Some((art, frame_box(rom, art.frame)?)));
            drawn.map_or((0, 0), |(art, [x, y, width, height])| (art.dx + x + (width >> 1), art.dy + y + (height >> 1)))
        })
    }

    pub fn level_map(&mut self, rom: &[u8], ram: &[u8]) -> Option<LevelMap> {
        let layout = layout_of(ram, rom.len())?;
        let stage = ram.u8(STAGE);
        let unset = |at: i32| ram.u8(at) == 0;
        let mut out = LevelMap {
            key: format!("stage {stage}"),
            width: layout.columns * 8,
            height: layout.rows * 8,
            halves: if stage == 3 { unset(0xf177) as i32 + unset(0xf178) as i32 } else { 0 },
            end: ENDS.get(stage).copied(),
            again: [
                ram.u16(0x7e0a) + ram.u16(0x7e0e) - OFFSET.0,
                ram.u16(0x7e0c) + ram.u16(0x7e10) - OFFSET.1,
            ],
            x: ram.u16(SLOTS + 2) - OFFSET.0,
            y: ram.u16(SLOTS + 4) - OFFSET.1,
            view: [ram.u16(0x7df6) + 16, ram.u16(0x7df8) + 16],
            ..LevelMap::default()
        };
        let number = |id: &str| FIND_IDS.iter().position(|&f| f == id).unwrap_or(0) as i32;
        // The marks that still call something up: the find, and their places.
        let mut called: Vec<(i32, Vec<(i32, i32)>)> = Vec::new();
        for Block { x, y, kind, mark } in blocks(ram, rom.len()) {
            if let Some(&(id, _)) = CALLS.get(mark).and_then(|&k| HIDDEN.get(k)).filter(|h| unset(h.1)) {
                let id = number(id);
                match called.iter_mut().find(|c| c.0 == id) {
                    Some((_, places)) => places.push((x + 8, y + 8)),
                    None => called.push((id, vec![(x + 8, y + 8)])),
                }
            }
            if (0x35..=0x37).contains(&kind) && unset(0xf10e + kind - 0x35) {
                out.statues.extend([x + 16, y]);
            }
            let hidden = HIDDEN.get(kind);
            let Some(&id) = hidden.map(|h| &h.0).or(FINDS.get(kind)) else { continue };
            // The second half is made only once the first is found, the gold scarab once both are.
            let scarab = if unset(0xf177) { 0x5f } else if unset(0xf178) { 0x41 } else { 0x42 };
            if id == "scarab" && kind != scarab {
                continue;
            }
            let (dx, dy) = self.middle(rom, kind);
            let list = if hidden.is_some_and(|h| unset(h.1)) { &mut out.hidden } else { &mut out.things };
            list.extend([x + dx, y + dy, number(id)]);
        }
        // Hidden things that no mark of this level calls up never appear.
        out.hidden = out.hidden.chunks(3).filter(|h| called.iter().any(|c| c.0 == h[2])).flatten().copied().collect();
        // A mark is a row or a column of blocks: one sign in its middle, where there is still something to call up.
        for (id, places) in called {
            if out.hidden.chunks(3).any(|h| h[2] == id) {
                let count = places.len() as i32;
                let mean = |sum: i32| (2 * sum + count).div_euclid(2 * count);
                out.calls.extend([mean(places.iter().map(|p| p.0).sum()), mean(places.iter().map(|p| p.1).sum()), id]);
            }
        }
        Some(out)
    }
}

impl View for Reader {
    type Seen = PagesView;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> PagesView {
        let AladdinView { on, level, apples, gems, lives, health, largest, continues } = aladdin_view(ram);
        let known = known_code(rom);
        let playing = known && on;
        let ride = on && level == "Rug Ride";
        PagesView {
            on,
            level,
            apples,
            gems,
            lives,
            health,
            largest,
            continues,
            map: if playing && !ride { self.level_map(rom, ram) } else { None },
            ride,
            foes: if playing { near_foes(ram) } else { Vec::new() },
            guardian: if playing { guardian(ram) } else { None },
            trade: if known { trade(ram) } else { None },
        }
    }
}

/// The foes on the console's picture or just beside it, nearest first, one line a sort.
pub fn near_foes(ram: &[u8]) -> Vec<NearFoe> {
    let (left, top, x) = (ram.u16(0x7df6), ram.u16(0x7df8), ram.u16(SLOTS + 2));
    let foe = |at: i32| {
        let kind = ram.u8(at + 0x34);
        let what = FOES.get(kind)?;
        let (fx, fy) = (ram.u16(at + 2), ram.u16(at + 4));
        // On Practice one swing is enough for the guards that parry.
        let easy = ram.u8(DIFFICULTY) == 0 && ["Thin guard", "Big guard"].contains(&what.name);
        let near = (left - 64..=left + 400).contains(&fx) && (top + 240..=top + 540).contains(&fy);
        let sword = if easy { Some(1) } else { what.sword };
        near.then_some(((fx - x).abs(), NearFoe { name: what.name, sword, apple: what.apple, note: what.note, kind }))
    };
    let mut seen: Vec<_> = objects(ram).filter_map(foe).collect();
    seen.sort_by_key(|s| s.0);
    let mut out: Vec<NearFoe> = Vec::new();
    for (_, f) in seen {
        if !out.iter().any(|g| g.name == f.name && g.apple == f.apple) {
            out.push(f);
        }
    }
    out
}

/// The guardian that is awake.
pub fn guardian(ram: &[u8]) -> Option<Guardian> {
    let of = |f: &Fight, left: i32| {
        Guardian { name: f.name, left: left.min(f.all), all: f.all, with: f.with, after: f.after.unwrap_or(""), how: f.how }
    };
    let mut gold = false;
    for at in objects(ram) {
        let kind = ram.u8(at + 0x34);
        let by_type = || BY_TYPE.get(ram.u8(at)).filter(|_| kind == 0 || kind == 0x4d);
        if let Some(fight) = BY_KIND.get(kind).or_else(by_type) {
            return Some(of(fight, ram.u8(at + 1) + 1));
        }
        gold |= kind == 0xf5 || kind == 0xf6;
    }
    (gold && ram.u8(0xf112) == 0).then(|| of(&GOLD, 10 - ram.u8(0xf125)))
}

fn touches_stall(ram: &[u8]) -> bool {
    // Each collision pass clears the last contact ($1ABB78). Type $7E dispatches to the pedlar via $1EB6.
    ram.u8(0xf0f6) == 0x7e
}

impl PagesView {
    /// A tap can open the page between samples. Only a full sample can make a new offer.
    pub(super) fn expire_offer(&mut self, ram: &[u8]) {
        let Some(t) = self.trade.as_mut().filter(|t| t.at_stall) else { return };
        if LEVELS.get(ram.u16(GAME_STATE)).copied() != Some(self.level) || gems_and_lives(ram) != (t.gems, t.lives) {
            // A purchase can change the number of wishes too. Wait for all the figures together.
            self.trade = None;
        } else {
            t.at_stall = touches_stall(ram);
        }
    }
}

/// What the pedlar and the Genie work with; None outside a game.
pub fn trade(ram: &[u8]) -> Option<Trade> {
    let state = ram.u16(GAME_STATE);
    let bonus = state == BONUS;
    let (gems, lives) = gems_and_lives(ram);
    let sound = (bonus || LEVELS.get(state).is_some()) && gems >= 0 && (0..10).contains(&lives);
    let again = [5, 3, 2].get(ram.u8(DIFFICULTY) as usize).copied().unwrap_or(3);
    let at_stall = !bonus && touches_stall(ram);
    sound.then(|| Trade { gems, lives, wishes: ram.u8(RAM.continues), again, tokens: ram.u8(TOKENS), at_stall, bonus })
}
