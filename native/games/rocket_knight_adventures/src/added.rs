// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "Your hearts and rocket charge in the style of the game's status bar, with spare lives, continues, score and the score for the next life.",
            when: "In a stage",
            needs: Needs::Panel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The land of the stage part you are in, in the game's own art, with a ring on you and a frame round what the game screen shows.",
            when: "Stages with land",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "panel-moves",
            label: "Moves",
            what: "Each move with the buttons you use, what it does and how much it takes from a guardian.",
            when: "Any time",
            needs: Needs::Panel("moves"),
        },
        Added {
            key: "panel-difficulty",
            label: "Difficulty",
            what: "The four difficulty steps side by side, with lives, continues, harm, guardian strength and ending. In a stage yours is marked.",
            when: "Any time",
            needs: Needs::Panel("difficulty"),
        },
        Added {
            key: "finds",
            label: "Finds and ways",
            what: "The map can mark extra lives, fruit, crystals and ways on, with a count of each. Finds you have taken go.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "whole-map",
            label: "Whole map",
            what: "Switch between the land near you and the whole part, laid in rows if that shows it larger, for this session.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "how",
            label: "How to beat it",
            what: "For seven guardians the Status panel can name the weak spot.",
            when: "Guardian fights",
            needs: Needs::Pages,
        },
        Added {
            key: "strength",
            label: "Guardian strength",
            what: "The Status panel shows what strength is left, as figures and a bar, for up to three guardians or strong enemies.",
            when: "Fights",
            needs: Needs::Pages,
        },
        Added {
            key: "blows",
            label: "Blows still needed",
            what: "Under the strength bar stands how many rocket bursts or sword blows are still needed.",
            when: "One or two foes",
            needs: Needs::Pages,
        },
        Added {
            key: "open",
            label: "Can it be hurt",
            what: "With one guardian shown, the Status panel says whether it can be hurt now and what your last blow took.",
            when: "Fights",
            needs: Needs::Pages,
        },
        Added {
            key: "duel",
            label: "Axel Gear duel",
            what: "Axel Gear has no strength bar, so the Status panel counts the hits he still needs in the duel.",
            when: "Axel Gear duel",
            needs: Needs::Pages,
        },
        Added {
            key: "warnings",
            label: "Hits you can take",
            what: "The Status panel counts the usual hits you can still take, warns in red when the next ends it and says when the rocket is ready.",
            when: "In a stage",
            needs: Needs::Pages,
        },
        Added {
            key: "crystals",
            label: "Crystals to next life",
            what: "The Status panel says how many crystals' worth of points would bring the next life.",
            when: "In a stage",
            needs: Needs::Pages,
        },
        Added {
            key: "forward",
            label: "Panels come forward",
            what: "Status can come forward in a guardian fight or a flight, and the Map on a stage with land.",
            when: "Fights, new scenes",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "Four seconds after you stop looking around, the map follows you again and keeps your zoom.",
            when: "Map",
            needs: Needs::Pages,
        },
    ],
};
