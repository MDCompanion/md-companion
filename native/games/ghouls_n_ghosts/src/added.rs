// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "The game's own journey map, a little closer in, with its marker at the stage and half you have reached.",
            when: "During play",
            needs: Needs::Panel("journey"),
        },
        Added {
            key: "panel-arms",
            label: "Weapons",
            what: "Your armour, the time left and the weapons, yours marked: what a hit takes, how many fly at once and how each flies.",
            when: "During play",
            needs: Needs::Panel("arms"),
        },
        Added {
            key: "chests",
            label: "Next chest and pot",
            what: "A tap tells what the next chest holds (for a weapon, the two likeliest), warns of the magician and names the next pot.",
            when: "During play",
            needs: Needs::Pages,
        },
        // It names nothing: the page tells it only once asked.
        Added {
            key: "last",
            label: "Last fight",
            what: "A tap tells what the last fight asks of you and how to get it, for those who want to be ready.",
            when: "During play",
            needs: Needs::Pages,
        },
    ],
};
