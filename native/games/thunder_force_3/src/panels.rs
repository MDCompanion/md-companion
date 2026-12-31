// SPDX-License-Identifier: GPL-3.0-only
//! Status puts the weapon in use first, then each one the player can reach in order.

use crate::status::{knows_deaths, knows_harm, weapon_loss, Reader, SHIELD, SHIP_STATE};
use crate::wideview::in_play;
use mdpages::ui::{thousands, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::pages::button_names;
use shared::weaponcards::ShipPages;
use shared::Bytes;
use widescreen::{is_dark, Machine};

const STYLE: &str = "
.status .current { background: #3a3000; color: #ffd54a; font-weight: bold; }
.status .switch { color: #9ee6ff; }
";

struct Guide {
    button: String,
    loss: String,
    shield: Option<String>,
}

impl Guide {
    fn read(c: &Console, kept: &Kept) -> Option<Self> {
        let m = Machine { rom: c.rom, ram: c.ram, vdp: c.vdp };
        if !in_play(&m) || is_dark(c.vdp) || c.ram.u16(SHIP_STATE) == 2 {
            return None;
        }
        let (keeping, lost) = weapon_loss(c.rom, c.ram);
        let mut loss = lost.unwrap_or_else(|| "None".into());
        if keeping? {
            loss.push_str(" (Tweak on)");
        }
        let [_, _, button, _] = button_names(kept);
        // A count the shield cannot hold shows no row.
        let shield = match c.ram.u16(SHIELD) {
            0 => Some("None".into()),
            1 => Some("1 hit left".into()),
            hits @ 2..=3 => Some(format!("{hits} hits left")),
            _ => None,
        };
        Some(Self { button, loss, shield })
    }
}

pub struct Panels {
    ship: ShipPages<Reader>,
    lettering: Option<mdpages::ui::Look>,
    guide: Option<Guide>,
    /// Whether this copy has the death routines and the hit routine that were read.
    deaths: bool,
    harm: bool,
}

impl Panels {
    pub fn new(rom: &[u8]) -> Self {
        Self {
            ship: ShipPages::new(Reader),
            lettering: crate::look::from_rom(rom),
            guide: None,
            deaths: knows_deaths(rom),
            harm: knows_harm(rom),
        }
    }
}

impl shared::pages::Follows for Panels {}

impl Game for Panels {
    type Ask = ();
    const FIRST: &'static str = ShipPages::<Reader>::FIRST;
    const STYLE: Style = Style {
        sheets: &[ShipPages::<Reader>::STYLE.sheets[0], STYLE],
        ..ShipPages::<Reader>::STYLE
    };

    fn look(&self) -> Option<&mdpages::ui::Look> {
        self.lettering.as_ref()
    }

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        if self.ship.watched.after_frame(c) {
            self.guide = Guide::read(c, kept);
        }
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.guide = None;
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            "switches" | "shield" if !self.deaths => Now::Absent,
            "harm" if !self.harm => Now::Absent,
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        self.ship.entries()
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        let ("status", Some(guide), Some(Some(s))) = (id, &self.guide, self.ship.watched.seen()) else {
            return self.ship.page(id, room, p);
        };
        let Some(current) = s.held.iter().position(|&name| name == s.weapon) else {
            return self.ship.page(id, room, p);
        };
        p.el("div", &["status"], |p| {
            let mut row = |class: &str, label: &str, value: &str| {
                p.el("div", &["row", class], |p| {
                    p.say("span", &[], label);
                    p.say("b", &[], value);
                });
            };
            row("", &s.place, &format!("Lives {}", s.lives));
            row("current", "In use", s.weapon);
            if let Some(shield) = &guide.shield {
                row("", "Shield", shield);
            }
            row("", "Weapons lost on death", &guide.loss);
            // The switch routine wraps at five and skips empty slots. The reader already
            // removed them, so the distance in this circular list is the number of presses.
            for presses in 1..s.held.len() {
                let weapon = s.held[(current + presses) % s.held.len()];
                let press = match presses {
                    1 => format!("Press {} once", guide.button),
                    2 => format!("Press {} twice", guide.button),
                    _ => format!("Press {} {presses} times", guide.button),
                };
                row("switch", &press, weapon);
            }
            row("", "Score", &thousands(s.score));
            row("", "Next life at", &thousands(s.next));
        });
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }
}
