// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "See the stage number, your lives and how many of your eight health cards are left.",
            when: "One-player stages",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The room's front layer in the game's own art, with a dot where you are and a frame round what the original picture shows.",
            when: "Solo, scrolling rooms",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "rows",
            label: "Long rooms in rows",
            what: "A long, low room can open cut into rows to show it larger, with the rows you are not in dimmed, until you zoom in.",
            when: "Long rooms",
            needs: Needs::Verified,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "Four seconds after you stop looking around, the map follows you again and keeps its size.",
            when: "Map",
            needs: Needs::Verified,
        },
    ],
};
