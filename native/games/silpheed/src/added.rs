// SPDX-License-Identifier: GPL-3.0-only
//! What the three reference pages offer. Their advice is fixed text; the button names follow Controls, and the lettering and colours come
//! from the game.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-flight",
            label: "Flight",
            what: "Help with flying your ship, from the first stage to fighting on after damage.",
            when: "Any time",
            needs: Needs::Panel("flight"),
        },
        Added {
            key: "panel-guns",
            label: "Main guns",
            what: "Help with arming the two main guns after the first stage.",
            when: "After Stage 1",
            needs: Needs::Panel("guns"),
        },
        Added {
            key: "panel-optional",
            label: "Optional weapon",
            what: "Help with choosing the extra weapon for a stage.",
            when: "Choosing weapons",
            needs: Needs::Panel("optional"),
        },
        Added {
            key: "game-look",
            label: "The game's lettering",
            what: "With Theme on Game, the second screen wears the game's own capitals and colours once flight has shown them.",
            when: "Any panel",
            needs: Needs::Pages,
        },
        Added {
            key: "damage",
            label: "Damage advice",
            what: "Learn what a hit can cost, such as speed or one gun, to look for a repair, and how to fight on with a single gun.",
            when: "Flight",
            needs: Needs::Pages,
        },
        Added {
            key: "gun-roles",
            label: "Main guns compared",
            what: "Forward fires straight ahead, Wide sweeps to its side, Phalanx covers a narrow arc ahead and Auto-aim picks a target as you fire.",
            when: "Main guns",
            needs: Needs::Pages,
        },
        Added {
            key: "optional-compare",
            label: "Extra weapons compared",
            what: "Graviton bomb stops shots from ahead, E.M. defence raises a barrier, Photon torpedo tracks enemies and Anti-matter bomb needs a direct hit.",
            when: "Optional weapon",
            needs: Needs::Pages,
        },
        Added {
            key: "energy",
            label: "Uses and recharging",
            what: "See how to read the weapon energy figure as a number of uses, and that destroying enemies recharges it.",
            when: "Optional weapon",
            needs: Needs::Pages,
        },
        Added {
            key: "pairing",
            label: "Loadout ideas",
            what: "Suggests Wide on the left, if offered, with Forward on the right, and an extra weapon for cover or for chasing targets.",
            when: "Main guns",
            needs: Needs::Pages,
        },
        Added {
            key: "choosing",
            label: "How to choose weapons",
            what: "Steps through choosing each weapon, leaving the extra slot empty and launching.",
            when: "Choosing weapons",
            needs: Needs::Pages,
        },
        Added {
            key: "last-pick",
            label: "Weapon not offered again",
            what: "Explains that the extra weapon you took last time may be unavailable for one stage.",
            when: "Optional weapon",
            needs: Needs::Pages,
        },
        Added {
            key: "controls",
            label: "Starting controls",
            what: "The default controls for firing both kinds of weapon, keeping the guns firing and pausing.",
            when: "Flight",
            needs: Needs::Pages,
        },
        Added {
            key: "stage-one",
            label: "First stage tip",
            what: "Your guns are fixed in Stage 1: shoot the carriers, then fly into the items they drop.",
            when: "Flight",
            needs: Needs::Pages,
        },
    ],
};
