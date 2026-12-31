// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. Every page reads fixed places in memory, or gives fixed figures, so all of it is for
//! checked copies. The rows in `US_ONLY` are absent on a copy other than the American one.

use shared::added::{Added, Needs, Reviewed};

/// What rests on figures read from the American release.
pub const US_ONLY: &[&str] = &["panel-foes", "panel-moves", "panel-fighters", "cost", "big-foes", "side"];

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "Player 1's lives, health and score.",
            when: "One-player stages",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-foes",
            label: "Foes",
            what: "Foes in view by name, with the strength left and full.",
            when: "One-player stages",
            needs: Needs::VerifiedPanel("foes"),
        },
        Added {
            key: "panel-moves",
            label: "Moves",
            what: "Your fighter's moves, how to make each as the game's options come, and the harm each hit does.",
            when: "One-player stages",
            needs: Needs::VerifiedPanel("moves"),
        },
        Added {
            key: "panel-fighters",
            label: "Fighters",
            what: "Axel, Blaze, Skate and Zan side by side: walking speed and the harm of their moves. In a one-player stage yours is picked out.",
            when: "Any time",
            needs: Needs::VerifiedPanel("fighters"),
        },
        Added {
            key: "meter",
            label: "Special meter",
            what: "Status says how full your special meter is, as a percentage, or that it is ready.",
            when: "One-player stages",
            needs: Needs::Verified,
        },
        Added {
            key: "cost",
            label: "Cost of a special",
            what: "Moves says what a special move takes from your health when the meter is empty.",
            when: "One-player stages",
            needs: Needs::Verified,
        },
        Added {
            key: "big-foes",
            label: "Big foes stand out",
            what: "A foe with a longer full bar than yours, as guardians have, stands large on Foes.",
            when: "One-player stages",
            needs: Needs::Verified,
        },
        Added {
            key: "side",
            label: "Which side",
            what: "Foes says whether each foe is on your left or your right.",
            when: "One-player stages",
            needs: Needs::Verified,
        },
    ],
};
