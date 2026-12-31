// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. The map is held against the level on the screen; air, health and messages are read from
//! fixed places, so what rests on them alone is for a checked copy.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "See the level around Ecco in its own colours, with an arrow for the way he faces, a box for your screen, and air and health.",
            when: "In a level",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "panel-status",
            label: "Status",
            what: "See the level's name, and Ecco's air and health as large bars with per cent figures.",
            when: "In a level",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "view",
            label: "Close or whole level",
            what: "The map starts zoomed out around Ecco. Choose Ecco for a closer look where possible or Level for the whole map.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "tip",
            label: "Tip",
            what: "Show a short tip under the map, which changes with Ecco's air and health.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "low",
            label: "Low air and health",
            what: "A meter turns red below a quarter, and the map also says Low air or No air.",
            when: "Map, Status",
            needs: Needs::Verified,
        },
        Added {
            key: "map-return",
            label: "Map follows again",
            what: "A few seconds after you stop looking around, the map goes back to Ecco and keeps your zoom.",
            when: "Map",
            needs: Needs::Pages,
        },
    ],
};
