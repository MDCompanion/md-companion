// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-weapon",
            label: "Weapon",
            what: "The weapon you hold, what it does and the seconds it still lasts, which the game never shows, for each player.",
            when: "In a round",
            needs: Needs::Panel("weapon"),
        },
        Added {
            key: "running-out",
            label: "Running out",
            what: "At three seconds or less, your time and its bar turn orange, so the weapon does not run out unnoticed.",
            when: "Timed weapons",
            needs: Needs::Pages,
        },
        Added {
            key: "keep-or-switch",
            label: "Keep or switch",
            what: "Compares your time after picking up the same weapon with a new one's, and marks when switching would leave you less.",
            when: "Timed weapons",
            needs: Needs::Pages,
        },
    ],
};
