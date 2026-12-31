// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. The pages have no test of their own for a copy, so every entry asks for a verified one.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "The act's name, rings, time and lives in large figures, over a small map of the ground and rings round you.",
            when: "Acts",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The act in the game's own art, with you, the rings left, monitors by what is in them, star posts and the end of the act.",
            when: "Acts",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "panel-moves",
            label: "Heroes",
            what: "What a second jump in the air does for Sonic, Tails and Knuckles, and what each shield guards from and does.",
            when: "Any time",
            needs: Needs::VerifiedPanel("moves"),
        },
        Added {
            key: "panel-emeralds",
            label: "Emeralds",
            what: "Which of the seven emeralds you have, which are super, and how many are still to go for the next form.",
            when: "Any time",
            needs: Needs::VerifiedPanel("emeralds"),
        },
        Added {
            key: "secrets",
            label: "Show secrets",
            what: "The Map can also mark big rings and walls that break, and say who breaks them. The Emeralds panel then counts the big rings left.",
            when: "Map, Emeralds",
            needs: Needs::Verified,
        },
        Added {
            key: "timing",
            label: "When to hit",
            what: "The Map can also say whether a blow counts against the guardian right now.",
            when: "Guardian fights",
            needs: Needs::Verified,
        },
        Added {
            key: "whole-map",
            label: "Whole map",
            what: "The Map can show the whole act or only the land near you. This choice is not kept for next time.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "forward",
            label: "Pages come forward",
            what: "The Heroes panel can come forward while you choose a hero, and the Map panel as an act or a blue sphere stage starts.",
            when: "Hero choice, stage start",
            needs: Needs::Verified,
        },
        Added {
            key: "blue-field",
            label: "Blue sphere field",
            what: "The Map panel becomes the whole field, with the way you run, the blue spheres and rings left, and when you have every ring.",
            when: "Blue sphere stages",
            needs: Needs::Verified,
        },
        Added {
            key: "next-form",
            label: "Rings for the next form",
            what: "The Emeralds panel counts the rings you still need, says when you have them, and warns Sonic that a shield can be in the way.",
            when: "Enough emeralds",
            needs: Needs::Verified,
        },
        Added {
            key: "guardian-hits",
            label: "Guardian hits",
            what: "The Map and Status panels show how many more hits the guardian you are fighting needs.",
            when: "Guardian fights",
            needs: Needs::Verified,
        },
        Added {
            key: "used",
            label: "Used marks",
            what: "The Map strikes through a star post you have lit and, with secrets shown, a big ring you have used.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "yours",
            label: "Your hero and shield",
            what: "The Heroes panel lights up the hero you play and the shield you carry.",
            when: "Acts",
            needs: Needs::Verified,
        },
    ],
};
