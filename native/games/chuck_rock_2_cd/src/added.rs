// SPDX-License-Identifier: GPL-3.0-only

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "opening-slope",
            label: "Stage 1-1 scenery",
            what: "A wider picture can show more ground and clouds in this stage only. Creatures and moving platforms may appear later than the scenery.",
            when: "Wider picture",
            needs: Needs::Picture,
        },
        Added {
            key: "panel-status",
            label: "Status",
            what: "The score, lives and bottle enlarged, or a pause notice for the score. What a second screen shows leaves the picture.",
            when: "During play",
            needs: Needs::Panel("status"),
        },
        Added {
            key: "game-look",
            label: "The game's lettering",
            what: "With Theme set to Game, the second screen uses the stone letters and colours read from a stage card.",
            when: "After stage card",
            needs: Needs::Pages,
        },
    ],
};
