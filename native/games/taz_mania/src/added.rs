// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. Their memory places are proved for the checked file only.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "The level, health out of 12, lives, the timer that keeps Taz safe after a hit, and how far through the level the view is.",
            when: "In a level",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "A map of the ground round you that has been on screen, shaded by how much is drawn there, with the game's view framed.",
            when: "In a level",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "low-health",
            label: "Low health warning",
            what: "The health bar on the Status panel turns red when 4 of 12 health or less is left.",
            when: "In a level",
            needs: Needs::Verified,
        },
    ],
};
