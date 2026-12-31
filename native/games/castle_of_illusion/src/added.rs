// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. They read fixed places of work RAM without a test of the copy, so every entry asks
//! for a verified one.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "The stage you are in, or the final battle, with your lives and Power Stars in plain figures.",
            when: "In a stage",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The ground of the whole room in the game's own art, with a dot on Mickey and a frame round what the original picture shows.",
            when: "Scrolling stages",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "gems",
            label: "Gems on route",
            what: "Outside Practice, Status also shows how many of the seven gems the way you have come should have given you.",
            when: "In a stage",
            needs: Needs::Verified,
        },
        Added {
            key: "rows",
            label: "Long maps in rows",
            what: "Where that shows a long, low room much larger, the map is cut into rows, Mickey's the brightest, until you zoom in.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "map-return",
            label: "Map comes back",
            what: "Four seconds after you stop looking around, the map goes back to Mickey and keeps the size you chose.",
            when: "Map",
            needs: Needs::Verified,
        },
    ],
};
