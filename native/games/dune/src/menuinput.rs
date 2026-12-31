// SPDX-License-Identifier: GPL-3.0-only
//! Dune's touches: the player's option, off by default as on the console, but on by default where the main pointer is a
//! touch screen: it acts only on taps, so play with the pad is unchanged. A tap on the battlefield goes to tapselect.rs,
//! which places the game's cursor there and presses A between two frames; one on the radar box or on the map moves the view
//! (jump.rs). In a building's menu (build.rs) and on the screens before the battlefield (frontend.rs) a tap becomes pad
//! presses only. The Build page presses what the menu offers.
//!
//! Unlike other games' hands this one changes the console's memory: `CHANGES` names all of it.

use crate::build::*;
use crate::frontend::FrontChooser;
use crate::jump::*;
use crate::panels::{mission_bounds, CAMERA_X, CAMERA_Y, SQUARE_PIXELS};
use crate::tapselect::*;
use crate::wideview::{pictures_known, play_layout};
use mdengine::game::Watches;
use shared::touch::{Change, Changes, Hand, Hands, Moment, Touch};
use shared::Bytes;
use std::collections::VecDeque;
use widescreen::Spot;

/// The changes of the console's memory that these features make.
pub static CHANGES: &[Changes] = &[
    Changes {
        what: "A tap on the map, on the radar box or beside the console's picture: the view goes there",
        work: &[MASTER_X, MASTER_Y, CAMERA_X, CAMERA_Y, HSCROLL[0], HSCROLL[1], VSCROLL[0], VSCROLL[1]],
        cells: true,
    },
    Changes {
        what: "A tap on the battlefield, or on the Build page something of a building whose menu is closed: the cursor goes there",
        work: &[CURSOR_X, CURSOR_Y],
        cells: false,
    },
];

/// The Build page sends the factory key and three bytes: starting highlight, target place, item.
pub const CHOOSE: &str = "choose";
/// The factory key and the item's type, below 0 for the menu alone.
pub const OPEN: &str = "open";

/// Buttons to press, or why it was given up.
pub type Step = Result<u32, String>;

pub struct DuneHand {
    catalogue: Option<Catalogue>,
    front: FrontChooser,
    builder: BuildRunner,
    jumper: CameraJumper,
    selector: TapSelector,
    said: VecDeque<String>,
}

/// None on a cartridge whose picture table is not known.
pub fn open(rom: &[u8]) -> Option<Box<dyn Hand>> {
    pictures_known(rom).then(|| {
        Box::new(DuneHand {
            catalogue: read_catalogue(rom),
            front: FrontChooser::default(),
            builder: BuildRunner::default(),
            jumper: CameraJumper::default(),
            selector: TapSelector::default(),
            said: VecDeque::new(),
        }) as Box<dyn Hand>
    })
}

impl DuneHand {
    /// Whether it was taken, with a line for the player when it was not.
    fn taken(&mut self, done: Result<(), &'static str>) -> bool {
        self.said.extend(done.err().map(String::from));
        done.is_ok()
    }

    fn tap(&mut self, now: &Moment, Spot { x, y, display }: Spot) -> bool {
        let m = &now.m;
        if !play_layout(m) {
            // A building's menu fills the screen: a tap on one of its places chooses that item with the pad.
            if menu_open(m.ram) {
                let Some(factory) = live_menu(now) else { return self.taken(Err("Not in this menu now.")) };
                let place = menu_place_at(x, y).filter(|&p| m.ram.u8(MENU_ITEMS + p) != ITEM_EMPTY);
                let done = place.map(|p| self.choose(m.ram, factory, p, false)).ok_or("Tap one of the menu's pictures or words.");
                return self.taken(done);
            }
            // The title, the houses and the mentat: a tap on an entry chooses it with the pad.
            if let Some(done) = self.front.tap(m, x, y) {
                return self.taken(done);
            }
        }
        let done = match tap_refusal(m) {
            Some(why) => Err(why),
            None if display => match radar_place(m.ram, x, y) {
                // The radar box: the view moves there, nothing is selected.
                Some((x, y)) => {
                    self.selector.cancel();
                    self.builder.cancel();
                    self.jumper.ask(x, y);
                    Ok(())
                }
                None => Err("That is the side panel: use the buttons there."),
            },
            None => self.selector.tap(now, x, y).inspect(|_| self.builder.cancel()),
        };
        self.taken(done)
    }

    fn choose(&mut self, ram: &[u8], factory: Factory, place: i32, page: bool) {
        let name = menu_item(ram, place, self.catalogue.as_ref()).map_or_else(|| "that".into(), |i| i.name);
        self.selector.cancel();
        self.builder.cancel();
        self.builder.chooser.choose(ram, factory, place, name, page);
    }

    fn press(&mut self, now: &Moment, what: &str, [key, item]: [i32; 2]) -> bool {
        let ram = now.m.ram;
        let Some(catalogue) = &self.catalogue else { return false };
        let Some(factory) = Factory::from_key(key, ram) else { return self.taken(Err("That building has changed.")) };
        match what {
            CHOOSE => {
                let (from, place, code) = (item >> 16, (item >> 8) & 0xff, item & 0xff);
                if live_menu(now) != Some(factory) || !(0..MENU_PLACES).contains(&place) || ram.u8(MENU_ITEMS + place) != code {
                    return self.taken(Err("Not in this menu now."));
                }
                if from != highlight(ram) {
                    return self.taken(Err("Stopped: the selection changed."));
                }
                self.choose(ram, factory, place, true);
            }
            OPEN if play_layout(&now.m) || live_menu(now) == Some(factory) => self.builder.open(factory, item, catalogue),
            OPEN => return self.taken(Err("That building's menu is unavailable.")),
            _ => return false,
        }
        true
    }

