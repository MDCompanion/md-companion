// SPDX-License-Identifier: GPL-3.0-only
//! What the Map panel does by itself, and the choice that stands only on it.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-reef",
            label: "Map",
            what: "See a map of the level you are in. The opening reef is mapped from what you have seen of it.",
            when: "In a level",
            needs: Needs::Panel("reef"),
        },
        Added {
            key: "game-look",
            label: "The game's lettering",
            what: "With Theme on Game, the second screen writes in the game's own letters, in white on the dark blue of its sea, once the disc has loaded them.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "overview",
            label: "Whole chart",
            what: "Switch the opening reef's chart between a view that follows the game and all of it at once.",
            when: "Opening reef",
            needs: Needs::Pages,
        },
        Added {
            key: "marks",
            label: "Your own marks",
            what: "Use + Return, + Explore or + Avoid at the original picture's centre, even after panning or zooming. Clear removes one ring. A scene change can erase all three.",
            when: "Opening reef",
            needs: Needs::Pages,
        },
        Added {
            key: "mark-bearings",
            label: "Way to your marks",
            what: "The white dot marks the original picture's centre. Read directions from the dot and distances in original screens.",
            when: "With reef marks",
            needs: Needs::Pages,
        },
        Added {
            key: "screen",
            label: "Your screen",
            what: "The white frame marks the original view before zoom. On the opening reef it also includes visible side strips.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "whole-level",
            label: "Whole level map",
            what: "Outside the opening reef the map covers the whole level, with an arrow for the way Ecco faces.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "head",
            label: "Level, air and health",
            what: "Outside the opening reef, the level's name and Ecco's air and health stand above the map.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "low",
            label: "Low air and health",
            what: "The air and health figures turn red when either one is below a quarter.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map follows again",
            what: "A few seconds after you stop panning, the map follows Ecco again and keeps your zoom. On the opening reef it follows the game view unless Overview is on.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "wider",
            label: "Wider opening reef",
            what: "A wider picture can show more of the reef's scenery beyond the screen's edges, in this reef only. The air and health meters move to its edge.",
            when: "Wider picture",
            needs: Needs::Picture,
        },
    ],
};
