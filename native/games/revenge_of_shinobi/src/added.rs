// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "somersault",
            label: "Somersault on one button",
            what: "Give Somersault jump a button under Controls: one press jumps and turns the somersault near the top. Off until then.",
            when: "Stages",
            needs: Needs::Nothing,
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The whole stage's ground in the game's pictures, with you as a red dot and a white frame round the console playfield, also in widescreen, clipped to the stage.",
            when: "Stages",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "boxes",
            label: "Box contents",
            what: "The map can label closed boxes near you with what is inside: knives, health, an extra life or a trap. Hidden and uncertain ones get none.",
            when: "Most stages",
            needs: Needs::Pages,
        },
        // The doors' table is read at one place in the cartridge without a test of its own.
        Added {
            key: "lead",
            label: "Where doors lead",
            what: "Lines run from each door in view to where it comes out: the way out is green, your doorway's line is bold, and closer in both ends are numbered.",
            when: "Last maze",
            needs: Needs::Verified,
        },
        Added {
            key: "doors",
            label: "Maze doors",
            what: "In the last maze the map opens on the whole maze, with a white frame round every door.",
            when: "Last maze",
            needs: Needs::Verified,
        },
        Added {
            key: "rows",
            label: "Long stages in rows",
            what: "A long, low stage can be cut into rows so all of it is in view, with your row the brightest. Zoom in to look closer.",
            when: "Long stages",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "Four seconds after you stop looking around, the map goes back to you and keeps your zoom.",
            when: "Stages",
            needs: Needs::Pages,
        },
    ],
};
