// SPDX-License-Identifier: GPL-3.0-only
//! The map and the stage picture both depend on the same cartridge code.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "See the stage ground in the game's own art, with a red dot for Chuck Junior and a white frame for the console view.",
            when: "Stages",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "dark-cave",
            label: "Dark cave map",
            what: "The game shows only what is round you in the dark cave. The map stays hidden there until you ask, and your choice is kept.",
            when: "Dark cave",
            needs: Needs::Pages,
        },
        // Only the game's own pages can report the code match, even for the wider picture.
        Added {
            key: "stage-view",
            label: "More of the stage",
            what: "See more scenery ahead at the start and behind at the end, plus ground above and below on tall screens. Rocking stages do not widen.",
            when: "Widescreen",
            needs: Needs::Pages,
        },
        Added {
            key: "waiting",
            label: "Creatures and things ahead",
            what: "Spot waiting creatures and things beyond the console view, still until the game starts them. Some made of several parts show later.",
            when: "Widescreen",
            needs: Needs::Pages,
        },
        Added {
            key: "moving",
            label: "Across the edges",
            what: "Follow moving creatures and things across the original screen edge while the game keeps them in play.",
            when: "Widescreen",
            needs: Needs::Pages,
        },
        Added {
            key: "map-view",
            label: "Explore the map",
            what: "Pan and zoom to look around. The map follows Chuck Junior again after four seconds without a touch.",
            when: "Stage map",
            needs: Needs::Pages,
        },
        Added {
            key: "map-rows",
            label: "Long stages",
            what: "The map can fold a long stage into rows to fit more on screen, then unfold as you zoom in.",
            when: "Where space allows",
            needs: Needs::Pages,
        },
    ],
};
