// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "See the stage and view, your lives, score and Claws, and which weapons you hold, with the one in use picked out.",
            when: "In a game",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-weapons",
            label: "Weapons",
            what: "Compare your weapons side by side and where most of them fire. One you have not found stays an unnamed, empty place.",
            when: "In a game",
            needs: Needs::VerifiedPanel("weapons"),
        },
        Added {
            key: "panel-radar",
            label: "Core radar",
            what: "Find the cores you still have to destroy, placed around your ship on a radar of the whole stage.",
            when: "Top view",
            needs: Needs::VerifiedPanel("radar"),
        },
        Added {
            key: "loss",
            label: "What a death takes",
            what: "Weapons shows what you normally lose on death, including Claws, and names the Tweak that prevents the loss. With it on, the page says you keep them.",
            when: "In a game",
            needs: Needs::Verified,
        },
        Added {
            key: "cores-left",
            label: "Cores left",
            what: "Core radar counts the cores still to destroy in the stage.",
            when: "Top view",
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
