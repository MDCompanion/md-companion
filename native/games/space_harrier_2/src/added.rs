// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-flight",
            label: "Flight",
            what: "See at a glance how to fire and steer, without having to open the game's settings.",
            when: "Settings and play",
            needs: Needs::Panel("flight"),
        },
        Added {
            key: "rapid",
            label: "Hold or tap to fire",
            what: "The Flight panel says whether to hold for repeat fire or tap for each shot, following the game's Rapid fire setting.",
            when: "Settings and play",
            needs: Needs::Pages,
        },
        Added {
            key: "direction",
            label: "Up and down",
            what: "The Flight panel says which direction climbs and which descends, following the game's Direction setting.",
            when: "Settings and play",
            needs: Needs::Pages,
        },
        Added {
            key: "buttons",
            label: "Your fire buttons",
            what: "The Flight panel names the buttons that fire as you have them set up.",
            when: "Settings and play",
            needs: Needs::Pages,
        },
    ],
};
