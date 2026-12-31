// SPDX-License-Identifier: GPL-3.0-only
//! Everything the pages show, read together. It holds only what the player has found or asked for: what is left out here
//! never reaches a page.

use crate::battle::{around_view, fight_view, spells_view};
use crate::compare::{compare_view, GainWatch};
use crate::goals::{goal_places, story};
use crate::labyrinth::{back_way, goal_way, left_behind, marks_of, orders_view};
use crate::met::Met;
use crate::options::MapChoices;
use crate::panels::{read_automap, read_party, Guide, SitdViews};
use crate::tables::Cart;
use mdpages::Kept;
use shared::View;

/// The names under which what the player opened is kept, in the order of `Guide`.
pub const GUIDE: [&str; 7] = ["back", "goal", "how", "missed", "ores", "pyra", "others"];

impl Guide {
    pub fn read(kept: &Kept) -> Guide {
        let [back, goal, how, missed, ores, pyra, others] = GUIDE.map(|name| kept.is_on(name, false));
        Guide { back, goal, how, missed, ores, pyra, others }
    }
}

/// Frames between two looks that mean the same play going on.
const NEAR: u64 = 60;

#[derive(Default)]
pub struct Reader {
    /// None before the first look, and for a cartridge whose tables are not known.
    cart: Option<Cart>,
    opened: bool,
    met: Met,
    gains: GainWatch,
    last: Option<u64>,
    pub choices: MapChoices,
    pub guide: Guide,
}

impl Reader {
    /// A rewind or a loaded moment: what was seen before is not play that led here.
    pub fn jumped(&mut self) {
        self.gains.clear();
        self.met.forget();
        self.last = None;
    }
}

impl View for Reader {
    type Seen = SitdViews;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> SitdViews {
        if !std::mem::replace(&mut self.opened, true) {
            self.cart = Cart::new(rom);
        }
        if self.last.is_some_and(|last| !(last..=last + NEAR).contains(&frame)) {
            self.jumped();
        }
        self.last = Some(frame);
        let (choices, guide) = (&self.choices, self.guide);
        let automap = read_automap(ram, choices, self.met.look(ram));
        let mut party = read_party(ram);
        if !guide.goal {
            party.goal = "";
        }
        let cart = self.cart.as_ref();
        // Looked at whatever else shows, so that the bag and the levels before a gain are always known.
        let gain = cart.and_then(|cart| self.gains.look(frame, ram, cart));
        let fight = cart.and_then(|cart| fight_view(ram, cart));
        let walking = automap.on && fight.is_none();
        let lettered = choices.names || choices.walls || choices.chests == "what";
        SitdViews {
            on: automap.on || party.on,
            unexplored: automap.unexplored,
            compare: cart.and_then(|cart| compare_view(ram, cart)).or(gain),
            guide,
            around: cart.filter(|_| fight.is_none()).and_then(|cart| around_view(ram, cart)),
            casters: cart.filter(|_| party.on).and_then(|cart| spells_view(ram, cart)),
            story: party.on.then(|| story(ram, guide, || cart.map(|cart| left_behind(ram, cart)))),
            orders: cart.filter(|_| party.on).and_then(|cart| orders_view(ram, cart, party.gold, guide.ores)),
            marks: cart.filter(|_| lettered && walking).map(|cart| marks_of(ram, cart, choices)),
            way: cart.filter(|_| choices.way && walking).map(|cart| goal_way(ram, cart, goal_places(ram), choices.walls)),
            back: (guide.back && fight.is_none()).then(|| back_way(ram)).flatten(),
            map_view: choices.view,
            automap,
            party,
            fight,
        }
    }
}
