// SPDX-License-Identifier: GPL-3.0-only
//! What the Status panel adds during a fight.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "Track each active fighter separately once the panel recognises their portrait and spare lives on screen.",
            when: "In a fight",
            needs: Needs::Panel("status"),
        },
        Added {
            key: "health",
            label: "Fighter health",
            what: "See how much health you have left out of 112, with a bar that turns red at a quarter or less.",
            when: "Status",
            needs: Needs::Pages,
        },
        Added {
            key: "spares",
            label: "Spare lives",
            what: "Check how many lives you have in reserve, excluding the one in play.",
            when: "Status",
            needs: Needs::Pages,
        },
        Added {
            key: "life-target",
            label: "Next life score",
            what: "See the score that earns another life when the game has a target ahead of your current score.",
            when: "Status",
            needs: Needs::Pages,
        },
        Added {
            key: "life-gap",
            label: "Points to next life",
            what: "When the next life target and your score are available, the panel shows how many more points you need if there's room.",
            when: "Status",
            needs: Needs::Pages,
        },
        Added {
            key: "credits",
            label: "Shared credits",
            what: "With a fighter on the panel, see how many credits the players share when the count is 0 to 9.",
            when: "Status",
            needs: Needs::Pages,
        },
        Added {
            key: "game-look",
            label: "The game's lettering",
            what: "With Theme on Game, the second screen wears the game's own letters and colours once a fight has shown them.",
            when: "Status",
            needs: Needs::Pages,
        },
    ],
};
