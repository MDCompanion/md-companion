// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "Each player's lives in reserve, filled weapon boxes, weapon in hand and bombs, and the continues left.",
            when: "In a stage",
            needs: Needs::Panel("status"),
        },
        Added {
            key: "panel-weapons",
            label: "Weapons",
            what: "Your hero's weapons together: what each does, the harm of a hit, and the harm a second close up and far off.",
            when: "In a stage",
            needs: Needs::Panel("weapons"),
        },
        Added {
            key: "panel-heroes",
            label: "Heroes",
            what: "All four heroes side by side: size, jumps and weapons, with each weapon's harm a second close up and far off.",
            when: "Any time",
            needs: Needs::Panel("heroes"),
        },
        Added {
            key: "panel-ways",
            label: "Ways",
            what: "Which choice leads to which stage and how each road ends, told only once you ask.",
            when: "Any time",
            needs: Needs::Panel("ways"),
        },
        Added {
            key: "show-ways",
            label: "Show the ways",
            what: "Shows or hides the stages and all six endings on the Ways panel. They start hidden, and your answer is remembered.",
            when: "Ways",
            needs: Needs::Pages,
        },
        Added {
            key: "case",
            label: "Weapon flying past",
            what: "While a weapon to pick up is on screen, its row turns green and says if it is new, only points or one more bomb.",
            when: "Weapon cases",
            needs: Needs::Pages,
        },
        Added {
            key: "guardian",
            label: "Guardian strength",
            what: "While a strong enemy is on screen, the Weapons panel shows the strength it has left, for up to three at once.",
            when: "Strong enemies",
            needs: Needs::Pages,
        },
        Added {
            key: "guardian-time",
            label: "Time to beat it",
            what: "With one strong enemy on screen, the panel estimates how many seconds of fire your weapon in hand needs from close up.",
            when: "Strong enemies",
            needs: Needs::Pages,
        },
        Added {
            key: "take-weapon",
            label: "Choose a weapon",
            what: "Player 1 can choose a weapon they have on the Weapons panel to take it in hand, even while firing.",
            when: "In a stage",
            needs: Needs::Pages,
        },
        Added {
            key: "two-players",
            label: "Two-player harm",
            what: "With two players the game makes weapons weaker, and the Weapons panel shows those lower figures.",
            when: "Two players",
            needs: Needs::Pages,
        },
        Added {
            key: "forward",
            label: "Panels come forward",
            what: "Heroes can come forward while a hero is being chosen, and Weapons while you play a stage.",
            when: "Choosing, stages",
            needs: Needs::Pages,
        },
        Added {
            key: "marked-heroes",
            label: "Heroes marked",
            what: "Heroes highlights those being chosen, or else yours, and colours a size or jump that differs from the usual.",
            when: "Heroes",
            needs: Needs::Pages,
        },
        Added {
            key: "here",
            label: "Where you are",
            what: "Once shown, the ways mark the part of the game you are in, and pale the roads your first choice closed.",
            when: "Ways, in a stage",
            needs: Needs::Pages,
        },
        Added {
            key: "player-one-shortcuts",
            label: "Player 1 shortcuts",
            what: "The app lets you slide with one press when grounded, change weapons even with Fire held, and aim and shoot with the right stick.",
            when: "In a stage",
            needs: Needs::Verified,
        },
    ],
};
