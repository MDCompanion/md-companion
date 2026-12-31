// SPDX-License-Identifier: GPL-3.0-only
//! Chapter map, wider picture and game-specific extras.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "See the chapter's tunnels in the game's own art, with a red dot for Bubsy and a white frame around the console view.",
            when: "In a chapter",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "map-return",
            label: "Map follows Bubsy",
            what: "You can pan and zoom to explore the chapter, then the map follows Bubsy again after four seconds.",
            when: "Chapter map",
            needs: Needs::Verified,
        },
        Added {
            key: "marks",
            label: "Show marks",
            what: "Put the yarn still to collect and the sign at the chapter's end on the map; off until you press it, and remembered.",
            when: "Chapter map",
            needs: Needs::Verified,
        },
        Added {
            key: "yarn",
            label: "Yarn left",
            what: "The map key counts the yarn left in the chapter; with Show marks, yellow dots mark where it is.",
            when: "Chapter map",
            needs: Needs::Verified,
        },
        Added {
            key: "end-sign",
            label: "End sign",
            what: "With Show marks, a green square marks the sign at the end of the chapter where there is one.",
            when: "Chapter map",
            needs: Needs::Verified,
        },
        Added {
            key: "sign-bearing",
            label: "End sign direction",
            what: "With Show marks, Bubsy in view and just one known sign outside it, the map key points straight towards the sign, even through walls.",
            when: "Chapter map",
            needs: Needs::Verified,
        },
        Added {
            key: "chapter-edges",
            label: "More of the chapter",
            what: "The extra view shifts ahead at the start and behind at the end, with more ground above and below on tall screens.",
            when: "Widescreen in chapters",
            needs: Needs::Verified,
        },
        Added {
            key: "waiting",
            label: "Enemies and items ahead",
            what: "Enemies and items can appear at the sides before the game wakes them, standing still until you get closer.",
            when: "Widescreen in chapters",
            needs: Needs::Verified,
        },
        Added {
            key: "look",
            label: "Look around",
            what: "The right stick looks around with no direction, jump or glide held, and looking up can also take Bubsy through a door.",
            when: "On the ground",
            needs: Needs::Verified,
        },
        Added {
            key: "glide",
            label: "Extra glide button",
            what: "The extra glide button follows the game's own jump and glide setting if you swap them.",
            when: "In play",
            needs: Needs::Verified,
        },
    ],
};
