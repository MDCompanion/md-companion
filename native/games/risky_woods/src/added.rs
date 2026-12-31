// SPDX-License-Identifier: GPL-3.0-only
//! The stage map and the extra scenery and objects at the sides.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "See the stage terrain in the game's own art, with a red dot for you and a white frame around the original view.",
            when: "In a stage",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "map-rows",
            label: "Stage overview",
            what: "The map can fold a long stage into rows to show more of the path at once.",
            when: "Long stages",
            needs: Needs::Pages,
        },
        Added {
            key: "map-follow",
            label: "Map tracking",
            what: "You can zoom and pan the map to look ahead, then it follows you again after four seconds.",
            when: "In a stage",
            needs: Needs::Pages,
        },
        Added {
            key: "key-halves",
            label: "Key halves",
            what: "When the status ring is visible and space allows, the map shows how much of the key you hold.",
            when: "Long stages",
            needs: Needs::Pages,
        },
        Added {
            key: "monks",
            label: "Monks freed",
            what: "With room for a count as well as the key, the map shows how many monks you've freed out of the stage total.",
            when: "Long stages",
            needs: Needs::Pages,
        },
        Added {
            key: "stage-sides",
            label: "Stage scenery",
            what: "During play the path and background extend to either side while the status bar stays in the middle.",
            when: "Wider picture",
            needs: Needs::Picture,
        },
        Added {
            key: "start",
            label: "Mirrored start",
            what: "The ground to the left of the stage start is a reflection you can't walk on.",
            when: "Wider picture",
            needs: Needs::Picture,
        },
        Added {
            key: "objects",
            label: "Objects at the sides",
            what: "You can see some enemies and large figures beyond the original screen while the game keeps them active.",
            when: "Wider picture",
            needs: Needs::Picture,
        },
        Added {
            key: "waiting",
            label: "Up ahead",
            what: "Some platforms, statues and waiting enemies come into view early without starting to move any sooner.",
            when: "Wider picture",
            needs: Needs::Picture,
        },
    ],
};
