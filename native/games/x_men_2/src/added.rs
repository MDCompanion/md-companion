// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. They read fixed places in memory without testing the copy, so every entry asks for a
//! verified one.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "The stage, your X-Man, health as bars and in figures, lives, and the mutant power of those who have a power bar.",
            when: "In a stage",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The whole stage part in the game's own art, with a ring round you, a frame round the game screen, and health and power above.",
            when: "In a stage",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "panel-heroes",
            label: "Heroes",
            what: "All the X-Men side by side: the harm of a hit and of the mutant power, walking speed, jump height and who climbs.",
            when: "Choosing, in a stage",
            needs: Needs::VerifiedPanel("heroes"),
        },
        Added {
            key: "panel-moves",
            label: "Moves",
            what: "Every move of the X-Man you point at or play, how to do it and the harm of each hit.",
            when: "Choosing, in a stage",
            needs: Needs::VerifiedPanel("moves"),
        },
        Added {
            key: "ways",
            label: "Show ways",
            what: "Mark on the map the way on or where the part ends, and the things that open or take you there, with a key to the signs.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "whole-map",
            label: "Whole map",
            what: "Switch between near you and the whole part, folded into rows or columns where that fits better, for this session.",
            when: "Map, large parts",
            needs: Needs::Verified,
        },
        Added {
            key: "goal",
            label: "What to do",
            what: "With the ways shown, a line under the map says what has to be done to get on, in most parts of the stages.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "letters",
            label: "What belongs together",
            what: "With the ways shown, a panel and its door, a switch and its lifts, or a teleporter and its far end share a letter.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "health-left",
            label: "Health left",
            what: "With the ways shown, the map near you marks the health not yet taken, with the number of bars each gives.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "guardians",
            label: "Guardian strength",
            what: "Status and the Map show a nearby guardian's name and the strength it has left, in figures and as a bar.",
            when: "Guardian fights",
            needs: Needs::Verified,
        },
        Added {
            key: "forward",
            label: "Panels come forward",
            what: "Heroes can come forward when you are to choose an X-Man, and the Map when the stage part after that choice begins.",
            when: "Choice, new part",
            needs: Needs::Verified,
        },
        Added {
            key: "harm-now",
            label: "Harm at your health",
            what: "Moves gives the harm at your health where it is known, so you see when eight bars make a mutant power stronger.",
            when: "Moves",
            needs: Needs::Verified,
        },
        Added {
            key: "start-health",
            label: "Starting health",
            what: "Between stages, Heroes and Moves show the health you will start the next one with.",
            when: "Between stages",
            needs: Needs::Verified,
        },
        Added {
            key: "power-told",
            label: "What each power does",
            what: "Under the table, the power of the X-Man you point at or play is named, and explained where there is room.",
            when: "Heroes",
            needs: Needs::Verified,
        },
        Added {
            key: "own-buttons",
            label: "Your own buttons",
            what: "The moves are told with the keys or buttons you really play with.",
            when: "Moves",
            needs: Needs::Verified,
        },
        Added {
            key: "low",
            label: "Last bar, last life",
            what: "Status turns your health red at one bar or less, and your lives red at one or none.",
            when: "In a stage",
            needs: Needs::Verified,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "Drag or pinch the map to look around; after four seconds it follows you again and keeps your zoom.",
            when: "Map",
            needs: Needs::Verified,
        },
    ],
};
