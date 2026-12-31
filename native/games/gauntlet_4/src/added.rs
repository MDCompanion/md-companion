// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. They read fixed places of work RAM and test no copy, so every entry asks for a
//! verified one.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "The whole maze at once, far past the edges of the screen, to see where you are and plan your way.",
            when: "In a maze",
            needs: Needs::VerifiedPanel("maze"),
        },
        Added {
            key: "panel-status",
            label: "Status",
            what: "The level number and a card for each player: hero, health in large figures, score, keys and potions.",
            when: "In a maze",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "finds",
            label: "Keys and pick-ups",
            what: "Yellow dots mark the keys and violet ones the things to pick up, all over the maze, until they are taken.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "players",
            label: "Where players are",
            what: "Each player stands on the map in their own colour, Player 1 on top, and each one's square is listed beside it.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "screen",
            label: "Screen frame",
            what: "A white box marks the part of the maze that the console's own picture shows.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "look",
            label: "Map style",
            what: "The map can be in the game's own art or a simple plan, with walls and exits in plain colours and a key to them.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "zoom",
            label: "Look closer",
            what: "Zoom and drag the map to study a part of it. Centre it on Player 1 again and it follows them at that zoom.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "track",
            label: "Track",
            what: "With it on, walking on after you have looked around brings the whole maze back.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "edges",
            label: "Closed edges",
            what: "A light line marks each side where the maze stops. A side without one leads round to the other.",
            when: "Map",
            needs: Needs::Verified,
        },
    ],
};
