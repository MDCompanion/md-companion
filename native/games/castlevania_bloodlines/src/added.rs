// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "Your hunter, stage, health, the enemy's strength, special item, jewels, lives and score, with meters for health and enemy.",
            when: "Playing a stage",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The part of the stage you are in, in the game's own art, with a ring on you, a frame for the screen and your health, jewels and lives.",
            when: "Playing a stage",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "panel-weapons",
            label: "Weapons",
            what: "Your weapon's strength and what the next brings, and each special item's harm, jewel cost and the throws you have left.",
            when: "Playing a stage",
            needs: Needs::VerifiedPanel("weapons"),
        },
        Added {
            key: "panel-hunters",
            label: "Hunters",
            what: "John and Eric side by side: the weapon's harm and reach at each strength, walk, jump and what only each of them can do.",
            when: "Any time",
            needs: Needs::VerifiedPanel("hunters"),
        },
        Added {
            key: "secrets",
            label: "Show secrets",
            what: "Mark the ways out on the map, and the candles and breaking walls that hold lives, meat, special items or other finds.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "how",
            label: "How to beat it",
            what: "Show on Status how to beat the guardian you are fighting, where there is room for it.",
            when: "Guardian fights",
            needs: Needs::Verified,
        },
        Added {
            key: "whole-map",
            label: "Whole map",
            what: "Switch the map from what is near you to the whole part of the stage, where it is too large to show as it is.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "fight",
            label: "Guardian strength",
            what: "Status shows a guardian's strength left and the blows or throws that still fell it, or for one the hits left until a hit counts.",
            when: "Guardian fights",
            needs: Needs::Verified,
        },
        Added {
            key: "pickup",
            label: "Special item ahead",
            what: "When a special lies on the way, Weapons says what you would carry after it and, where there is room, what you lose and how a throw's harm changes.",
            when: "Special lying",
            needs: Needs::Verified,
        },
        Added {
            key: "crest",
            label: "Next crest",
            what: "With secrets shown, your weapon below full strength and no special lying, a note says which candle holds the next crest, where there is room.",
            when: "Weapons",
            needs: Needs::Verified,
        },
        Added {
            key: "flame",
            label: "The Flame",
            what: "With secrets hidden and no special lying, a note on Weapons says how the Flame is got, or when it goes out, where there is room.",
            when: "Weapons",
            needs: Needs::Verified,
        },
        Added {
            key: "forward",
            label: "Panels come forward",
            what: "Hunters can come forward at the choice of a hunter, Status in a guardian fight, and the map again after either.",
            when: "Choice, fights",
            needs: Needs::Verified,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "Four seconds after you last move or zoom the map, it goes back to following you and keeps your zoom.",
            when: "Map",
            needs: Needs::Pages,
        },
    ],
};