    fn step(&mut self, now: &Moment, held: u32, changes: &mut Vec<Change>) -> Step {
        self.said.extend(self.builder.frame(now, &mut self.selector, held));
        if self.front.busy() {
            self.front.frame(&now.m, held)
        } else if self.builder.chooser.busy() {
            let step = self.builder.chooser.frame(now, held);
            self.said.extend(self.builder.chooser.chose.take());
            step
        } else if self.jumper.waiting() {
            self.jumper.frame(now, changes)
        } else {
            self.selector.frame(now, changes).inspect_err(|_| self.builder.cancel())
        }
    }
}

impl Hand for DuneHand {
    fn power_on(&mut self, watches: &mut Watches) {
        watches.code(PACER as u32);
    }

    fn touch(&mut self, now: &Moment, touch: Touch) -> bool {
        match touch {
            Touch::Tap(spot) => self.tap(now, spot),
            Touch::Map { x, y } => {
                let bounds = mission_bounds(now.m.ram).ok_or("Not now: no battlefield.");
                let done = bounds.map(|b| self.jumper.ask(b.left * SQUARE_PIXELS + x, b.top * SQUARE_PIXELS + y));
                self.taken(done)
            }
            Touch::Press { what, numbers } => self.press(now, what, numbers),
            _ => false,
        }
    }

    fn frame(&mut self, now: &Moment, held: u32, changes: &mut Vec<Change>) -> u32 {
        self.step(now, held, changes).unwrap_or_else(|why| {
            self.said.push_back(why);
            0
        })
    }

    fn reached(&mut self, now: &Moment, changes: &mut Vec<Change>) {
        if now.cpu.pc == PACER as u32 {
            self.jumper.at_pass(now, changes);
            self.selector.at_pass(now, changes);
        }
    }

    fn cancel(&mut self) {
        self.front.cancel();
        self.builder.cancel();
        self.jumper.cancel();
        self.selector.cancel();
    }

    fn said(&mut self) -> Option<String> {
        self.said.pop_front()
    }

    fn busy(&self) -> bool {
        self.builder.busy() || self.jumper.waiting()
    }
}

pub static HANDS: Hands = Hands {
    label: "Tap to select and command",
    hint: "On: a click or tap on the picture works as the game's cursor and buttons there. Tap your unit to select it, then tap ground to move it there or an enemy to attack it; tap your building to open its menu, then a picture in the menu to build it; with a building ready, tap where it goes. Tap the radar box to move the view. On the title, the houses, the mentat's questions and the options, tap what you want. Off: as on the console. On by default on a touch screen.",
    controls: "Tap to select and command (Controls page; on by default on a touch screen, off elsewhere): a click or tap on the battlefield puts the cursor there and presses A. Tap one of your units to select it, then ground to send it there or an enemy to attack; tap your building for its menu, and a picture or word in the menu to choose it; with a finished building waiting, tap where its top left goes. A tap on the radar box or in widescreen's margin moves the view there. On the title, the houses, the mentat's talk and questions, the options and ARE YOU SURE?, a tap chooses what it is on (the mentat's talk: anywhere, to go on).",
    on_with_touch: true,
    changes: CHANGES,
    open,
};

#[cfg(test)]
mod tests {
    use super::*;
    use crate::panels::{CAMERA_X, CAMERA_Y};
    use mdengine::vdp::Vdp;
    use widescreen::Machine;

    fn put(ram: &mut [u8], at: i32, word: i32) {
        ram[at as usize..][..2].copy_from_slice(&(word as u16).to_be_bytes());
    }

    #[test]
    fn a_jump_writes_only_what_is_listed_and_stays_inside_the_limits() {
        let (rom, vdp, mut ram) = (vec![0; 0x100], Vdp::new(false), vec![0; 0x10000]);
        // Least y, greatest y, least x, greatest x.
        for (n, limit) in (0..).zip([512, 1312, 512, 1216]) {
            put(&mut ram, LIMITS + n * 2, limit);
        }
        let m = Machine { rom: &rom, ram: &ram, vdp: &vdp };
        for (x, y) in [(0, 0), (GRID_PIXELS - 1, 0), (0, GRID_PIXELS - 1), (GRID_PIXELS - 1, GRID_PIXELS - 1)] {
            let mut changes = Vec::new();
            jump(&m, x, y, None, &mut changes);
            let words: Vec<(i32, i32)> = changes.iter().filter_map(|c| if let Change::Work { at, word } = c { Some((*at, *word)) } else { None }).collect();
            assert!(words.iter().all(|(at, _)| CHANGES[0].work.contains(at)), "{words:x?}");
            let put = |at: i32| words.iter().find(|w| w.0 == at).unwrap().1;
            for (across, down) in [(MASTER_X, MASTER_Y), (CAMERA_X, CAMERA_Y)] {
                assert!((512..=1216).contains(&put(across)) && (512..=1312).contains(&put(down)), "{words:x?}");
            }
        }
    }
}
