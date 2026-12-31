// SPDX-License-Identifier: GPL-3.0-only
//! Chakan's mixing guide, world progress and wider picture.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-potions",
            label: "Potions",
            what: "See which two flasks each of the twelve mixes takes and what it does, in the same order as on the mixing screen.",
            when: "In play",
            needs: Needs::VerifiedPanel("potions"),
        },
        Added {
            key: "panel-worlds",
            label: "Worlds",
            what: "See your plane and how many of each world's three stages you have finished, with the current world highlighted and completed worlds dimmed.",
            when: "In play",
            needs: Needs::VerifiedPanel("worlds"),
        },
        Added {
            key: "follow",
            label: "Panels follow play",
            what: "Worlds can come forward at the portals and Potions in a stage or on the mixing screen.",
            when: "In play",
            needs: Needs::Verified,
        },
        Added {
            key: "mix-signs",
            label: "Potion symbols",
            what: "Match each recipe in Potions to the symbol you see on the mixing screen.",
            when: "In play",
            needs: Needs::Verified,
        },
        Added {
            key: "flasks",
            label: "Flasks on hand",
            what: "Potions counts your flasks by colour and shows how many times you could make each mix with that supply.",
            when: "In play",
            needs: Needs::Verified,
        },
        Added {
            key: "picked",
            label: "Selected mix",
            what: "Potions highlights the mix you have picked and dims recipes you lack flasks for or cannot use here.",
            when: "In play",
            needs: Needs::Verified,
        },
        Added {
            key: "missing",
            label: "Missing flasks",
            what: "If you lack flasks for the mix under the cursor, Potions can highlight the recipe and list the missing colours and counts at the top.",
            when: "Mixing in stages",
            needs: Needs::Verified,
        },
        Added {
            key: "energy",
            label: "Energy and healing",
            what: "Potions shows your energy in whole and half skulls out of six, and in a stage previews healing or warns when you are already full.",
            when: "In play",
            needs: Needs::Verified,
        },
        Added {
            key: "spells",
            label: "Spell duration",
            what: "Potions shows how long protection and slower enemies last in seconds and which effects last for the stage.",
            when: "In play",
            needs: Needs::Verified,
        },
        Added {
            key: "swords",
            label: "Sword warning",
            what: "Potions warns when a world's own elemental swords would do no more damage there than plain swords.",
            when: "In stages",
            needs: Needs::Verified,
        },
        Added {
            key: "sand",
            label: "Turn the sand",
            what: "Potions compares time left with time after turning the glass, warns if you gain nothing and flags when the world would end immediately.",
            when: "World stages",
            needs: Needs::Verified,
        },
        Added {
            key: "time",
            label: "World timers",
            what: "Potions shows the current world's time left in a stage, and Worlds shows each unfinished world's clock with a red bar below a fifth of a glass.",
            when: "First two planes",
            needs: Needs::Verified,
        },
        Added {
            key: "weapons",
            label: "Weapons found",
            what: "Worlds names the weapon in each world and shows whether you have it.",
            when: "First plane",
            needs: Needs::Verified,
        },
        Added {
            key: "passage",
            label: "Passage",
            what: "Potions explains how Passage changes between a stage and the portals, and Worlds shows which worlds still have a marked spot.",
            when: "First two planes",
            needs: Needs::Verified,
        },
        Added {
            key: "level",
            label: "Beyond the edges",
            what: "The wider view extends both layers at the portals and in matching stages, stopping at the level ends and leaving the sides black while mixing.",
            when: "Wider view",
            needs: Needs::Picture,
        },
        Added {
            key: "objects",
            label: "Enemies to either side",
            what: "In the wider view you can see enemies and other objects the game prepares just outside its usual picture.",
            when: "Wider view",
            needs: Needs::Picture,
        },
    ],
};
