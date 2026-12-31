// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. Every page reads fixed places in memory without a test of its own, so all of it is
//! for checked copies.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "Player 1's lives, health and score, and the points missing to the next life.",
            when: "One-player games",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-foes",
            label: "Foes",
            what: "Lists foes by name and strength left. 'Had' shows the highest strength seen. Guardians get larger rows.",
            when: "In a stage",
            needs: Needs::VerifiedPanel("foes"),
        },
        Added {
            key: "panel-moves",
            label: "Moves",
            what: "Every move of your fighter, how to make it and the harm it does. With two players, both fighters' harm stands side by side.",
            when: "In a stage",
            needs: Needs::VerifiedPanel("moves"),
        },
        Added {
            key: "panel-fighters",
            label: "Fighters",
            what: "All four side by side, the chosen ones marked: speed, jump, reach and the harm of their moves, the best of each in green.",
            when: "Any time",
            needs: Needs::VerifiedPanel("fighters"),
        },
        Added {
            key: "help",
            label: "How to beat it",
            what: "After a tap, Foes says which moves beat a guardian and how often, and names an extra life lying hidden. Your answer is kept.",
            when: "Guardians, extra lives",
            needs: Needs::Verified,
        },
        Added {
            key: "danger",
            label: "Harm and reach",
            what: "Beside many foes stands the most one blow of theirs takes and how far it reaches. Throws and weapons come on top.",
            when: "Fights",
            needs: Needs::Verified,
        },
        Added {
            key: "finds",
            label: "Weapons and finds",
            what: "Foes and Moves show your weapon's harm and how often it may still fall. Foes also says where weapons, food and points lie.",
            when: "In a stage",
            needs: Needs::Verified,
        },
        Added {
            key: "cost",
            label: "Cost of a special",
            what: "Status, Moves and Fighters say what a special move normally takes from your health.",
            when: "Special moves",
            needs: Needs::Verified,
        },
        Added {
            key: "forward",
            label: "Panels come forward",
            what: "The Fighters panel can come forward while you choose a fighter, and the Foes panel when enemies are on the screen.",
            when: "Choosing, fights",
            needs: Needs::Verified,
        },
    ],
};
