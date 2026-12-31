// SPDX-License-Identifier: GPL-3.0-only
//! The game's look: that of the cartridge, until the character screen shows it with other colours.

use crate::look::{from_rom, read};
use mdpages::ui::Look;
use mdpages::Console;

/// Frames from one look at the console to the next.
const EVERY: u64 = 30;

#[derive(Default)]
pub struct Worn {
    look: Option<Look>,
    /// Read once: taken when the next reading is the same, as colours change while a screen comes or goes.
    first: Option<Look>,
}

impl Worn {
    pub fn from_rom(rom: &[u8]) -> Worn {
        Worn { look: from_rom(rom), first: None }
    }

    pub fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    pub fn after_frame(&mut self, c: &Console, jumped: bool) {
        if jumped {
            self.first = None;
        }
        if c.frame % EVERY == 0 {
            let look = read(c.vdp);
            if look.is_some() && look == self.first {
                self.look.clone_from(&look);
            }
            self.first = look;
        }
    }
}
