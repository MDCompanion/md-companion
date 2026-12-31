// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "The town, field or floor opens at a wider view in game art, with your arrow, the game screen's frame and chests. It can come forward as you walk.",
            when: "Walking",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "panel-party",
            label: "Party",
            what: "Everyone's level, condition, hit and technique points, and in a battle the enemies' hit points. It can come forward when a battle starts.",
            when: "Always, battles",
            needs: Needs::Panel("party"),
        },
        Added {
            key: "panel-guide",
            label: "Guide",
            what: "Help with the story that tells you nothing until you ask for it.",
            when: "Any time",
            needs: Needs::Panel("guide"),
        },
        Added {
            key: "panel-technique",
            label: "Technique",
            what: "The technique under the cursor: cost, what it does and whom it would help or harm, with warnings. It can come forward.",
            when: "Technique lists",
            needs: Needs::Panel("technique"),
        },
        Added {
            key: "panel-shop",
            label: "Shop",
            what: "Who can use the thing under the cursor and what changes, or clone prices, with money left or short. It can come forward.",
            when: "Shops, Clone Lab",
            needs: Needs::Panel("shop"),
        },
        Added {
            key: "ways",
            label: "Ways",
            what: "Letters show where each stair, tube and pit comes up, with the way onward and what chests hold. Tap a letter to see that floor, or a chest to be led there.",
            when: "Dungeons",
            needs: Needs::Pages,
        },
        Added {
            key: "floor-view",
            label: "Whole floor or near",
            what: "See the whole floor, other floors or a near map in game art. Dark means unseen in all playthroughs on this device; a new game keeps lit floors and chest marks.",
            when: "Dungeons",
            needs: Needs::Pages,
        },
        Added {
            key: "guide-hint",
            label: "Guide hints",
            what: "Ask for the next step of the story, or for who joins you at your house, when, and what each is good at.",
            when: "Guide",
            needs: Needs::Pages,
        },
        Added {
            key: "treasure",
            label: "Treasure",
            what: "The Guide can list, dungeon by dungeon, the chests still shut that are worth a walk back.",
            when: "Guide",
            needs: Needs::Pages,
        },
        Added {
            key: "trail",
            label: "Trail",
            what: "With the near map, a view of the floors you walked can show your path, with a letter at both ends of each stair you took.",
            when: "Shure",
            needs: Needs::Pages,
        },
        Added {
            key: "map-style",
            label: "Map style",
            what: "The map's own menu switches between the game's art and a simple map.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "map-unexplored",
            label: "Unexplored on the map",
            what: "With game art, the map menu can hide unexplored ground. All playthroughs share what is explored; in widescreen, unexplored ground is kept for each save slot.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "map-track",
            label: "Track",
            what: "After you drag or zoom, the map waits four seconds, then follows you at your chosen zoom. Turn Track off in the map menu to keep the view where you drag it.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "blows",
            label: "Damage forecast",
            what: "Before you choose, see each member's damage and chance to hit each enemy group, and their strongest technique they can pay for.",
            when: "Battle",
            needs: Needs::Pages,
        },
        Added {
            key: "sure",
            label: "KO marks",
            what: "A blow or technique turns green with KO when even its weakest hit would beat the strongest enemy in that group.",
            when: "Battle",
            needs: Needs::Pages,
        },
        Added {
            key: "foes",
            label: "What enemies do",
            what: "Each enemy group shows whether it is a bio-monster or a robot, how hard it hits, and what else it does and how often.",
            when: "Battle",
            needs: Needs::Pages,
        },
    ],
};
