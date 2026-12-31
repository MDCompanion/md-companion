// SPDX-License-Identifier: GPL-3.0-only
//! What the page does by itself.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-inventory",
            label: "Inventory",
            what: "Your energy, the item ready to use and the eight places for what you carry, with pictures, while the game shows its inventory.",
            when: "Inventory on screen",
            needs: Needs::Panel("inventory"),
        },
        Added {
            key: "potion",
            label: "Healing potion check",
            what: "With the healing potion ready and six energy marks, the panel says how much energy is missing, or that it is full.",
            when: "Potion ready",
            needs: Needs::Pages,
        },
    ],
};
