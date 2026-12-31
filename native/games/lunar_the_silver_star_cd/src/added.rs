// SPDX-License-Identifier: GPL-3.0-only
//! The Party panel and its calculators.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-party",
            label: "Party",
            what: "Compare the members shown while walking or choosing a character in the field menu, or check gear in a shop.",
            when: "Field or shop",
            needs: Needs::Panel("party"),
        },
        Added {
            key: "party-total",
            label: "Party health",
            what: "When somebody is hurt, see the total HP missing and how many members are down, counting only those shown.",
            when: "Party on field",
            needs: Needs::Pages,
        },
        Added {
            key: "selected",
            label: "Selected member first",
            what: "Once the portraits settle, the highlighted member appears first if shown, keeping their number in the game menu.",
            when: "Choosing a member",
            needs: Needs::Pages,
        },
        Added {
            key: "health",
            label: "HP missing",
            what: "Check current and maximum HP, see how much is missing or who is down, and spot a low bar at a quarter HP or less.",
            when: "Party on field",
            needs: Needs::Pages,
        },
        Added {
            key: "magic",
            label: "MP to full",
            what: "Members with an MP bar show their current and maximum MP and how much they lack when below full.",
            when: "Party on field",
            needs: Needs::Pages,
        },
        Added {
            key: "skills",
            label: "Character stats",
            what: "Compare level, agility, attacks, moves and experience for members with a level above zero.",
            when: "Party on field",
            needs: Needs::Pages,
        },
        Added {
            key: "gear",
            label: "Attack and defence",
            what: "When gear details are available, see attack and defence with worn gear and spell effects included.",
            when: "Party on field",
            needs: Needs::Pages,
        },
        Added {
            key: "missing-mp",
            label: "MP short for spells",
            what: "For members still standing, see how much more MP they need for each known field spell they cannot afford.",
            when: "Party on field",
            needs: Needs::Pages,
        },
        Added {
            key: "spells-ready",
            label: "Spells ready",
            what: "For members still standing, see which known field spells fit their MP, the cost of each and how many casts they can afford.",
            when: "Party on field",
            needs: Needs::Pages,
        },
        Added {
            key: "better-gear",
            label: "Better gear",
            what: "When gear details are available, compare upgrades in the bag by slot, including any drop in defence from giving up a shield.",
            when: "Party on field",
            needs: Needs::Pages,
        },
        Added {
            key: "shop-gear",
            label: "Shop comparison",
            what: "For recognised gear under the cursor, see who cannot use it, who wears one, and whose attack or defence would change or stay the same.",
            when: "Shop list",
            needs: Needs::Pages,
        },
        Added {
            key: "heal",
            label: "Compare healing",
            what: "With the spell planner closed, try an HP amount for each member still standing to see the gain, new total and excess without using an item.",
            when: "Party on field",
            needs: Needs::Pages,
        },
        Added {
            key: "cost",
            label: "Plan a spell",
            what: "With healing closed and an MP bar shown, try a cost to compare casts, MP left or shortfalls for standing members, assuming they know the spell.",
            when: "Party on field",
            needs: Needs::Pages,
        },
        Added {
            key: "refill",
            label: "Try an MP refill",
            what: "Try a refill or choose No refill. Compare casts, MP gained and excess without using an item, and see the least MP for another cast if it fits.",
            when: "Plan a spell",
            needs: Needs::Pages,
        },
        Added {
            key: "game-look",
            label: "The game's lettering",
            what: "With Theme on Game, the pages use the game's letters and, once one of its windows has been open, its window frame and colours.",
            when: "Theme on Game",
            needs: Needs::Pages,
        },
    ],
};
