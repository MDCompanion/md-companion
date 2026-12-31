// SPDX-License-Identifier: GPL-3.0-only
//! The map and the stage picture both depend on the same cartridge code.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "See the stage ground in the game's own art, with a red dot for Chuck and a white frame for the console view. Guardian rooms have no map.",
            when: "Scrolling stages",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "map-view",
            label: "Explore the map",
            what: "Pan and zoom to look around. The map follows Chuck again after four seconds without a touch.",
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
        Added {
            key: "map-ground",
            label: "Changing ground",
            what: "The map can redraw changed ground while following Chuck and keep your zoom. Eaten food can linger, and creatures and rocks are left out.",
            when: "Stage map",
            needs: Needs::Pages,
        },
        // Only the game's own pages can report the code match, even for the wider picture.
        Added {
            key: "stage-view",
            label: "More of the stage",
            what: "See more scenery ahead at the start and behind at the end, plus ground above and below on tall screens. Guardian rooms have black borders.",
            when: "Widescreen",
            needs: Needs::Pages,
        },
        Added {
            key: "waiting",
            label: "Creatures and rocks ahead",
            what: "Spot waiting creatures and rocks beyond the console view in scrolling stages. Creatures stand still until the game starts them.",
            when: "Widescreen",
            needs: Needs::Pages,
        },
        Added {
            key: "moving",
            label: "Across the edges",
            what: "Follow moving creatures and carried or thrown rocks across the original screen edge while the game keeps them in play.",
            when: "Widescreen",
            needs: Needs::Pages,
        },
        Added {
            key: "game-look",
            label: "The game's lettering",
            what: "With Theme set to Game, the second screen uses the capitals and green of the menu before a game. Figures are the app's own.",
            when: "From that menu",
            needs: Needs::Pages,
        },
    ],
};
