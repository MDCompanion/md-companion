// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "Buster's hearts, the most you can have and your lives in large letters, with the kind of place named in some rounds.",
            when: "In a round",
            needs: Needs::Panel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The round you are in, in its own art, ground you have not reached too, with a gold dot on Buster and his hearts and lives above.",
            when: "In a round",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "whole",
            label: "Full round",
            what: "Switch the map between the ground close around Buster and the whole round, to see where a long way or a climb leads.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "follows",
            label: "Map follows you",
            what: "Close up, the map stays with Buster; drag or zoom it to look ahead, and it returns to him once he walks on.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "low-hearts",
            label: "Low hearts",
            what: "Your heart count turns orange on both panels when you have one heart or none left.",
            when: "One heart left",
            needs: Needs::Pages,
        },
    ],
};
