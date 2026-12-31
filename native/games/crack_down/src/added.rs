// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. They read fixed places in memory and do not test which copy runs.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "The whole act at once in the game's own art, with you and the part the game shows marked. It can be zoomed and moved.",
            when: "One-player play",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "panel-status",
            label: "Status",
            what: "Lives, credits, specials, rounds and shells in large figures.",
            when: "One-player play",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "marks",
            label: "Marks to reach",
            what: "Every mark still to be reached is a red cross on the map, and is taken off once you reach it.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "goal",
            label: "What to do next",
            what: "Tap Show next step on Map or Status to be told what to do next. It is off until you ask; the act, its clock and the marks left always show.",
            when: "Map and Status",
            needs: Needs::Verified,
        },
        Added {
            key: "exits",
            label: "Way out",
            what: "Once the last mark is reached, the map frames the act's ways out in green.",
            when: "After the last mark",
            needs: Needs::Verified,
        },
        Added {
            key: "supplies",
            label: "Supplies",
            what: "Supplies still lying in the act are gold squares on the map, and Status counts them.",
            when: "Map and Status",
            needs: Needs::Verified,
        },
    ],
};
