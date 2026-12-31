// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. They read fixed places of memory and of the cartridge without testing the copy, so
//! every entry asks for a verified one.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "The level's name and clock, your hits, lives and diamonds, and the helmet you wear.",
            when: "In a level",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The level in the game's own art, with an arrow on Kid, a frame round the original screen and broken blocks gone.",
            when: "In a level",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "panel-levels",
            label: "Levels",
            what: "A chart of the levels, side levels too, with yours marked and its name and number.",
            when: "In a level",
            needs: Needs::VerifiedPanel("levels"),
        },
        Added {
            key: "map-signs",
            label: "Signs on the map",
            what: "Mark the flag, teleporters and where they lead, unfound hidden blocks, helmets, extra lives, clocks and continues.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "ways",
            label: "Ways between levels",
            what: "Show where flags and teleporters lead and how few levels are left from there, for your level or any number you tap.",
            when: "Levels",
            needs: Needs::Verified,
        },
        Added {
            key: "map-whole",
            label: "Kid or whole level",
            what: "Switch the map between close round Kid and the whole level, folded into rows if it fits better.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "hint",
            label: "Hint",
            what: "Ask for a clue on what to do next. It is hidden again when the goal changes.",
            when: "Some levels",
            needs: Needs::Verified,
        },
        Added {
            key: "powers",
            label: "Diamond powers",
            what: "What your helmet's powers cost, which one your diamonds buy now and what is left, or how many more you need.",
            when: "Status",
            needs: Needs::Verified,
        },
        Added {
            key: "helmet",
            label: "Helmet moves",
            what: "What your helmet does, its special move and how to buy a power, with the buttons as you have set them.",
            when: "Status",
            needs: Needs::Verified,
        },
        Added {
            key: "secret-ways",
            label: "Secret ways",
            what: "With ways shown, two ways that no flag or teleporter shows are listed with how to take them.",
            when: "Two levels",
            needs: Needs::Verified,
        },
        Added {
            key: "ghost-blocks",
            label: "Ghost blocks",
            what: "The map shows every block that comes and goes, also while it is gone.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "map-return",
            label: "Map goes back to Kid",
            what: "After you drag or zoom the map, it returns to its opening view when Kid moves on.",
            when: "Map",
            needs: Needs::Verified,
        },
    ],
};
