// SPDX-License-Identifier: GPL-3.0-only
//! Enters a typed name, and notes which menu the game is in: that is told by the return addresses on the processor's stack,
//! which only the game's hand sees.

use shared::nameentry::{force_grid, force_marker, Grid, NameEntry, Prompt};
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;
use std::cell::Cell;
use std::ops::Range;

/// Return addresses inside ExecuteShopMenu and ExecuteChurchMenu, the one a shop's list on screen ($E49E) goes back to,
/// and the one of the member list ($16E30) that asks who gets a purchase (the call at $16A1E).
const SHOP: Range<u32> = 0x168ff..0x16db0;
const PRIEST: Range<u32> = 0x17029..0x175de;
const LIST_BACK: u32 = 0x16e74;
const BUYER_BACK: u32 = 0x16a22;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Menu {
    #[default]
    None,
    Shop,
    /// A shop's list is on screen.
    List,
    /// The shop asks who gets a purchase.
    Buyer,
    Priest,
}

// The hand and the pages of a game run on one thread, and only one game at a time.
thread_local!(static MENU: Cell<Menu> = const { Cell::new(Menu::None) });

/// The menu the game was in as the last frame began.
pub fn menu() -> Menu {
    MENU.get()
}

fn menu_at(ram: &[u8], stack: u32) -> Menu {
    let mut at = Menu::None;
    let from = (stack & 0xfffe) as i32;
    if from < 0xfc00 {
        return at;
    }
    for a in (from..=0xfffc).step_by(2) {
        match ram.u32(a) {
            LIST_BACK => return Menu::List,
            BUYER_BACK => return Menu::Buyer,
            v if at == Menu::None && SHOP.contains(&v) => at = Menu::Shop,
            v if at == Menu::None && PRIEST.contains(&v) => at = Menu::Priest,
            _ => {}
        }
    }
    at
}

static NAME: Grid = force_grid(8, |now| force_marker(now, 0x9c4a, 0x3001, 8, 0xfff0, 0x16461a));

struct Ear(NameEntry);

impl Hand for Ear {
    fn touch(&mut self, _now: &Moment, _touch: Touch) -> bool {
        false
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        MENU.set(menu_at(now.m.ram, now.cpu.r[15]));
        self.0.frame(now, held)
    }

    fn cancel(&mut self) {
        MENU.set(Menu::None);
        self.0.cancel();
    }

    fn said(&mut self) -> Option<String> {
        self.0.said()
    }

    fn prompt(&self, now: &Moment) -> Option<Prompt> {
        self.0.prompt(now)
    }

    fn typed(&mut self, now: &Moment, text: &str) -> String {
        self.0.enter(now, text)
    }

    fn busy(&self) -> bool {
        self.0.busy()
    }
}

pub static HANDS: Hands = Hands {
    label: "",
    hint: "",
    controls: "",
    on_with_touch: false,
    changes: &[],
    open: |rom| crate::tables::fits(rom).then(|| Box::new(Ear(NameEntry::new(&NAME))) as Box<dyn Hand>),
};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_stack_tells_the_menu() {
        let stack = |back: &[u32]| {
            let mut ram = vec![0; 0x10000];
            ram[0xff00..][..back.len() * 4].copy_from_slice(&back.iter().flat_map(|b| b.to_be_bytes()).collect::<Vec<_>>());
            ram
        };
        let at = |back: &[u32]| menu_at(&stack(back), 0xff_ff00);
        assert_eq!(at(&[0x1234, 0x16900]), Menu::Shop);
        assert_eq!(at(&[0x16900, 0x16e74]), Menu::List);
        assert_eq!(at(&[0x16e3c, 0x16a22]), Menu::Buyer);
        assert_eq!(at(&[0x17100]), Menu::Priest);
        assert_eq!(at(&[0x168fe, 0x175de]), Menu::None);
        // Not a stack yet.
        assert_eq!(menu_at(&stack(&[0x16900]), 0), Menu::None);
    }
}
