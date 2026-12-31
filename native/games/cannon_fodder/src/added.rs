// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. The page reads fixed places of work RAM and of the cartridge and does not test the
//! copy, so every entry asks for a verified one.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "The whole phase as it is now: your squad, grenades, rockets, what is left and your aims in words. Show marks adds enemies, hostages and buildings.",
            when: "In a phase",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "marks",
            label: "Show marks",
            what: "A button on the Map adds enemies, hostages, civilians, buildings to blow up, crates, the tent and prizes. Off until you press it, and remembered.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "lead",
            label: "Lead from the map",
            what: "Tap the map to send the squad there. Within the game's view, a tap can also shoot an enemy, board a vehicle or throw at a building.",
            when: "In a phase",
            needs: Needs::Verified,
        },
        Added {
            key: "throw",
            label: "Throw from the panel",
            what: "Tap the grenade or rocket count, then a place on the map in the game's view, and the squad throws it there.",
            when: "In a phase",
            needs: Needs::Verified,
        },
        Added {
            key: "frame",
            label: "Where you are looking",
            what: "A white frame on the map shows the part of the phase that the game's picture shows.",
            when: "In a phase",
            needs: Needs::Verified,
        },
        Added {
            key: "leader",
            label: "Leader underlined",
            what: "The man your squad follows is underlined on the map, even in a tight group.",
            when: "On foot",
            needs: Needs::Verified,
        },
        Added {
            key: "who",
            label: "Who is who",
            what: "With Show marks on, enemies, civilians and hostages each have a colour of their own beside your men, and buildings, crates, the tent and prizes have signs.",
            when: "In a phase",
            needs: Needs::Verified,
        },
        Added {
            key: "vehicles",
            label: "Vehicles named",
            what: "Jeeps, tanks, guns and helicopters are named on the map in yellow; with Show marks on, the enemy's too, in red.",
            when: "Phases with vehicles",
            needs: Needs::Verified,
        },
    ],
};
