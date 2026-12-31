// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. The map is held against the level on the screen; what the level asks for and where
//! those things were are read from fixed places, so they are for a checked copy.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "See the level around your dolphin in its own colours, with an arrow for the way it faces and a box for your screen.",
            when: "In a level",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "view",
            label: "Close or whole level",
            what: "Switch the map between a close view that follows your dolphin and the whole level at once.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "find",
            label: "What to find",
            what: "The level's pictures of what to find stand above the map. A found one gets a tick, and a line says how many are left.",
            when: "In a level",
            needs: Needs::Verified,
        },
        Added {
            key: "places",
            label: "Where it was",
            what: "Once something you must find has been close by, the map can ring the place it last was, with its picture, until found.",
            when: "After it was near",
            needs: Needs::Verified,
        },
        Added {
            key: "map-return",
            label: "Map follows again",
            what: "A few seconds after you stop looking around, the map goes back to your dolphin and keeps your zoom.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "game-look",
            label: "The game's lettering",
            what: "With Theme set to Game, the second screen uses the game's own capitals and blue, read from the words before a level.",
            when: "After those words",
            needs: Needs::Pages,
        },
    ],
};
