// SPDX-License-Identifier: GPL-3.0-only
use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "Track the level objective, remaining targets, time, lives, hits, score and selected item. Narrow panels stack the figures in one column.",
            when: "In a level",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "See the terrain ahead in the game's own art once the map is ready. A gold frame marks the console view. The map leaves out moving objects.",
            when: "Scrolling levels",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "letters-and-rods",
            label: "Letters and rods",
            what: "Status counts the letters collected for each family member's name in levels 1 to 4. In the power plant it shows how many of the four rods Bart holds.",
            when: "Status",
            needs: Needs::Verified,
        },
        Added {
            key: "item-meter",
            label: "Paint and shots",
            what: "Status counts the selected item unless it's the glasses. The meter shows paint left in level 1 and shots left in each group of four in levels 3 and 4.",
            when: "Status",
            needs: Needs::Verified,
        },
        Added {
            key: "map-follow",
            label: "Look ahead",
            what: "Pan and zoom while the view is still. When the game scrolls again, the map returns to its starting scale and follows the gold frame.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "scenery",
            label: "More of the level",
            what: "See the terrain and scrolling background beyond the console view. The ground beyond the left edge of the terrain is a mirror image.",
            when: "Widescreen in levels",
            needs: Needs::Verified,
        },
        Added {
            key: "objects",
            label: "Objects at the edges",
            what: "See enemies, items and effects beyond the console view once the game loads them. Seeing them early doesn't change when Bart can touch them.",
            when: "Widescreen in levels",
            needs: Needs::Verified,
        },
        Added {
            key: "shortcut-position",
            label: "Panel shortcuts",
            what: "When the square shortcuts fit over the game, they start at the top right to leave room for the status boxes below.",
            when: "Single-screen overlay",
            needs: Needs::Verified,
        },
    ],
};
