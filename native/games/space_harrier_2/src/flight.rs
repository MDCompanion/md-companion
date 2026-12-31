// SPDX-License-Identifier: GPL-3.0-only
//! The two controls that can change when resuming a flight.

use mdpages::gamestyle::{from_rom, StyleFacts};
use mdpages::ui::{Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::pages::{button_names, Follows};
use shared::{Bytes, View};

const MODE: i32 = 0xf000;
const RAPID: i32 = 0xfe98;
const REVERSE: i32 = 0xfe9a;

/// Check the address operands in the Japan/US cartridge's mode selector, both
/// settings writes and the corresponding reads in the fire and movement code.
pub fn known_layout(rom: &[u8]) -> bool {
    rom.len() == 0x80000
        && rom.u16(0x0308) == MODE
        && rom.u16(0x6aec) == RAPID && rom.u16(0x8636) == RAPID
        && rom.u16(0x6b46) == REVERSE && rom.u16(0x7e96) == REVERSE
}

#[derive(Clone, Copy, PartialEq)]
pub struct Controls {
    rapid: bool,
    reverse: bool,
}
mdpages::say::fields!(Controls { rapid, reverse });

pub struct Reader;

impl View for Reader {
    type Seen = Option<Controls>;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Self::Seen {
        // Mode 3 includes the starting room. Mode 5 lets the player see the
        // effect of switching either option. Exclude the automatic demo.
        if !known_layout(rom) || ram.len() != 0x10000 || !matches!(ram.u16(MODE), 3 | 5) {
            return None;
        }
        let (rapid, reverse) = (ram.u16(RAPID), ram.u16(REVERSE));
        (rapid <= 1 && reverse <= 1).then_some(Controls { rapid: rapid == 1, reverse: reverse == 1 })
    }
}

#[derive(Default)]
pub struct Flight {
    look: Option<Look>,
    controls: Option<Controls>,
    buttons: String,
    fire: String,
    changed: bool,
}

// The settings screen uses the solid version of the alphabet for unselected
// choices. The second set starts 48 tiles into the transfer, at the digit zero.
const LETTERS: StyleFacts = StyleFacts {
    text: 9,
    back: 1,
    shadows: &[0],
    capitals: true,
    frame_line: Some(2),
    frame: Some([48; 9]), // Empty tile beyond the letters. Keep the page borderless.
    ..StyleFacts::new(0, 43, |code| {
        let c = (b'0' + code as u8 - 1) as char;
        c.is_ascii_alphanumeric().then_some(c)
    })
};

impl Flight {
    pub fn from_rom(rom: &[u8]) -> Self {
        // $67BE transfers 96 tiles. The three source registers count words.
        let size = rom.u8(0x67c1) | (rom.u8(0x67c3) << 8);
        let words = rom.u8(0x67c7) | (rom.u8(0x67cb) << 8) | (rom.u8(0x67cf) << 16);
        let start = 2 * words as usize;
        let palette = rom.u32(0x67f8) as usize;
        let look = if start == 0x40a20 && palette == 0x6f848 && size * 2 == 96 * 32 {
            // The reader skips tile zero, so start one tile before the digits.
            from_rom(&LETTERS, rom, start + (48 - 1) * 32, palette + 2 * 32)
        } else {
            None
        };
        Self { look, ..Self::default() }
    }
}

impl Follows for Flight {}

impl Game for Flight {
    type Ask = ();

    const STYLE: Style = Style {
        sheets: &["
            .flight { overflow: auto; height: 100%; line-height: 1.45; font-size: calc(var(--mm) * 4.5); }
            .flight .action { font-size: calc(var(--mm) * 6); font-weight: bold; }
            .flight .steer { margin-top: 1em; }
        "],
        letters: [5.0, 6.0],
        look: &[".look .flight { color: var(--gs-text); background: var(--gs-back); }"],
    };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        let controls = Reader.read(c.rom, c.ram, c.frame);
        self.changed |= self.controls != controls;
        self.controls = controls;
        let buttons = kept.get("buttons").unwrap_or("");
        if self.buttons != buttons || self.fire.is_empty() {
            self.buttons = buttons.to_owned();
            let [a, b, c, _] = button_names(kept);
            self.fire = format!("{a}, {b} or {c}");
            self.changed = true;
        }
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.controls = None;
        self.changed = true;
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("flight", "Flight")]
    }

    fn page<'a>(&'a self, _id: &str, _room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        p.el("div", &["flight"], |p| {
            let Some(controls) = self.controls else {
                return p.say("div", &[], "Flight controls appear in the game’s settings and during play.");
            };
            let fire = if controls.rapid { "Hold to keep firing" } else { "Tap for each shot" };
            p.say("div", &["action"], fire);
            p.say("div", &[], &self.fire);
            let (climb, dive) = if controls.reverse { ("Down", "Up") } else { ("Up", "Down") };
            p.say("div", &["action steer"], &format!("{climb} to climb"));
            p.say("div", &[], &format!("{dive} to descend"));
        });
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }
}
