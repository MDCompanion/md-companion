// SPDX-License-Identifier: GPL-3.0-only
use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "Check your remaining lives, energy out of six and time left in the stage.",
            when: "In a stage",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "See the stage terrain in the game's own art. A red dot marks your position and a white frame outlines the console view.",
            when: "Scrolling stages",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "map-follow",
            label: "Follow your position",
            what: "Zoom in and pan to look around. After four seconds without moving the map, it follows you again.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "map-rows",
            label: "Long stages",
            what: "The map can fold long, low stages into rows to show more at once. Zoom in to see one continuous stretch.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "scenery",
            label: "More of the stage",
            what: "Widescreen extends the foreground and moving background. The ground to the left of the stage start is a mirror image.",
            when: "Scrolling stages",
            needs: Needs::Verified,
        },
        Added {
            key: "objects",
            label: "Objects at the edges",
            what: "See moving objects beyond the console view once the game has loaded them. Farther stretches can still look empty.",
            when: "Widescreen in stages",
            needs: Needs::Verified,
        },
        Added {
            key: "shortcut-spacing",
            label: "Room for status bars",
            what: "When square panel shortcuts fit over the game, they leave space above and below for the game's displays.",
            when: "Single-screen overlay",
            needs: Needs::Verified,
        },
    ],
};
