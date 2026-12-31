// SPDX-License-Identifier: GPL-3.0-only
//! Final Fight CD (European Mega-CD). Each player's health, spare lives and the score that earns the next one, and the credits.

pub mod added;
mod look;

use mdengine::renderer::Renderer;
use mdpages::console::is_dark;
use mdpages::gamestyle::Source;
use mdpages::ui::{thousands, when, Look, Own, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::facts::{self, Table};
use shared::follow::{Around, Follow, Frame};
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{Bytes, Module, View};

pub const DISC_MARK: &str = "456898D7C6F73E673FA3114455826D9FAADA0681";

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "cd-740da267",
        title: "Final Fight CD",
        six_button: false,
        speed_steps: false,
        tall_table: false,
        button_names: Table(&[("Start", "Pause or resume")]),
        touch_names: Table(&[]),
        right_stick: Table(&[]),
        title_buttons: &[],
        buttons_help: Some("The game's own Pad Mode decides which of <b>A</b>, <b>B</b> and <b>C</b> is Jump, Attack and, in some layouts, Special."),
        pad: Table(&[]),
        keys: Table(&[]),
        settings: Table(&[]),
        save: None,
        no_save: false,
        eeprom: None,
    },
    cartridges: &[],
    tweaks: &[],
    picture: || Box::new(Renderer::new()),
    view: || Box::new(Reader),
    pages: Some(&Pages {
        rows: &[THEME],
        squares: Squares { left: false, top: false },
        open: |with| with.show(Status { current: [None; 2], credits: 0, changed: true, look: None }),
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

/// The fighters' records, and the controllers that $FF3540 and $FF354C pair with them.
const FIGHTERS: [i32; 2] = [0xb1c4, 0xb284];
const CONTROLLERS: [i32; 2] = [0x987e, 0x98be];
/// Player two's part of the top window stands so many bytes after player one's ($FF0EC6 and $FF0EEA).
const APART: i32 = 0x2c;
/// The credits left, for both players together: 3 at the start ($FF12C2), one less when someone joins or continues ($FF22B0).
const CREDITS: i32 = 0x8ea2;
const FULL: i32 = 14 * 8;

#[derive(Clone, Copy, PartialEq)]
struct Fighter {
    health: i32,
    spares: i32,
    /// The score for the next life, in tens of thousands; 0 when no more can be earned.
    next: i32,
}
mdpages::say::fields!(Fighter { health, spares, next });

/// Two decimal digits, one in each half of the byte.
fn decimal(n: i32) -> Option<i32> {
    (n & 15 <= 9 && n >> 4 <= 9).then_some(10 * (n >> 4) + (n & 15))
}

/// $FF34DC gives a life when the score at +$84 reaches the word at +$92, both decimal and counted in tens of thousands. That word
/// then goes up by the step that the game's options set ($FF352A). From a million points on nothing is given ($FF34BE).
fn next_life(ram: &[u8], at: i32) -> i32 {
    let score = decimal(ram.u16(at + 0x84));
    let next = decimal(ram.u16(at + 0x92));
    match (score, next, ram.u8(at + 0x90)) {
        (Some(score), Some(next), 0 | 2) if next > score => next,
        _ => 0,
    }
}

fn points_left(ram: &[u8], at: i32, next: i32) -> Option<i32> {
    if next == 0 {
        return None;
    }
    // The game compares only the high word. Include the four lower decimal digits for the distance.
    let score = decimal(ram.u16(at + 0x84))? * 10_000
        + decimal(ram.u8(at + 0x86))? * 100
        + decimal(ram.u8(at + 0x87))?;
    let left = next * 10_000 - score;
    (left > 0).then_some(left)
}

struct Reader;

impl View for Reader {
    type Seen = Option<Fighter>;

    fn read(&mut self, _: &[u8], ram: &[u8], _: u64) -> Self::Seen {
        fighter(ram, 0)
    }
}

fn fighter(ram: &[u8], player: usize) -> Option<Fighter> {
    let (at, number) = (FIGHTERS[player], player as i32);
    // $FF12FA selects human play. $FF1740 enters the stage, $FF1836 starts the exit.
    // The join bit can already be set on character select. Require the fighting
    // state and the same player index that the HUD routine at $FF4C90 uses.
    if ram.len() != 0x10000
        || ram.u8(0x8ea6) != 1
        || ram.u16(0x8e9c) != 0
        || ram.u16(0x94fa) != 6
        || ram.u8(0x951b) != 0
        || ram.u8(0x951c) != 0
        || ram.u8(0x8ea4) >> number & 1 == 0
        || ram.u8(CONTROLLERS[player] + 2) != 0
        || ram.u8(at) & 1 == 0
        || ram.u8(at + 2) != 2
        || ram.u8(at + 0x13) != number
        || ram.u8(at + 0x14) > 2
    {
        return None;
    }
    // $FF5D42 restores health from the maximum. $FF4CD2 draws up to 14 tiles of 8.
    let health = ram.s16(at + 0x18);
    if ram.u16(at + 0x1c) != FULL || !(1..=FULL).contains(&health) {
        return None;
    }
    // $FF4BF8 subtracts the current life in packed decimal.
    let stock = decimal(ram.u8(at + 0x80)).filter(|&stock| stock > 0)?;
    Some(Fighter { health, spares: stock - 1, next: next_life(ram, at) })
}

// Reject a record left in memory when the top window no longer shows this
// portrait, name and count. $FF4C2E indexes two tile numbers per fighter.
fn visible(c: &Console, player: usize, fighter: &Fighter) -> bool {
    let v = c.vdp;
    if is_dark(v) || !v.h40() || v.reg[18] & 0x9f != 5 {
        return false;
    }
    let tiles = &v.vram[..];
    let window = (i32::from(v.reg[3] & 0x3c) << 10) + APART * player as i32;
    let face = 0x4c6a + 4 * c.ram.u8(FIGHTERS[player] + 0x14);
    let tens = if fighter.spares < 10 { 0xe19a } else { 0xe190 + fighter.spares / 10 };
    tiles.u16(window + 0x82) == c.ram.u16(face)
        && tiles.u16(window + 0x86) == c.ram.u16(face + 2)
        && tiles.u16(window + 0x8e) == tens
        && tiles.u16(window + 0x90) == 0xe190 + fighter.spares % 10
        && tiles.u16(window + 0x122) == 0xe0df
}

struct Status {
    current: [Option<(Fighter, Option<i32>)>; 2],
    credits: i32,
    changed: bool,
    /// The game's own letters, once a fight has shown them whole.
    look: Option<Look>,
}

impl Follows for Status {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(self)
    }
}

impl Follow for Status {
    fn open(&mut self, _: &[u8], _: u64, _: Around) {}

    fn jumped(&mut self, _: Frame, _: &str) {
        self.set_state("", 0);
    }
}

impl Game for Status {
    type Ask = ();

    const STYLE: Style = Style {
        sheets: &["
            .fighter { height: 100%; overflow-y: auto; font-size: calc(5 * var(--mm)); line-height: 1.4; color: #eef7ff; }
            .fighter .head { font-weight: bold; color: #83daff; margin-bottom: 0.5em; }
            .fighter .row { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0 0.5em; }
            .fighter b { font-size: calc(6 * var(--mm)); font-weight: bold; color: #ffe670; }
            .fighter .bar { height: 1.1em; background: #352634; border: 2px solid #91a7c4; margin-bottom: 0.6em; }
            .fighter .fill { height: 100%; background: #ffe34f; }
            .fighter .low { background: #ff715e; }
        "],
        letters: [5.0, 6.0],
        look: &["
            .look .fighter, .look .fighter .head { color: var(--gs-text); }
            .look .fighter .head, .look .fighter b { font-size: var(--gs-head); }
            .look .fighter b { color: var(--gs-figure); }
            .look .fighter .bar { background: var(--gs-back); border-color: var(--gs-text); border-radius: 0; }
            .look .fighter .fill { background: var(--gs-figure); }
            .look .fighter .low { background: #ff715e; }
        "],
    };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _: &mut Kept) {
        let next = [0, 1].map(|player| {
            let f = fighter(c.ram, player).filter(|f| visible(c, player, f))?;
            Some((f, points_left(c.ram, FIGHTERS[player], f.next)))
        });
        let credits = c.ram.u8(CREDITS);
        self.changed |= self.current != next || self.credits != credits;
        (self.current, self.credits) = (next, credits);
        // Only while the window is up are its letters known to be in video memory.
        if self.look.is_none() && c.frame % 30 == 0 && next.iter().any(Option::is_some) {
            self.look = look::live(&Source { vram: &c.vdp.vram[..], cram: &c.vdp.cram, reg: &c.vdp.reg[..] });
            self.changed |= self.look.is_some();
        }
    }

    fn set_state(&mut self, _: &str, _: u64) {
        self.current = [None; 2];
        self.changed = true;
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status")]
    }

    fn page<'a>(&'a self, _: &str, room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        p.el("div", &["fighter"], |p| {
            if self.current.iter().all(Option::is_none) {
                p.text("Waiting for a player’s health bar.");
                return;
            }
            for (player, fighter) in self.current.iter().enumerate() {
                let Some((fighter, left)) = fighter else { continue };
                p.say("div", &["head"], if player == 0 { "Player 1" } else { "Player 2" });
                row(p, "Health", &format!("{} / {FULL}", fighter.health));
                p.el("div", &["bar"], |p| {
                    let fill = Own::percent(100.0 * fighter.health as f32 / FULL as f32);
                    p.sized("div", &["fill", when(fighter.health * 4 <= FULL, "low")], fill, |_| {});
                });
                row(p, "Spare lives", &fighter.spares.to_string());
                if fighter.next > 0 {
                    // Reserve space for two six-digit scores so the row stays put as the gap shrinks.
                    let value = match left {
                        Some(points) if room.units() >= 108.0 => format!("{}0,000 ({} to go)", fighter.next, thousands(points)),
                        _ => format!("{}0,000", fighter.next),
                    };
                    row(p, "Next life at", &value);
                }
            }
            if self.credits <= 9 {
                row(p, "Credits", &self.credits.to_string());
            }
        });
    }

    fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
        None
    }
}

fn row(p: &mut Page<'_, Act<()>>, name: &str, value: &str) {
    p.el("div", &["row"], |p| {
        p.say("div", &[], name);
        p.say("b", &[], value);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fight(player: usize) -> Vec<u8> {
        let mut ram = vec![0; 0x1_0000];
        let at = FIGHTERS[player] as usize;
        for (place, value) in [(0x8ea6, 1), (0x94fb, 6), (0x8ea4, 1 << player), (at, 1), (at + 2, 2), (at + 0x13, player as u8)] {
            ram[place] = value;
        }
        // 56 of 112 health, three lives with the one in play, 123,450 points and the next life at 300,000.
        for (place, value) in [(0x19, 56), (0x1d, 112), (0x80, 3), (0x85, 0x12), (0x86, 0x34), (0x87, 0x50), (0x90, 2), (0x93, 0x30)] {
            ram[at + place] = value;
        }
        ram
    }

    #[test]
    fn each_player_is_read_from_their_own_record() {
        for player in [0, 1] {
            let ram = fight(player);
            assert!(fighter(&ram, player) == Some(Fighter { health: 56, spares: 2, next: 30 }));
            assert!(fighter(&ram, 1 - player).is_none());
        }
    }

    #[test]
    fn only_the_gap_needs_the_lower_score_digits() {
        let mut ram = fight(0);
        let at = FIGHTERS[0];
        ram[at as usize + 0x87] = 0xfa;
        let next = next_life(&ram, at);
        assert_eq!(next, 30);
        assert_eq!(points_left(&ram, at, next), None);
        ram[at as usize + 0x85] = 0x1a;
        assert_eq!(next_life(&ram, at), 0);
    }

    #[test]
    fn no_life_is_promised_past_the_last_one() {
        let mut ram = fight(0);
        let at = FIGHTERS[0] as usize;
        // What the game's own addition makes of the step FFFF, which stands for no second life.
        ram[at + 0x92..][..2].copy_from_slice(&[0x66, 0x75]);
        assert_eq!(next_life(&ram, FIGHTERS[0]), 0);
        ram[at + 0x92..][..2].copy_from_slice(&[0x00, 0x12]);
        assert_eq!(next_life(&ram, FIGHTERS[0]), 0, "reached already");
    }
}
