// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. Every page reads fixed places in memory, or gives fixed figures, without a test of
//! its own, so all of it is for checked copies.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "Player 1's lives, health, score and police calls.",
            when: "One-player stages",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-foes",
            label: "Foes",
            what: "Foes in view, on your left or right, with strength left and, once hurt, the most seen. A guardian stands large.",
            when: "One-player stages",
            needs: Needs::VerifiedPanel("foes"),
        },
        Added {
            key: "panel-moves",
            label: "Moves",
            what: "Your fighter's moves, the buttons for each under your control setting, and the harm each does to a foe.",
            when: "One-player stages",
            needs: Needs::VerifiedPanel("moves"),
        },
        Added {
            key: "panel-fighters",
            label: "Fighters",
            what: "Axel, Adam and Blaze side by side: walking speed, jump and the harm of their moves. In a stage yours is picked out.",
            when: "Any time",
            needs: Needs::VerifiedPanel("fighters"),
        },
    ],
};
