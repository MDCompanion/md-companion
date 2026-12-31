// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "The part of the level you are in, drawn in the game's own art, with you, the shop and a frame round what the screen shows.",
            when: "In a level",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "panel-swords",
            label: "Swords",
            what: "Before you pay, set each of the six swords against yours: its price, what a blow takes and the coins you would have left.",
            when: "In a shop",
            needs: Needs::Panel("swords"),
        },
        Added {
            key: "panel-armour",
            label: "Armour",
            what: "Before you pay, see the hit points each armour gives now and in each new life, its price and the coins you would have left.",
            when: "In a shop",
            needs: Needs::Panel("armour"),
        },
        Added {
            key: "panel-bomb",
            label: "Rune bomb",
            what: "What a rune bomb costs, how many you have and would have, and whether your sword can use one.",
            when: "In a shop",
            needs: Needs::Panel("bomb"),
        },
        Added {
            key: "finds",
            label: "Keys, doors, chests",
            what: "The map can mark the portal key or its carrier, the portal, the door between parts and what chests hold, deadly ones in red, with a list.",
            when: "In a level",
            needs: Needs::Pages,
        },
        Added {
            key: "warnings",
            label: "Think before you buy",
            what: "Swords and Armour say when the thing on show would leave you worse off, now or after losing a life, and when it is better.",
            when: "In a shop",
            needs: Needs::Pages,
        },
        Added {
            key: "kills",
            label: "One blow kills",
            what: "Swords counts the enemies left on the level and how many of them each sword would kill with one blow.",
            when: "In a shop",
            needs: Needs::Pages,
        },
        Added {
            key: "short",
            label: "Everything, even too dear",
            what: "Every sword and armour for sale is listed, also those you cannot pay for, with how many coins you are short.",
            when: "In a shop",
            needs: Needs::Pages,
        },
        Added {
            key: "compare-marks",
            label: "Gains at a glance",
            what: "Arrows and colours show what gets better or worse, and a bar marks the sword or armour the shop is showing.",
            when: "In a shop",
            needs: Needs::Pages,
        },
        Added {
            key: "key-line",
            label: "Portal key",
            what: "Under the map a line says whether you have the portal key, and with the finds shown, whether it lies past the door.",
            when: "In a level",
            needs: Needs::Pages,
        },
        Added {
            key: "runes",
            label: "Lightning ready",
            what: "Under the map a line counts your rune bombs for the Lion Blade's lightning, or says that only that sword uses them.",
            when: "Lion Blade or bombs",
            needs: Needs::Pages,
        },
        Added {
            key: "forward",
            label: "Panels come forward",
            what: "In a shop the panel for the thing on show can come forward, and in a level the Map.",
            when: "Shops, levels",
            needs: Needs::Pages,
        },
        Added {
            key: "map-view",
            label: "Map follows you",
            what: "The whole part fits, a long one in rows. After you drag or pinch, the map comes back to you in four seconds and keeps your zoom.",
            when: "In a level",
            needs: Needs::Pages,
        },
    ],
};
