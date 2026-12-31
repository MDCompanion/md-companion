// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "The Status panel shows the round, your health, lives, shuriken and ninjitsu during play and while paused.",
            when: "In a round",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-trail",
            label: "Trail",
            what: "The whole scene as a map in the game's own art, with where you are, the way you went, where you lost health and what the game screen shows.",
            when: "In a round",
            needs: Needs::VerifiedPanel("trail"),
        },
        Added {
            key: "panel-weapons",
            label: "Weapons",
            what: "What a hit of each weapon takes from an enemy and what the four ninjitsu do, with the one you have chosen marked.",
            when: "In a round",
            needs: Needs::VerifiedPanel("weapons"),
        },
        Added {
            key: "panel-moves",
            label: "Moves",
            what: "How to do the running slash, dive kick, double jump, eight shuriken, wall jump, block and ropes.",
            when: "In a round",
            needs: Needs::VerifiedPanel("moves"),
        },
        Added {
            key: "crates",
            label: "Show crates and doors",
            what: "Mark each unbroken crate on the map with what it holds, bombs included, and doors in the mansion of round six. The choice is kept.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "way-out",
            label: "Way out of the mansion",
            what: "With doors shown, each is numbered with the room it leads to, E for the guardian, and the one on the shortest way to the guardian is green.",
            when: "Round six mansion",
            needs: Needs::Pages,
        },
        Added {
            key: "mijin",
            label: "Last life warning",
            what: "When you have no life to spare, the Weapons panel warns that using Mijin now ends the game.",
            when: "Last life",
            needs: Needs::Verified,
        },
        Added {
            key: "power",
            label: "Power pack",
            what: "The Weapons panel lights the damage column that counts now and says when the power pack will take the next hit for you.",
            when: "Weapons",
            needs: Needs::Verified,
        },
        Added {
            key: "shield",
            label: "Lightning left",
            what: "The Weapons panel counts how many more hits your lightning will take for you.",
            when: "After Ikazuchi",
            needs: Needs::Verified,
        },
        Added {
            key: "low-health",
            label: "Low health",
            what: "The health bar on the Status panel turns red at a quarter or less.",
            when: "Low health",
            needs: Needs::Verified,
        },
        Added {
            key: "buttons",
            label: "Your control type",
            what: "The Moves panel names each move's buttons by the control type chosen in the game's options.",
            when: "Moves",
            needs: Needs::Verified,
        },
        Added {
            key: "no-map",
            label: "Path without a map",
            what: "In scenes with no map, such as the rides on horse and board, Trail draws your recent path and where you lost health instead.",
            when: "Some scenes",
            needs: Needs::Verified,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "A few seconds after you drag or pinch the map, it follows you again and keeps its size.",
            when: "Map",
            needs: Needs::Pages,
        },
    ],
};
