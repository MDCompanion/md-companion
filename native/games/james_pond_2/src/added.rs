// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "The whole level you are in, drawn in the game's own art, with a red ring where you are.",
            when: "In a level",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "exits",
            label: "Exits and penguins",
            what: "Tap to mark penguins and ways out: next level, outside, side room or back, saying which wait until every penguin is free.",
            when: "In a level",
            needs: Needs::Pages,
        },
        Added {
            key: "hidden-door",
            label: "Hidden door",
            what: "A tap marks the one door of the factory that nothing points to, until you have been through it.",
            when: "Outside the factory",
            needs: Needs::Pages,
        },
        Added {
            key: "energy",
            label: "Energy pickups",
            what: "Tap to put a plus on the map at each energy pickup you have not collected yet.",
            when: "In a level",
            needs: Needs::Pages,
        },
        Added {
            key: "doors",
            label: "Factory doors",
            what: "Each door is numbered in the order they open, named for what is behind it and marked done, open or shut. G is a guardian.",
            when: "Outside the factory",
            needs: Needs::Pages,
        },
        Added {
            key: "penguins-left",
            label: "Penguins left",
            what: "Under the map stands how many penguins are still to be freed, or that the exit is open.",
            when: "In a level",
            needs: Needs::Pages,
        },
        Added {
            key: "rows",
            label: "Long levels in rows",
            what: "Where it makes a long level much larger, the map cuts it into rows that read like lines of text, so you still see all of it.",
            when: "Long levels",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "Pinch to look closer and drag round; four seconds after your last touch the map follows you again and keeps its size.",
            when: "Map",
            needs: Needs::Pages,
        },
    ],
};
