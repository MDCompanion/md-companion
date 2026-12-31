// SPDX-License-Identifier: GPL-3.0-only

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-controls",
            label: "Controls",
            what: "Look up the controls for driving and on foot, including where to check missiles and how to change weapons.",
            when: "Any time",
            needs: Needs::Panel("controls"),
        },
        Added {
            key: "card",
            label: "Control card",
            what: "The card for driving or on foot comes up with the stage, and a button shows the other one.",
            when: "Controls",
            needs: Needs::Pages,
        },
        Added {
            key: "button-labels",
            label: "Button labels",
            what: "The cards name your own buttons; on foot they also follow the layout set in the game, while driving names the game's default.",
            when: "Controls",
            needs: Needs::Pages,
        },
        Added {
            key: "game-look",
            label: "The game's lettering",
            what: "With Theme set to Game, the second screen has the driving dashboard's colours and the game's own letters, once you have driven.",
            when: "Second screen",
            needs: Needs::Pages,
        },
    ],
};
