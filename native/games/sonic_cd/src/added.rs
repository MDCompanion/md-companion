// SPDX-License-Identifier: GPL-3.0-only
//! Time travel, Progress and the wider picture in Palmtree Panic.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-travel",
            label: "Time travel",
            what: "See the zone, act and era, or your destination during a time warp.",
            when: "During play",
            needs: Needs::Panel("travel"),
        },
        Added {
            key: "panel-progress",
            label: "Progress",
            what: "Check your Time Stones and see how each past zone turned out, where you are and which zones lie ahead.",
            when: "During play",
            needs: Needs::Panel("progress"),
        },
        Added {
            key: "sign-time",
            label: "Time until travel",
            what: "Time travel shows where the sign leads and how long Sonic must keep his speed, in tenths of a second.",
            when: "Active sign",
            needs: Needs::Pages,
        },
        Added {
            key: "sign-hold",
            label: "Time sign warning",
            what: "The warning changes when slowing down would cost you the sign instead of just restarting the countdown.",
            when: "Sign countdown",
            needs: Needs::Pages,
        },
        Added {
            key: "future",
            label: "Good Future",
            what: "Time travel shows what has been done for the zone's Good Future and the result in Act 3.",
            when: "Main game",
            needs: Needs::Pages,
        },
        Added {
            key: "teleporter",
            label: "Robot teleporter",
            what: "In acts 1 and 2, Time travel tracks this act's teleporter until you have all seven Time Stones.",
            when: "Main game",
            needs: Needs::Pages,
        },
        Added {
            key: "projector",
            label: "Projector",
            what: "Time travel shows whether you broke the optional projector in acts 1 and 2 of the first six zones.",
            when: "Main game",
            needs: Needs::Pages,
        },
        Added {
            key: "chances",
            label: "Giant rings left",
            what: "Progress compares the number of missing Time Stones with the chances left to enter a special stage.",
            when: "Main game",
            needs: Needs::Pages,
        },
        Added {
            key: "time-attack",
            label: "Time Attack",
            what: "The panels flag that Good Futures and Time Stones do not count in this mode.",
            when: "Time Attack",
            needs: Needs::Pages,
        },
        Added {
            key: "clock",
            label: "Final minute",
            what: "Both panels show rings, lives and time, with the clock highlighted from nine minutes on.",
            when: "During an act",
            needs: Needs::Pages,
        },
        Added {
            key: "palmtree",
            label: "Palmtree Panic 1",
            what: "A wider picture can show extra scenery and some stationary rings in the Past, Present and both Futures of this act only.",
            when: "Wider picture",
            needs: Needs::Picture,
        },
        Added {
            key: "game-look",
            label: "The game's lettering",
            what: "The panels use the letters of the game's memory screen and the colours of its status display. Theme on Standard switches it off.",
            when: "From the first act",
            needs: Needs::Pages,
        },
    ],
};
