// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-level",
            label: "Level",
            what: "See the whole level as the ground changes, with a white frame around the part on screen.",
            when: "Levels",
            needs: Needs::VerifiedPanel("level"),
        },
        Added {
            key: "look-around",
            label: "Look around",
            what: "Tap the map on the Level panel, or slide a finger along it, and the game's picture moves to look there.",
            when: "Levels",
            needs: Needs::Verified,
        },
        Added {
            key: "pick-skill",
            label: "Pick a skill",
            what: "Each skill in the level has a large named button on the Level panel. Tap one to select it in the game.",
            when: "Levels",
            needs: Needs::Verified,
        },
        Added {
            key: "jobs-left",
            label: "Skills left",
            what: "Each skill button on the Level panel shows how many uses are left. The selected skill stays yellow even at zero.",
            when: "Levels",
            needs: Needs::Verified,
        },
        Added {
            key: "skill-help",
            label: "What a skill does",
            what: "A line under the map says what the selected skill does, or what to touch while a shot is aimed or the fan is out.",
            when: "Levels",
            needs: Needs::Verified,
        },
        Added {
            key: "level-buttons",
            label: "Pause, Fast and Fan",
            what: "Buttons on the Level panel pause or resume, turn fast forward on or off and take out the fan. Each lights up while on.",
            when: "Levels",
            needs: Needs::Verified,
        },
        Added {
            key: "lemming-colours",
            label: "Lemmings on the map",
            what: "Every lemming in the level is drawn on the map with a dark edge, so it shows up against any ground.",
            when: "Levels",
            needs: Needs::Verified,
        },
        Added {
            key: "doors",
            label: "Entrances and exits",
            what: "The map puts In and Exit signs on the ways in and out. The In signs go once the last lemming is out.",
            when: "Levels",
            needs: Needs::Verified,
        },
        Added {
            key: "shots",
            label: "Things in flight",
            what: "The map shows spears and arrows with tails, thrown stones, mortar shells and a roper's line, dotted while it flies.",
            when: "While in flight",
            needs: Needs::Verified,
        },
        Added {
            key: "rescue-target",
            label: "Lemming count",
            what: "The Level panel counts the lemmings out, still coming and saved. Saved turns green once the first one is home.",
            when: "Levels",
            needs: Needs::Verified,
        },
        Added {
            key: "time-left",
            label: "Time left",
            what: "The clock on the Level panel turns orange when less than 30 seconds remain.",
            when: "Levels",
            needs: Needs::Verified,
        },
    ],
};
