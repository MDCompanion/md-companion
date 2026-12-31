// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "Your stage and phase, health, red at the last bar, spare lives, time and score.",
            when: "In a stage",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The part of the stage you are in, in its own colours, with a ring for Hiryu and a box for the game's screen. A long, low part lies in rows.",
            when: "In a stage",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "panel-powers",
            label: "Power-ups",
            what: "Every pick-up in the game's own art, with what it would give you as things stand now.",
            when: "In a stage",
            needs: Needs::VerifiedPanel("powers"),
        },
        Added {
            key: "marks",
            label: "Finds and ways",
            what: "Mark and name the pick-ups still there, even those unseen until your sword strikes the place, and where the next part begins.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "how",
            label: "How to beat it",
            what: "Add a sentence on how to beat the guardian you are facing, on the Status and Map panels.",
            when: "Guardian fights",
            needs: Needs::Verified,
        },
        Added {
            key: "whole-map",
            label: "Whole map",
            what: "Where the map opens close on Hiryu, switch to see all of the part at once, until you reach the next one.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "guardian",
            label: "Guardian hits left",
            what: "With a guardian on the screen, Status and Map name it and count the blows it still stands, each fighter of a team by itself.",
            when: "Guardian fights",
            needs: Needs::Verified,
        },
        Added {
            key: "worth",
            label: "Pick-up warnings",
            what: "Gains are in green. Plain words warn when a pick-up would give only points or nothing, such as a second robot when health is low.",
            when: "Power-ups",
            needs: Needs::Verified,
        },
        Added {
            key: "counters",
            label: "Sword and timers",
            what: "Sword reach, robots or panther time, the next extra life's score, and the long sword's blows left or else your health or safe time.",
            when: "Power-ups",
            needs: Needs::Verified,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "Four seconds after you stop looking around, the map goes back to Hiryu and keeps your zoom.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "game-look",
            label: "The game's lettering",
            what: "With Theme on Game, the second screen uses the status bar's orange capitals. After Options has shown, all letters are the game's until you close the game.",
            when: "Second screen",
            needs: Needs::Pages,
        },
    ],
};
