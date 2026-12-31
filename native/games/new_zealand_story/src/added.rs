// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "The whole maze of the round at once, in the game's own art, with where you are in it, to plan your way.",
            when: "In a round",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "secrets",
            label: "Show secrets",
            what: "Marks the EXTEND letters still in the round, ticking any you hold, and a hidden way with the shots it needs and where it leads.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "chaser",
            label: "Chaser countdown",
            what: "The map page counts down until the chaser comes, in red for the last half minute, and says when it is here.",
            when: "In a round",
            needs: Needs::Pages,
        },
        Added {
            key: "air",
            label: "Air left",
            what: "Once some air is used up, the map page counts the seconds you have left, in red for the last five.",
            when: "Under water",
            needs: Needs::Pages,
        },
        Added {
            key: "goal",
            label: "Where to go",
            what: "The map marks the caged kiwi you have come to free; in round 4-1 it marks the door that is the way out.",
            when: "In a round",
            needs: Needs::Pages,
        },
        Added {
            key: "enemies",
            label: "Enemies near you",
            what: "The enemies in the console's picture stand on the map as small gold squares.",
            when: "In a round",
            needs: Needs::Pages,
        },
        Added {
            key: "letters",
            label: "Letters you hold",
            what: "See which of the six EXTEND letters you have; all six give a life.",
            when: "In a round",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "On a map pinched closer, the view returns to you three seconds after your last touch and keeps your zoom.",
            when: "Zoomed map",
            needs: Needs::Pages,
        },
    ],
};
