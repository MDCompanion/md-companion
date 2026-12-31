// SPDX-License-Identifier: GPL-3.0-only

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "game-look",
            label: "The game's lettering",
            what: "With Theme on Game, the second screen wears the letters of the fighters' names and the colours of the bar over a fight, once a fight has shown them.",
            when: "Moves",
            needs: Needs::Pages,
        },
        Added {
            key: "panel-teleport",
            label: "Moves",
            what: "In fights, grey moves need more Inner Strength. A question mark flags unknown costs. Shadow's teleport guide shows before fights and with Move list off.",
            when: "During play",
            needs: Needs::Panel("teleport"),
        },
    ],
};
