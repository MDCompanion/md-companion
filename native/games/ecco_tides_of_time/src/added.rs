// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. The map is held against the level on the screen. Marks and clues are read only from a
//! cartridge with the known tables. Air, health and the key song are read from fixed places, so they are for a checked copy.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "See the level around Ecco in its own colours, with an arrow for the way he faces and a box for your screen.",
            when: "In a level",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "panel-status",
            label: "Status",
            what: "See the level's name, and Ecco's air and health as large bars with per cent figures.",
            when: "In a level",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-clues",
            label: "Clues",
            what: "Read again what the game has told Ecco in this level, newest first, up to twelve messages.",
            when: "After a message",
            needs: Needs::Panel("clues"),
        },
        Added {
            key: "glyphs",
            label: "Glyphs on the map",
            what: "With map marks on, key and barrier glyphs stay on the map. Colours tell keys, barriers and opened barriers apart.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "clue-places",
            label: "Clue places",
            what: "With map marks on, the map puts a square where each speaker was.",
            when: "After a message",
            needs: Needs::Pages,
        },
        Added {
            key: "last-breath",
            label: "Last breath",
            what: "With map marks on and Ecco's air under half, a ring shows where he last took air in this level.",
            when: "Low on air",
            needs: Needs::Pages,
        },
        Added {
            key: "note",
            label: "Line under the map",
            what: "With map marks on, a line says what matters most, such as low air, a key song Ecco holds or what a mark means.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "low",
            label: "Low air and health",
            what: "A meter on the Status panel turns red below a quarter.",
            when: "Status",
            needs: Needs::Verified,
        },
        Added {
            key: "pin",
            label: "Your own mark",
            what: "With map marks on, set one mark of your own in each level where Ecco is, and clear it again.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "map-key",
            label: "Map key",
            what: "A key names the marks on the map. Where there is no room beside the map, you can lay it over the map and put it away.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "show-way",
            label: "Show the way",
            what: "A line over the map gives the next step in a few levels, at times with a green ring on a place and, outside Two Tides, an edge arrow to it. Neither is a route.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "kept",
            label: "Kept for each game",
            what: "Marks and clues are kept for each playthrough. A new game starts empty, and a saved position brings back its own.",
            when: "Map, Clues",
            needs: Needs::Pages,
        },
        Added {
            key: "forget",
            label: "Forget a level",
            what: "The Clues panel says what is kept of the level and can clear it, after you confirm.",
            when: "Clues",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map follows again",
            what: "A few seconds after you stop looking around, the map goes back to Ecco and keeps your zoom.",
            when: "Map",
            needs: Needs::Pages,
        },
    ],
};
