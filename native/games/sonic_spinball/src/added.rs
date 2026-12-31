// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "The whole table in the game's own art, with Sonic, the rings still there, the Chaos Emeralds to find and how many you have.",
            when: "Tables",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "cork-hint",
            label: "Cork hint",
            what: "While the centre Chaos Emerald of Toxic Caves is not yet taken, the map can offer a hint. It stays hidden until you ask.",
            when: "Toxic Caves",
            needs: Needs::Pages,
        },
        Added {
            key: "turns",
            label: "Each player's turn",
            what: "When several players take turns, the Chaos Emeralds and their count are those of the player whose turn it is.",
            when: "Several players",
            needs: Needs::Pages,
        },
        Added {
            key: "closer",
            label: "Look closer",
            what: "Enlarge the map and move about in it. A few seconds after you let go, it goes back to Sonic at the size you chose.",
            when: "Map",
            needs: Needs::Pages,
        },
    ],
};
