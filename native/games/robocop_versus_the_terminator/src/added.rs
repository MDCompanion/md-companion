// SPDX-License-Identifier: GPL-3.0-only
//! What the Weapons page is good for, and what it does by itself.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-weapons",
            label: "Weapons",
            what: "Check your health, your lives and the two guns you carry at a glance, as you play.",
            when: "In levels",
            needs: Needs::Panel("weapons"),
        },
        Added {
            key: "all-guns",
            label: "All eight guns",
            what: "List every gun with its hit, shots a second and damage a second, your own two marked, or go back to your two.",
            when: "Weapons",
            needs: Needs::Pages,
        },
        Added {
            key: "compare",
            label: "Gun in view",
            what: "When a gun lies in the console's own picture, its damage a second is set against your spare's: green is more, red is less.",
            when: "Near a gun",
            needs: Needs::Pages,
        },
        Added {
            key: "replaces",
            label: "Which gun you lose",
            what: "A new gun replaces your spare. With three different guns and one in the console's own picture, it also says which it replaces after you change guns.",
            when: "In levels",
            needs: Needs::Pages,
        },
        Added {
            key: "figures",
            label: "Gun figures",
            what: "See what each of your guns does, what one hit takes, and the shots and damage a second it manages with fire held.",
            when: "Weapons",
            needs: Needs::Pages,
        },
        Added {
            key: "low-health",
            label: "Low health",
            what: "Your health figure and bar turn red when a quarter or less is left.",
            when: "Low health",
            needs: Needs::Pages,
        },
        Added {
            key: "tips",
            label: "Gun tips",
            what: "Reminders that a lost life takes the gun in hand and, with no gun in the console's own picture, that each new press of fire shoots at once.",
            when: "In levels",
            needs: Needs::Pages,
        },
    ],
};
