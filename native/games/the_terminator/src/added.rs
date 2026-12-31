// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "Find your way through a stage: its ground on every floor in the game's own art, you as a red dot, and a frame round what the game's screen shows.",
            when: "Stages, paused too",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "goal",
            label: "Show the goal",
            what: "Choose to see what the stage wants next: a line names it, a green mark shows where, and an arrow at the map's side points to it when far off.",
            when: "Stages",
            needs: Needs::Pages,
        },
        Added {
            key: "pickups",
            label: "Pick-ups marked",
            what: "With the goal shown, the map also marks energy lying ready, and in the first stage where a gun and grenades can still be had.",
            when: "With the goal shown",
            needs: Needs::Pages,
        },
        Added {
            key: "whole-stage",
            label: "Whole stage at once",
            what: "On a long stage, a strip above the map shows all of it, with your place and the screen's frame.",
            when: "Long stages",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "Drag or pinch to look elsewhere; four seconds after you stop, the map follows you again and keeps your zoom.",
            when: "Stages",
            needs: Needs::Pages,
        },
    ],
};
