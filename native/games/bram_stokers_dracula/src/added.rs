// SPDX-License-Identifier: GPL-3.0-only
//! Stage and weapon details for copies that match the stage reader.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "See the stage in its own artwork, with a red ring around you and long stretches folded into rows.",
            when: "In a stage",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "panel-weapons",
            label: "Weapons",
            what: "Check your blade, missile weapon and shots left, with a red warning when you have three or fewer shots or no missiles.",
            when: "In a stage",
            needs: Needs::Panel("weapons"),
        },
        Added {
            key: "way",
            label: "Show the way",
            what: "On Map, replace the missile count with the next task and a green goal where available, from finding Van Helsing to reaching the exit.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "pickups",
            label: "Items on the map",
            what: "Yellow marks name other available pickups, including weapons, health and extra lives.",
            when: "Show the way",
            needs: Needs::Pages,
        },
        Added {
            key: "doors",
            label: "Key and book",
            what: "The map updates as doors open, and Show the way can point out where to find each item and where to take it.",
            when: "Locked stage",
            needs: Needs::Pages,
        },
        Added {
            key: "guardian",
            label: "Finding the guardian",
            what: "Before a fight, Show the way can mark the place the game's hand points to, which may be a little way from the guardian.",
            when: "Guardian stages",
            needs: Needs::Pages,
        },
        Added {
            key: "follow",
            label: "Map zoom and follow",
            what: "Zoom in to inspect the stage and move the map around. After a short pause it follows you again.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "forward",
            label: "Panels come forward",
            what: "Map can come forward as you explore and Weapons when a guardian appears.",
            when: "In a stage",
            needs: Needs::Pages,
        },
        Added {
            key: "guide",
            label: "Missile guide",
            what: "Compare pictures and firing patterns for all five missile weapons and see how picking one up replaces your supply.",
            when: "Weapons",
            needs: Needs::Pages,
        },
        Added {
            key: "empty",
            label: "Out of missiles",
            what: "Weapons tells you whether to look for Van Helsing, look for missiles or rely on your blade.",
            when: "No missiles",
            needs: Needs::Pages,
        },
        Added {
            key: "weakness",
            label: "Guardian weakness",
            what: "Weapons highlights the best missile in green once Van Helsing reveals it or the guardian's stage identifies it.",
            when: "Weakness known",
            needs: Needs::Pages,
        },
        Added {
            key: "ready",
            label: "Double damage",
            what: "When the weapon and count are clear, Weapons shows whether the double-damage missile is ready, empty or missing from your hand.",
            when: "Guardian fights",
            needs: Needs::Pages,
        },
        // Require the game's own pages so the same cartridge check applies even to the wider view.
        Added {
            key: "stage-edges",
            label: "Beyond the screen",
            what: "A wider stage can reveal creatures, pickups and Van Helsing on all sides, but guardians must still touch the original picture.",
            when: "Wider stages",
            needs: Needs::Pages,
        },
    ],
};
