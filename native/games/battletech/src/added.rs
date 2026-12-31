// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "opening",
            label: "Larger opening",
            what: "With View on Fill, the opening's tank scenes grow up to the full width; then the picture goes back to its usual size.",
            when: "Tank scenes",
            needs: Needs::Picture,
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The whole mission map: buildings, targets still standing, enemies, pick-ups, your mech and a frame round the game's screen. Before a mission, a line says so.",
            when: "In a mission",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "panel-mech",
            label: "Mech",
            what: "Damage, heat, weapon rounds, lives, your hit ratio and the game's counts of enemy mechs, other enemies and buildings.",
            when: "In a mission",
            needs: Needs::VerifiedPanel("mech"),
        },
        Added {
            key: "panel-missions",
            label: "Missions",
            what: "The mission's objectives in order, the finished ones ticked and the one to do now picked out.",
            when: "In a mission",
            needs: Needs::VerifiedPanel("missions"),
        },
        Added {
            key: "radar",
            label: "Mission map or radar",
            what: "Switch the Map panel between the mission map and a radar in the manner of the one on the game's pause screen.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "map-key",
            label: "Map key",
            what: "Show what the colours and marks on the map or radar stand for, at the cost of a little room.",
            when: "Map, in a mission",
            needs: Needs::Verified,
        },
        Added {
            key: "weapons",
            label: "Compare weapons",
            what: "While the game's weapon screen is up, Mech lists all nine choices with rounds and reach, marks your three and warns of overcharging.",
            when: "Choosing weapons",
            needs: Needs::Verified,
        },
        Added {
            key: "targets",
            label: "Where to strike",
            what: "The map numbers targets by objective and dims later ones; the radar rings current ones or points to one out of range.",
            when: "Map, in a mission",
            needs: Needs::Verified,
        },
        Added {
            key: "warnings",
            label: "Mech warnings",
            what: "Damage and heat turn amber at half and red at three quarters, a lost weapon shows red and lives amber at one or fewer.",
            when: "Mech, in a mission",
            needs: Needs::Verified,
        },
        Added {
            key: "counts",
            label: "Objective counts",
            what: "Missions shows counts such as radar jammers destroyed or bomb parts collected, and the seconds left on a timed objective while it is current.",
            when: "Missions",
            needs: Needs::Verified,
        },
        Added {
            key: "tally",
            label: "Enemies and targets",
            what: "A line above the mission map counts enemies, buildings and targets, with losses; above the radar, enemies, pick-ups and targets.",
            when: "Map, in a mission",
            needs: Needs::Verified,
        },
        Added {
            key: "destroyed",
            label: "What you destroyed",
            what: "The mission map leaves a dark cross where a structure fell and puts a grey one on a wrecked vehicle or turret.",
            when: "Map, in a mission",
            needs: Needs::Verified,
        },
    ],
};
