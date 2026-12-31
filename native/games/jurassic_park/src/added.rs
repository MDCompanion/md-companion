// SPDX-License-Identifier: GPL-3.0-only
//! The three panels, their choices and what appears beyond the original picture.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-weapons",
            label: "Weapons",
            what: "Compare ammo for all seven weapons, with the one in hand outlined in yellow and empty weapons dimmed.",
            when: "Playing Grant",
            needs: Needs::Panel("weapons"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "Once the level map is ready, a red square marks your position and a white frame shows the original screen in the game's own scenery.",
            when: "In a level",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "panel-raptor",
            label: "Raptor",
            what: "See your energy as a number and three bars that turn orange when you have one bar or less left.",
            when: "Playing the raptor",
            needs: Needs::Panel("raptor"),
        },
        Added {
            key: "forward",
            label: "Panels come forward",
            what: "Weapons can come forward when you play as Grant and Raptor when you play as the dinosaur.",
            when: "During play",
            needs: Needs::Pages,
        },
        Added {
            key: "choose-weapon",
            label: "Choose a weapon",
            what: "Choose a column with ammo on the Weapons panel to request that weapon, outlined in white while the game cycles to it.",
            when: "Playing Grant",
            needs: Needs::Pages,
        },
        Added {
            key: "cycle-weapons",
            label: "Previous and next weapon",
            what: "Cycle either way through Grant's weapons, skipping those with no ammo.",
            when: "Playing Grant",
            needs: Needs::Pages,
        },
        Added {
            key: "hits-left",
            label: "Hits still needed",
            what: "For weapons with ammo, compare estimated hits against seven dinosaur types at full strength or the strength left in a nearby target.",
            when: "Playing Grant",
            needs: Needs::Pages,
        },
        Added {
            key: "nearby",
            label: "Nearby dinosaurs",
            what: "For each kind of dinosaur near the original screen, the Weapons panel marks the closest one in blue or in green if down.",
            when: "Playing Grant",
            needs: Needs::Pages,
        },
        Added {
            key: "shortage",
            label: "Ammo shortfall",
            what: "Orange hit counts warn that a nearby dinosaur may take more rounds than you have, except for the stun gun.",
            when: "Playing Grant",
            needs: Needs::Pages,
        },
        Added {
            key: "charge",
            label: "Stun gun charge",
            what: "Estimates use the highest charge your ammo allows and show 0 dmg when a short shot would deal no damage.",
            when: "Playing Grant",
            needs: Needs::Pages,
        },
        Added {
            key: "weapon-notes",
            label: "Weapon notes",
            what: "The line below the table can flag a shortage, explain a weapon's limits or show when shot direction matters against a Trike.",
            when: "Playing Grant",
            needs: Needs::Pages,
        },
        Added {
            key: "energy-changes",
            label: "Raptor damage and food",
            what: "When the difficulty is known, see how much energy each guard weapon takes and how much meat can restore.",
            when: "Playing the raptor",
            needs: Needs::Pages,
        },
        Added {
            key: "follow",
            label: "Map follows you",
            what: "After you pan or zoom, the map waits four seconds before following you again.",
            when: "Map panel",
            needs: Needs::Pages,
        },
        Added {
            key: "way-out",
            label: "Way out on the map",
            what: "Turn on Way out to mark known exits with green doors.",
            when: "Map panel",
            needs: Needs::Pages,
        },
        Added {
            key: "supplies",
            label: "Supplies on the map",
            what: "Show supplies still to pick up on the map with the Supplies switch, called Meat when you play as the raptor.",
            when: "Map panel",
            needs: Needs::Pages,
        },
        Added {
            key: "beyond",
            label: "Beyond the screen",
            what: "In a wider level view you can see dinosaurs and supplies beyond the original picture before the game brings them into play.",
            when: "Wider level view",
            needs: Needs::Picture,
        },
    ],
};
