// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. They read fixed places in work RAM without a test of the copy, so every entry asks
//! for a verified one.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "Your lives, your score and how many friends are with you, listed while you play a level.",
            when: "Levels",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The ground, slopes and branches in the console's own picture, drawn as blocks, with your own place marked in gold.",
            when: "Levels",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "next-life",
            label: "Next extra life",
            what: "The Status panel shows the score that earns your next extra life and how many points you still need.",
            when: "Levels",
            needs: Needs::Verified,
        },
    ],
};
