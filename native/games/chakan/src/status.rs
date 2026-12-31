// SPDX-License-Identifier: GPL-3.0-only
//! What the cartridge knows and never says: the twelve mixes, the sand left in each world, and how far each world is.
//! Read in the code of the mixing screen ($BB46E), of the spells ($98DD6) and of the hourglass ($88CD6).

use crate::facts::Table;
use shared::{Bytes, View};

pub struct Mix {
    pub name: &'static str,
    /// Places in FLASKS of the two flasks it takes.
    pub takes: [i32; 2],
}

pub struct Weapons {
    pub name: &'static str,
    pub at: i32,
}

/// In the order of the game's own list ($FFBF86 and its neighbours): the doors of the portal place.
pub static WORLDS: &[&'static str] = &["Earth", "Fire", "Water", "Air"];
/// The flasks in the order of their counts, words from $FFC056.
pub static FLASKS: &[&'static str] = &["blue", "green", "red", "clear"];
/// The table at $DABD6, three rows of four, as the mixing screen lays them out.
pub static MIXES: &[Mix] = &[
    Mix { name: "Invisibility", takes: [0, 0] },
    Mix { name: "Slow enemies", takes: [0, 1] },
    Mix { name: "Fire swords", takes: [0, 2] },
    Mix { name: "High jump", takes: [0, 3] },
    Mix { name: "Air swords", takes: [1, 1] },
    Mix { name: "Strike all", takes: [1, 2] },
    Mix { name: "Shield", takes: [1, 3] },
    Mix { name: "Earth swords", takes: [2, 2] },
    Mix { name: "Water swords", takes: [2, 3] },
    Mix { name: "Heal", takes: [3, 3] },
    Mix { name: "Passage", takes: [2, 3] },
    Mix { name: "Turn the sand", takes: [3, 3] },
];
pub const HEAL: i32 = 9;
pub const PASSAGE: i32 = 10;
pub const TURN: i32 = 11;
/// The world whose own swords do no more than plain ones there ($99D9E), by mix.
pub static SWORDS: Table<i32, i32> = Table(&[(2, 1), (4, 3), (7, 0), (8, 2)]);
/// The weapon that lies in each world, and the byte that says it is held.
pub static WEAPONS: &[Weapons] = &[
    Weapons { name: "Axe", at: 0xc052 },
    Weapons { name: "Scythe", at: 0xc050 },
    Weapons { name: "Grappling hook", at: 0xc054 },
    Weapons { name: "Hammer", at: 0xc04e },
];
/// The glass runs in ten steps ($88D76). The game does one round of its work every second frame, and counts those: 30 a second.
pub const STEP: i32 = 0xa8c;
pub const FULL: i32 = 10;
pub const SPELL: i32 = 600;
pub const MAX_ENERGY: i32 = 12;

/// Energy as the six skulls on the screen show it: two points each.
pub fn skulls(energy: i32) -> String {
    let half = energy & 1 != 0;
    let whole = match energy >> 1 {
        0 if half => String::new(),
        n => n.to_string(),
    };
    whole + if half { "½" } else { "" }
}

pub fn clock(seconds: i32) -> String {
    format!("{}:{:02}", seconds / 60, seconds % 60)
}

#[derive(Clone)]
pub struct Row {
    pub name: &'static str,
    pub takes: [&'static str; 2],
    /// How often the flasks held are enough for it.
    pub times: i32,
    /// False where the game would not take it: in the portal place only Passage does anything ($99038).
    pub usable: bool,
    /// The one the player has picked and not used yet.
    pub picked: bool,
    pub effect: String,
    /// Using it now would cost the player more than it gives.
    pub warn: bool,
}
say::fields!(Row { name, takes, times, usable, picked, effect, warn });

#[derive(Clone)]
pub struct World {
    pub name: &'static str,
    /// Stages finished, 0 to 3.
    pub done: i32,
    /// Seconds of sand left, and that as a part of a full glass.
    pub time: i32,
    pub sand: f64,
    pub here: bool,
    pub weapon: &'static str,
    pub held: bool,
    /// A place marked with Passage is kept.
    pub marked: bool,
}
say::fields!(World { name, done, time, sand, here, weapon, held, marked });

#[derive(Clone)]
pub struct Status {
    pub hub: bool,
    pub mixing: bool,
    /// A recipe under the cursor that the game left unselected for lack of flasks.
    pub missing_mix: Option<usize>,
    pub plane: i32,
    pub flasks: Vec<i32>,
    pub energy: i32,
    pub time: Option<i32>,
    pub mixes: Vec<Row>,
    pub worlds: Vec<World>,
}
say::fields!(Status { hub, mixing, missing_mix, plane, flasks, energy, time, mixes, worlds });

/// Start calls the mixer at $8875E. Its frame moves with the stage, so require both that
/// caller and the mixer waiting for the next picture ($BC298) before reading its locals.
fn unpicked_cursor(ram: &[u8], flasks: &[i32; 4]) -> Option<usize> {
    const STACK_TOP: i32 = 0xb436; // Initial stack pointer, low word.
    // $885DA saves $2A bytes of locals and seven registers, then argument, return and old frame.
    let frame = (STACK_TOP - 0x400..STACK_TOP)
        .step_by(2)
        .rev()
        .find(|&at| ram.u32(at + 4) == 0x88762 && ram.u16(at + 2) == at + 0x52)?;
    // $BB466 reserves $244 bytes and saves seven registers. The wait pushes its return below them.
    if ram.u32(frame - 0x264) != 0xbc29c || ram.u8(frame - 0x237) != 0 {
        return None;
    }
    let (col, row) = (ram.u16(frame - 6), ram.u16(frame - 4));
    if col >= 4 || row >= 3 {
        return None;
    }
    // $BBD16 clears the pick and copies the counts. Only an affordable mix deducts
    // flasks from that preview and gets a new pick ($BBDF2).
    for (i, &count) in flasks.iter().enumerate() {
        if count > 4 || ram.u16(frame - 14 + 2 * i as i32) != count {
            return None;
        }
    }
    Some((row * 4 + col) as usize)
}

/// None outside a game: before the first one is started, and in the demos. `hz` is the console's frames a second.
fn status(ram: &[u8], hz: i32) -> Option<Status> {
    let place = ram.s16(0xbfae);
    let plane = ram.u16(0xbfb0);
    let grains: [i32; 4] = std::array::from_fn(|i| ram.u16(0xbf8e + i as i32 * 2));
    if ram.u8(0xfee0) != 0 || plane > 2 || !(-1..=3).contains(&place) || grains.iter().any(|&g| g < 1 || g > FULL + 1) {
        return None;
    }
    // Standing in a portal names its world already ($9BFF6), so the game's own flag for "in a stage" decides.
    let hub = plane < 2 && (place < 0 || ram.u16(0xbad0) == 0);
    let mixing = ram.u8(0xbf56) != 0;
    let picked = ram.s16(0xc04c);
    let counts: [i32; 4] = std::array::from_fn(|i| ram.u16(0xc056 + i as i32 * 2));
    let flasks = counts.map(|n| n.min(4));
    let turning = ram.u16(0xc074) != 0;
    let step = ram.s16(0xc076);
    // Below 0 while the story of a world is told: the step begins afresh with the stage.
    let part = if turning { 0 } else if step < 0 { STEP } else { step };
    let seconds = |rounds: i32| rounds.max(0) * 2 / hz;
    // The glass of a world the player is not in begins its step afresh.
    let left = |i: i32| seconds((grains[i as usize] - 1) * STEP + if i == place && !hub { part } else { STEP });
    let energy = i32::from(ram.u8(0xc0d0) as i8).clamp(0, MAX_ENERGY);
    let spell = format!("{} seconds", (SPELL * 2 + hz / 2) / hz);
    // Eleven steps less those left ($99004), and the step under way is lost.
    let turned = || seconds((FULL - grains.get(place as usize).copied().unwrap_or(0)) * STEP);
    let effect = |i: i32| -> String {
        match i {
            0 | 6 => format!("No enemy can hurt you for {spell}"),
            1 => format!("Enemies at half speed for {spell}"),
            2 | 4 | 7 | 8 if !hub && SWORDS.get(i) == Some(&place) => "Plain swords do as much in this world".into(),
            2 | 4 | 7 | 8 => "Three times the harm for this stage".into(),
            3 => "Higher jumps for the rest of the stage".into(),
            5 => "Hurts every enemy near you at once".into(),
            HEAL if hub => "Fills your energy".into(),
            HEAL if energy == MAX_ENERGY => "Your energy is full".into(),
            HEAL => format!("Energy {} → 6", skulls(energy)),
            PASSAGE if !hub => "Marks this spot and takes you out".into(),
            PASSAGE if plane == 0 => "On the ledge over Air: to the second plane".into(),
            PASSAGE => "Does nothing here".into(),
            _ if hub || plane > 1 => "Turns the hourglass over".into(),
            _ if turned() == 0 => "The glass is full: this world ends at once".into(),
            _ => format!("Time {} → {}", clock(left(place)), clock(turned())),
        }
    };
    let mixes: Vec<_> = (0..)
        .zip(MIXES)
        .map(|(i, mix)| {
            let [a, b] = mix.takes.map(|flask| flask as usize);
            Row {
                name: mix.name,
                takes: [FLASKS[a], FLASKS[b]],
                times: if a == b { flasks[a] >> 1 } else { flasks[a].min(flasks[b]) },
                usable: if hub { i == PASSAGE && plane == 0 } else { i != TURN || plane < 2 },
                picked: picked == i,
                effect: effect(i),
                warn: !hub
                    && ((i == TURN && plane < 2 && turned() <= left(place))
                        || SWORDS.get(i) == Some(&place)
                        || (i == HEAL && energy == MAX_ENERGY)),
            }
        })
        .collect();
    let missing_mix = if mixing && !hub && plane < 2 && picked == -1 {
        unpicked_cursor(ram, &counts).filter(|&i| mixes.get(i).is_some_and(|mix| mix.times == 0))
    } else {
        None
    };
    let worlds = (0..)
        .zip(WORLDS.iter().zip(WEAPONS))
        .map(|(i, (&name, weapon))| World {
            name,
            done: ram.u16(0xbf86 + i * 2).min(3),
            time: left(i),
            sand: (f64::from(left(i)) / f64::from(seconds(FULL * STEP))).min(1.0),
            here: i == place,
            weapon: weapon.name,
            held: ram.u8(weapon.at) != 0,
            marked: ram.u16(0xbfa6 + i * 2) != 0,
        })
        .collect();
    let time = (!hub && plane <= 1).then(|| left(place));
    Some(Status { hub, mixing, missing_mix, plane, flasks: flasks.into(), energy, time, mixes, worlds })
}

/// The sign the game's own mixing screen shows for a mix, the only thing it ever says about it.
#[derive(Clone)]
pub struct Sign {
    pub width: i32,
    pub height: i32,
    /// One letter a pixel: "." nothing, "-" the edge, "o" the sign.
    pub pixels: String,
}
say::fields!(Sign { width, height, pixels });

/// Twelve pictures of one plain sprite each.
const ART: i32 = 0x1280e;

/// The signs, read from the cartridge; none for one they are not found in.
fn signs(rom: &[u8]) -> Option<Vec<Sign>> {
    if rom.len() < ART as usize + 0x1000 || rom.u8(ART) != 0x14 || rom.u8(ART + 1) != 12 {
        return None;
    }
    (0..12)
        .map(|i| {
            let head = ART + 36 + i * 20;
            let piece = ART + rom.u16(ART + rom.u16(head + 18) + 2);
            let size = rom.u16(piece);
            if rom.u8(head + 16) != 1 || size > 15 {
                return None;
            }
            let (width, height) = (((size >> 2) + 1) * 8, ((size & 3) + 1) * 8);
            let pixels = (0..width * height)
                .map(|n| {
                    let (x, y) = (n % width, n / width);
                    let byte = rom.u8(piece + 2 + ((x >> 3) * height + y) * 4 + ((x & 7) >> 1));
                    match if x & 1 != 0 { byte & 15 } else { byte >> 4 } {
                        0 => '.',
                        1..=8 => '-',
                        _ => 'o',
                    }
                })
                .collect();
            Some(Sign { width, height, pixels })
        })
        .collect()
}

#[derive(Clone)]
pub struct Seen {
    pub game: Option<Status>,
    pub signs: Option<Vec<Sign>>,
}
say::fields!(Seen { game, signs });

pub struct Reader {
    /// The console's frames a second: the game counts its sand in frames.
    pub hz: i32,
    signs: Option<Option<Vec<Sign>>>,
}

impl Default for Reader {
    fn default() -> Reader {
        Reader { hz: 60, signs: None }
    }
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let signs = self.signs.get_or_insert_with(|| signs(rom)).clone();
        Seen { game: status(ram, self.hz), signs }
    }
}
