// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "The level or cave room you are in, drawn from the game's own ground art, with a ring on you and the level and part named.",
            when: "In a level",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "way-out",
            label: "Show the way out",
            what: "Mark on the map where the level ends and where Tinker Bell can fill the FLY bar, with a key to the signs.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "reach",
            label: "Flight reach",
            what: "While you fly or can take off, a blue box on the map shows how far your time carries with the run held. Walls are not counted.",
            when: "With flying time",
            needs: Needs::Pages,
        },
        Added {
            key: "flying-time",
            label: "Flying time",
            what: "A large bar and a count of seconds show how much longer you can fly.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "lying-about",
            label: "What lies about",
            what: "With the signs shown, the map marks power, lives, the long sword and points you have not taken yet.",
            when: "Signs shown",
            needs: Needs::Pages,
        },
        Added {
            key: "bell-way",
            label: "Way to Tinker Bell",
            what: "With FLY empty and the signs shown, a Tinker Bell in sight is ringed on the map, and words say which way she is.",
            when: "FLY empty",
            needs: Needs::Pages,
        },
        Added {
            key: "doors",
            label: "Where doors lead",
            what: "With the signs shown, each door in a cave level carries the letter of the part it leads to.",
            when: "Cave levels",
            needs: Needs::Pages,
        },
        Added {
            key: "dark",
            label: "Lit map in the dark",
            what: "A map already drawn stays lit when a cave goes dark, and your place on it still moves.",
            when: "Dark caves",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "Four seconds after you stop looking around, the map follows you again and keeps your zoom.",
            when: "Map zoomed in",
            needs: Needs::Pages,
        },
        Added {
            key: "forward",
            label: "Map comes forward",
            what: "The Map panel can come forward when you are in a level.",
            when: "In a level",
            needs: Needs::Pages,
        },
    ],
};
