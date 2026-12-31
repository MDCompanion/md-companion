// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "sides",
            label: "More of the level",
            what: "With View on Fill, one-player levels show more on both sides. They are only to look at: the hand and taps stay between the light lines. Original turns it off.",
            when: "Japan/US revision 01",
            needs: Needs::Picture,
        },
        Added {
            key: "panel-level",
            label: "Level",
            what: "See the whole level as the ground changes, with entrances, exits and a white frame around the original view. The panel lets you look around, pause or resume.",
            when: "One-player levels",
            needs: Needs::Panel("level"),
        },
        Added {
            key: "danger-marks",
            label: "Danger marks",
            what: "Red marks some dangers on the map. Orange marks busy traps that can catch again. Unmarked places can still be deadly.",
            when: "One-player levels",
            needs: Needs::Pages,
        },
        Added {
            key: "lemming-colours",
            label: "Lemmings on the map",
            what: "On the map, blockers wear orange and other lemmings wear blue. Any lemming with a lit fuse wears red.",
            when: "One-player levels",
            needs: Needs::Pages,
        },
        Added {
            key: "rescue-target",
            label: "Rescue target",
            what: "The Level panel counts the lemmings still out and shows the percentages saved and needed. Saved turns green when you reach the target.",
            when: "One-player levels",
            needs: Needs::Pages,
        },
        Added {
            key: "time-left",
            label: "Time left",
            what: "The clock on the Level panel turns orange when less than 30 seconds remain.",
            when: "One-player levels",
            needs: Needs::Pages,
        },
        Added {
            key: "jobs-left",
            label: "Jobs left",
            what: "Each of the eight job buttons on the Level panel shows how many uses are left. The selected job stays yellow even at zero.",
            when: "One-player levels",
            needs: Needs::Pages,
        },
    ],
};
