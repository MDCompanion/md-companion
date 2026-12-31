// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. The pages read fixed memory places without a test of the copy, so every entry asks for
//! a verified one.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "Donald's place, power, lives, temper, plunger, gum, score and popcorn, with the number of shots the popcorn makes.",
            when: "In play",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "A map of the area's ground with a gold dot on Donald, and above it his power, plunger, popcorn shots and gum.",
            when: "In play",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "landing",
            label: "Where you will land",
            what: "At the plane's map both panels name the chosen place, and can tell whether you will start at the beginning or the return point.",
            when: "Choosing a flight",
            needs: Needs::Verified,
        },
        Added {
            key: "low-power",
            label: "Low power warning",
            what: "At one point of power or less, both panels colour the power figure as a warning, and the map adds the word Low.",
            when: "Low power",
            needs: Needs::Verified,
        },
        Added {
            key: "map-return",
            label: "Map follows Donald",
            what: "Drag or zoom the map while Donald stands still, and when he walks on it returns to him at its first size.",
            when: "Map",
            needs: Needs::Verified,
        },
    ],
};
