// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. A disc has no cartridge tables to check, so no entry asks for them.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "See where Ecco is on a map of the level, with his air and health.",
            when: "In a level",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "panel-status",
            label: "Status",
            what: "See Ecco's air and health as large bars with per cent figures.",
            when: "In a level",
            needs: Needs::Panel("status"),
        },
        Added {
            key: "game-look",
            label: "The game's lettering",
            what: "With Theme on Game, the second screen wears the game's own letters and colours once the game has shown them.",
            when: "Map, Status",
            needs: Needs::Pages,
        },
        Added {
            key: "clue-places",
            label: "Clue places",
            what: "With Speaker squares on, the map marks where each speaker was, even with the log hidden.",
            when: "After a message",
            needs: Needs::Pages,
        },
        Added {
            key: "clues",
            label: "Clues kept",
            what: "Clue log shows messages heard in this level on Status, newest first. Messages are kept even when hidden.",
            when: "After a message",
            needs: Needs::Pages,
        },
        Added {
            key: "low",
            label: "Low air and health",
            what: "Low air or health is picked out in red below a quarter. The Status panel and the opening bay's map also say which it is.",
            when: "Map, Status",
            needs: Needs::Pages,
        },
        Added {
            key: "whole-level",
            label: "Whole level map",
            what: "Outside the opening bay the map covers the whole level and names it, with an arrow for the way Ecco faces and a box for your screen.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "bay-scenery",
            label: "Opening bay map",
            what: "The opening bay map shows scenery you see on this swim, with Ecco in gold.",
            when: "Opening bay",
            needs: Needs::Pages,
        },
        Added {
            key: "pin",
            label: "Your own mark",
            what: "Mark where Ecco is. The map shows how far and which way the mark lies, and can move the view to it.",
            when: "Opening bay",
            needs: Needs::Pages,
        },
        Added {
            key: "bay-air",
            label: "Air in the bay",
            what: "The map says that Ecco's air stays full here.",
            when: "Opening bay",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map follows again",
            what: "A few seconds after you stop looking around, the map goes back to Ecco, or to your mark if you are viewing it, and keeps your zoom.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "wider",
            label: "Wider opening bay",
            what: "A wider picture can show scenery the game has drawn beyond the screen's edges, in this bay only. The air and health meters move to its edge.",
            when: "Wider picture",
            needs: Needs::Picture,
        },
    ],
};
