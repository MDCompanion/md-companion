// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

/// The pages read fixed places in memory and do not test the copy, so every entry asks for a verified one.
pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "The level in the game's own art, uncovered as you go, with Ripley, the exit and the prisoners and supplies still there.",
            when: "In a level",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "panel-status",
            label: "Status",
            what: "Level, prisoners and time left, whether the exit is shut or open, lives, energy and ammunition for all four weapons.",
            when: "In a level",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "unexplored",
            label: "Unexplored ground",
            what: "Lift the map's cover to see the whole level at once, with prisoners and supplies marked also where you have not been.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "key",
            label: "Key",
            what: "A Key names each kind of mark and counts those on ground you can see on the map; shut it to give the map more room.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "marks",
            label: "Marks by kind",
            what: "Hide one kind of mark with its row in the Key, for instance to keep only the prisoners; its count stays and the choice is kept.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "arrows",
            label: "Arrows to prisoners",
            what: "Edge arrows point only to marked prisoners seen on the game screen this play, even when the whole map is revealed.",
            when: "Map zoomed in",
            needs: Needs::Verified,
        },
        Added {
            key: "rescue",
            label: "Prisoners not yet found",
            what: "Above the map, prisoners left in all stand beside the number marked, so you can tell whether some are still to be found.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "low-energy",
            label: "Low energy",
            what: "Energy below a quarter turns gold on the Status panel, where the weapon in Ripley's hands is picked out in gold too.",
            when: "Status",
            needs: Needs::Verified,
        },
        Added {
            key: "remembered",
            label: "Map remembered",
            what: "Ground that has been on screen, widescreen included, stays uncovered on the map when you play again.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "passages",
            label: "Passages",
            what: "Inside a passage the map changes to show the passage, and what you have uncovered there is kept apart.",
            when: "In passages",
            needs: Needs::Verified,
        },
        Added {
            key: "map-return",
            label: "Map follows Ripley",
            what: "Four seconds after you stop looking around, the map goes back to Ripley and keeps your zoom.",
            when: "Map zoomed in",
            needs: Needs::Verified,
        },
    ],
};
