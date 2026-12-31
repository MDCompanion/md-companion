// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. Holds spoilers.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "Hearts, gold, attack, defence and speed, with your worn gear, or in a boss fight your quick magic and items.",
            when: "In play",
            needs: Needs::Panel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The whole room in the game's own art with a ring around Shion, once you have stood in it a moment.",
            when: "In play",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "panel-gear",
            label: "Gear",
            what: "Compare the swords, armour, shields and boots you own, and see how each would change attack, defence and speed.",
            when: "Choosing equipment",
            needs: Needs::Panel("gear"),
        },
        Added {
            key: "panel-pack",
            label: "Pack",
            what: "Your two quick choices, the spells with their uses left and every item you carry.",
            when: "Any time in play",
            needs: Needs::Panel("pack"),
        },
        Added {
            key: "panel-shop",
            label: "Shop",
            what: "Compare goods on a shop's counter: price, gold left over or short, what you already own and how gear would change you.",
            when: "Shopping",
            needs: Needs::Panel("shop"),
        },
        Added {
            key: "fog",
            label: "Fog on the map",
            what: "Darken the parts of each room that have not been on screen, remembered between plays.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "rooms",
            label: "Rooms visited",
            what: "Swap the map for a list of the areas and room numbers you have visited, kept between plays.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "goal",
            label: "Next step",
            what: "Status and Map can say what to do next in the story, worked out from what you have done and where you stand.",
            when: "Along the route",
            needs: Needs::Pages,
        },
        Added {
            key: "puzzles",
            label: "Puzzle answers",
            what: "Shows the notes to play at Alsedo Cave's music doors and the order for the four torch switches in the Ruins.",
            when: "Doors and torches",
            needs: Needs::Pages,
        },
        Added {
            key: "landmarks",
            label: "Landmarks",
            what: "In some rooms a diamond on the map marks an inn, a chest or a door, hidden ones included, and names it below.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "health",
            label: "Low health warning",
            what: "At one heart or less, Status warns you and says whether an Elixir is in your pack.",
            when: "Low health",
            needs: Needs::Pages,
        },
        Added {
            key: "boss",
            label: "Boss health",
            what: "Status shows the health left of the Myconid, the sewer knight or both heads in the Ruins.",
            when: "Those boss fights",
            needs: Needs::Pages,
        },
        Added {
            key: "limits",
            label: "What cannot be worn",
            what: "Gear says when a spear leaves no hand for a shield, and which things are only for Shion's small form.",
            when: "Gear",
            needs: Needs::Pages,
        },
        Added {
            key: "shop-notes",
            label: "Shop notes",
            what: "Away from the counter, Shop keeps the goods you have seen offered, with their usual prices and what you can buy.",
            when: "After a shop visit",
            needs: Needs::Pages,
        },
        Added {
            key: "follows",
            label: "Follows your menu",
            what: "Gear follows the cursor in the game's equipment lists, and Pack turns to Magic or Items as the game does.",
            when: "Game menu",
            needs: Needs::Pages,
        },
        Added {
            key: "forward",
            label: "Panels come forward",
            what: "Shop can come forward at a counter, Gear or Pack in the game's menu, and Status in those boss fights.",
            when: "Shops, menus, bosses",
            needs: Needs::Pages,
        },
    ],
};
