// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-table",
            label: "Table",
            what: "The whole table in the game's own art, with your ball and the creatures where they are now.",
            when: "Playing",
            needs: Needs::Panel("table"),
        },
        Added {
            key: "multiplier",
            label: "Point multiplier",
            what: "The page shows how many times your points count.",
            when: "Playing",
            needs: Needs::Pages,
        },
        Added {
            key: "extra-ball",
            label: "Extra balls",
            what: "See the score for the next extra ball.",
            when: "Playing",
            needs: Needs::Pages,
        },
        Added {
            key: "bonus-ball",
            label: "Bonus ball count",
            what: "The page says which of the three bonus balls you are on.",
            when: "Level 7 bonus stage",
            needs: Needs::Pages,
        },
        Added {
            key: "forward",
            label: "Panel comes forward",
            what: "The Table page can come forward when a ball is in play or a bonus stage is up.",
            when: "Play, bonus stages",
            needs: Needs::Pages,
        },
    ],
};
