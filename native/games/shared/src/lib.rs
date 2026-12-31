// SPDX-License-Identifier: GPL-3.0-only
//! What the games' crates share, and `Module`, the interface of each to the program.

pub mod added;
pub mod axepages;
pub mod blind;
pub mod blockmap;
mod bytes;
pub mod chunked;
pub mod clock;
pub mod comparetable;
pub mod ecco;
pub mod figures;
pub mod follow;
pub mod goals;
pub mod list;
pub mod lookwatch;
pub mod marks;
pub mod nameentry;
pub mod opened;
pub mod pages;
pub mod scratch;
pub mod seenland;
pub mod sentence;
pub mod stickcursor;
pub mod stagemap;
pub mod starpages;
pub mod streetpages;
pub mod touch;
pub mod twin;
pub mod watched;
pub mod weaponcards;
pub mod writer;
pub mod zoom;

pub use ::facts;
pub use bytes::{fnv, hash_bytes, Bytes};
pub use serde_json;

use facts::{Cartridge, Change, Edit, Game, Times, Tweak};
use follow::Follow;
use mdengine::cartridge::{SaveMemory, Saves};
use mdengine::eeprom::Lines;
use widescreen::{Machine, Picture};

/// One game. It applies to the copies its `cartridges` name; any other copy plays on the plain console.
pub struct Module {
    pub game: &'static Game,
    pub cartridges: &'static [Cartridge],
    pub tweaks: &'static [Tweak],
    /// Makes the bigger picture, in its state at power-on.
    pub picture: fn() -> Box<dyn Picture>,
    /// Makes the reader of what the pages show, in its state before the first `read`.
    pub view: fn() -> Box<dyn Said>,
    /// None for a game without a second screen.
    pub pages: Option<&'static pages::Pages>,
    /// Its touch controls, if any.
    pub hands: Option<&'static touch::Hands>,
    /// For a game that can warn of danger while it runs fast.
    pub slow_down: Option<&'static SlowDown>,
    /// Whether no game is in progress: the logos, the title screen, its menus, a demonstration. None where that
    /// cannot be told for certain: a wrong yes would keep the player's place from being saved.
    pub at_title: fn(&Machine) -> Option<bool>,
}

/// An option, on by default: back to normal speed when something new needs the player.
pub struct SlowDown {
    pub label: &'static str,
    pub hint: &'static str,
    /// None for a cartridge whose addresses are not known.
    pub open: fn(rom: &[u8]) -> Option<Box<dyn LookOut>>,
}

pub trait LookOut {
    /// Called at intervals, whatever the speed. Returns what is new since the last call, in a word or two.
    fn look(&mut self, ram: &[u8]) -> Option<&'static str>;
    /// A saved state was loaded, or the player rewound.
    fn forget(&mut self);
}

/// Takes a look from the running console, while the console shows it.
pub type LiveLook = fn(&mdengine::vdp::Vdp) -> Option<pages::Look>;

/// Reads what the pages show from the cartridge and work RAM.
pub trait View {
    type Seen: say::Say;

    /// `frame` is the console's: one that is not a little later than the last means that a saved state was loaded or a rewind ended.
    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Self::Seen;

    /// Called after every frame, for what only the VDP holds.
    fn after_frame(&mut self, _m: &Machine) {}

    /// The look of Saves and Tweaks for a disc without pages of its own. Read once on opening.
    fn shared_look(&self, _disc: &pages::Sectors<'_>) -> Option<pages::Look> {
        None
    }

    /// The same where the look shows only during play: how to read it from the player's console.
    fn live_look(&self) -> Option<LiveLook> {
        None
    }

    /// For a game that does more than show the current moment.
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        None
    }
}

/// Any game's `View` as one type, with what it reads written as text to compare.
pub trait Said {
    fn lines(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> String;
    fn shared_look(&self, disc: &pages::Sectors<'_>) -> Option<pages::Look>;
    fn live_look(&self) -> Option<LiveLook>;
    fn follow(&mut self) -> Option<&mut dyn Follow>;
    fn after_frame(&mut self, m: &Machine);
}

impl<V: View> Said for V {
    fn lines(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> String {
        say::lines(&self.read(rom, ram, frame))
    }

    fn after_frame(&mut self, m: &Machine) {
        View::after_frame(self, m);
    }

    fn shared_look(&self, disc: &pages::Sectors<'_>) -> Option<pages::Look> {
        View::shared_look(self, disc)
    }

    fn live_look(&self) -> Option<LiveLook> {
        View::live_look(self)
    }

    fn follow(&mut self) -> Option<&mut dyn Follow> {
        View::follow(self)
    }
}

/// The memory for saved games, where the cartridge's header does not say it or says it wrongly.
pub fn saves(game: &Game) -> Option<Saves> {
    if let Some(wires) = game.eeprom {
        return Some(Saves::Eeprom(if wires == "ea" { Lines::ElectronicArts } else { Lines::Sega }));
    }
    let memory = |s: &facts::Save| {
        let lane = ["both", "odd", "even"].iter().position(|&lane| lane == s.lane).unwrap_or(0);
        Saves::Memory(SaveMemory { start: s.start, end: s.end, lane: lane as u32 })
    };
    game.save.as_ref().map(memory).or(game.no_save.then_some(Saves::None))
}

/// The patch for the choice `value` of a Tweak that fits this cartridge.
pub fn fitting(tweak: &Tweak, value: &str, rom: &[u8]) -> Option<mdengine::patch::Patch> {
    tweak.choices.iter().filter(|c| c.value == value).map(|c| patch(&c.patch, rom)).find(|p| p.check(rom).is_ok())
}

/// A Tweak's patch in the engine's own type, for the cartridge `rom` without patches.
pub fn patch(of: &facts::Patch, rom: &[u8]) -> mdengine::patch::Patch {
    let edit = |change: &Change| {
        let (at, length) = (change.at(), change.length());
        // Empty past the end of the ROM, which `check` refuses.
        let was = rom.get(at as usize..at as usize + length).unwrap_or_default();
        let (known, put) = match *change {
            Edit { expect, put, .. } => (expect, put.to_vec()),
            Times { expect, by, .. } => {
                let times = |word: &[u8]| u16::from_be_bytes([word[0], word[1]]).wrapping_mul(by).to_be_bytes();
                (expect, was.chunks_exact(2).flat_map(times).collect())
            }
        };
        let rest = was.get(known.len()..).unwrap_or_default();
        mdengine::patch::Edit { at, expect: [known, rest].concat(), put }
    };
    mdengine::patch::Patch { id: of.id, edits: of.edits.iter().map(edit).collect() }
}
