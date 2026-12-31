// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "See the planet you are on, your lives and score, and which weapons you hold, with the one in use picked out.",
            when: "In a game",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-weapons",
            label: "Weapons",
            what: "Compare your weapons side by side and where each one fires. One you have not found stays an unnamed, empty place.",
            when: "In a game",
            needs: Needs::VerifiedPanel("weapons"),
        },
        Added {
            key: "switches",
            label: "Weapon switching",
            what: "Status counts how many presses of the weapon switch bring up each other weapon you hold.",
            when: "Flying",
            needs: Needs::Verified,
        },
        Added {
            key: "loss",
            label: "What a death takes",
            what: "Status and Weapons say beforehand what a lost ship would take, Claws included, allowing for the Keep weapons Tweak.",
            when: "In a game",
            needs: Needs::Verified,
        },
        Added {
            key: "shield",
            label: "Shield hits",
            what: "Status shows how many hits your shield can still take, or that you have none.",
            when: "Flying",
            needs: Needs::Verified,
        },
        Added {
            key: "harm",
            label: "Harm per hit",
            what: "Weapons shows what one hit of each weapon you hold takes off an enemy, read from the game's own table.",
            when: "In a game",
            needs: Needs::Verified,
        },
        Added {
            key: "next-life",
            label: "Next extra life",
            what: "Status shows the score at which you get your next extra life.",
            when: "In a game",
            needs: Needs::Verified,
        },
    ],
};
