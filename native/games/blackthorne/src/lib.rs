// SPDX-License-Identifier: GPL-3.0-only
//! Blackthorne, US 32X cartridge. The game draws its inventory on the Mega Drive layer.

pub mod added;
pub mod game;
mod pages;

use shared::pages::{Pages, Squares};
use shared::{Bytes, Module, View};

pub static MODULE: Module = Module {
    game: &game::GAME,
    cartridges: game::CARTRIDGES,
    tweaks: game::TWEAKS,
    picture: || Box::new(md32x::Picture::default()),
    view: || Box::new(Reader),
    pages: Some(&Pages {
        rows: &[],
        squares: Squares { left: true, top: false },
        open: |with| {
            let page = pages::Inventory::new(with.rom)?;
            with.show(page)
        },
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

#[derive(Clone, Copy, PartialEq)]
struct Status {
    energy: i32,
    capacity: i32,
    items: [i32; 8],
    selected: usize,
}
mdpages::say::fields!(Status { energy, capacity, items, selected });

struct Reader;

impl View for Reader {
    type Seen = Option<Status>;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Self::Seen {
        // The SH-2's 256 KiB SDRAM. The energy pointer and the item row come from
        // the game's HUD updates. The refill at $020698BC uses the same ceiling.
        if ram.len() != 0x40000 {
            return None;
        }
        let address = ram.u32(0x39b9c);
        if !(0x06000000..0x06040000).contains(&address) || address & 1 != 0 {
            return None;
        }
        let energy = ram.s16((address - 0x06000000) as i32).max(0);
        let capacity = ram.u16(0x3c276);
        let cursor = ram.u16(0x3c430);
        let items = std::array::from_fn(|i| ram.u16(0x3c432 + 2 * i as i32));
        if capacity == 0 || energy > capacity || cursor > 14 || cursor & 1 != 0 || items.iter().any(|&id| id > 10) {
            return None;
        }
        Some(Status { energy, capacity, items, selected: cursor as usize / 2 })
    }
}
