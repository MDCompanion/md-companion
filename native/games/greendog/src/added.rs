// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "See whether Greendog's normal throws allow one, two or three discs at once during a stage.",
            when: "Stages",
            needs: Needs::Panel("status"),
        },
        Added {
            key: "next-disc",
            label: "Next disc",
            what: "Below three discs, the Status panel counts the points left to your next one, with a bar that fills.",
            when: "Below three discs",
            needs: Needs::Pages,
        },
        Added {
            key: "blocked",
            label: "Throws blocked",
            what: "The Status panel warns that throws are blocked while the damage bar flashes.",
            when: "Damage bar flashing",
            needs: Needs::Pages,
        },
        Added {
            key: "in-flight",
            label: "Discs in flight",
            what: "The Status panel counts your discs in the air and marks when they have reached your limit.",
            when: "Stages",
            needs: Needs::Pages,
        },
    ],
};
