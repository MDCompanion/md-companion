// SPDX-License-Identifier: GPL-3.0-only
//! What the Weapons panel, shortcuts and wider picture add to Alien Soldier.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-weapons",
            label: "Weapons",
            what: "See how much ammunition each of your four weapons has left as a bar and percentage, with the current weapon highlighted.",
            when: "In a stage",
            needs: Needs::Panel("weapons"),
        },
        Added {
            key: "low-ammo",
            label: "Low ammunition",
            what: "The Weapons panel marks ammunition below 25% in orange and shows Empty when a weapon runs out.",
            when: "In a stage",
            needs: Needs::Pages,
        },
        Added {
            key: "burns",
            label: "Burning dash",
            what: "Weapons shows your health and the amount needed for a burning dash, then lights up Dash burns at full health.",
            when: "In a stage",
            needs: Needs::Pages,
        },
        Added {
            key: "mode",
            label: "Current shot mode",
            what: "The Weapons panel shows whether you can move while shooting or stand still to aim.",
            when: "In a stage",
            needs: Needs::Pages,
        },
        Added {
            key: "boss",
            label: "Boss health",
            what: "The Weapons panel adds a bar and percentage while the boss has health left.",
            when: "Boss fights",
            needs: Needs::Pages,
        },
        Added {
            key: "dash",
            label: "Dash",
            what: "One press combines a direction and Jump to dash, using the way you face if you hold neither left nor right.",
            when: "In combat, wheel closed",
            needs: Needs::Pages,
        },
        Added {
            key: "counter",
            label: "Counter Force",
            what: "One press double-taps whichever button you chose for Shot in the game.",
            when: "In combat, wheel closed",
            needs: Needs::Pages,
        },
        Added {
            key: "switch",
            label: "Shoot moving or standing",
            what: "One press makes the game's button combination to switch between moving and standing still while shooting.",
            when: "In combat, wheel closed",
            needs: Needs::Pages,
        },
        Added {
            key: "wide-stages",
            label: "Extra room ahead",
            what: "With a wider view, the extra space starts ahead of you and opens up on both sides as you advance, with the status bar kept together.",
            when: "Stages 1 to 7",
            needs: Needs::Picture,
        },
    ],
};
