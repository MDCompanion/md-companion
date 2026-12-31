// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "The act's name with your rings, time, lives and score in rows, to read at a glance beside the game.",
            when: "Acts, special stages",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The act in the game's own art round Sonic, with rings, monitors, lamp posts, the giant ring and the end marked. Extra lives and shields are left off.",
            when: "Acts",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "air",
            label: "Air left",
            what: "Under water, both panels count the seconds of air you have left, and warn you when 10 or fewer remain.",
            when: "Underwater",
            needs: Needs::Verified,
        },
        Added {
            key: "hits",
            label: "Hits left",
            what: "Status, and the map above water, count the hits Robotnik still needs. Except in the last fight, Status turns that green while a hit would count.",
            when: "Against Robotnik",
            needs: Needs::Verified,
        },
        Added {
            key: "special-ring",
            label: "Special stage rings",
            what: "Status says how many more rings you need for the giant ring, and the map's mark for it changes colour once you have enough.",
            when: "Acts with a giant ring",
            needs: Needs::Pages,
        },
        Added {
            key: "rings-left",
            label: "Rings left",
            what: "Status counts the rings still lying in the act and those in monitors. The map can show the number still lying at its top.",
            when: "Acts",
            needs: Needs::Pages,
        },
        Added {
            key: "extra-life",
            label: "Next extra life",
            what: "Status says how many more rings win the next extra life, at 100 or at 200 rings.",
            when: "Acts",
            needs: Needs::Pages,
        },
        Added {
            key: "special-count",
            label: "Special stage count",
            what: "In a special stage the panels show your rings, how many more win a continue, and the emeralds you have won.",
            when: "Special stages",
            needs: Needs::Verified,
        },
        Added {
            key: "lamp-posts",
            label: "Lamp posts",
            what: "The map numbers the lamp posts and greys those you have passed, and Status counts how many that is.",
            when: "Acts",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map comes back",
            what: "After you look ahead on the map, it goes back to Sonic by itself a few seconds later and keeps your zoom.",
            when: "Map",
            needs: Needs::Verified,
        },
    ],
};
