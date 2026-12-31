// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-level",
            label: "Level",
            what: "The whole level at once, your human marked and the game's screen framed, with the time, your tribe and large action buttons.",
            when: "In levels",
            needs: Needs::VerifiedPanel("level"),
        },
        Added {
            key: "tap-human",
            label: "Tap to take over",
            what: "Tap a human anywhere on the level to take over that one, however far away it is.",
            when: "In levels",
            needs: Needs::Verified,
        },
        Added {
            key: "goal",
            label: "What ends the level",
            what: "A line says what ends the level, and Goal signs mark where to go or what to get.",
            when: "In levels",
            needs: Needs::Verified,
        },
        Added {
            key: "jump",
            label: "Jump landings",
            what: "Aiming a jump, the panel comes closer and shows where all sixteen lengths land on level ground. Tap a spot or a bar to jump.",
            when: "Aiming a jump",
            needs: Needs::Verified,
        },
        Added {
            key: "throw",
            label: "Throw by tapping",
            what: "Aiming a throw, tap how high and then one of four strengths. The app holds the button for just that long.",
            when: "Aiming a throw",
            needs: Needs::Verified,
        },
        Added {
            key: "can-do",
            label: "What works here",
            what: "An action your human cannot do where it stands is dark, and a tap on it can tell you why.",
            when: "In levels",
            needs: Needs::Verified,
        },
        Added {
            key: "plates",
            label: "Humans for a plate",
            what: "A sign over a plate that opens a door says how many must stand on it, when it takes more than one.",
            when: "Levels with plates",
            needs: Needs::Verified,
        },
        Added {
            key: "warnings",
            label: "Warnings",
            what: "Figures turn orange under 30 seconds, with fewer humans than the level needs, or with nobody left in reserve.",
            when: "In levels",
            needs: Needs::Verified,
        },
        Added {
            key: "doctor",
            label: "Witch doctor's bag",
            what: "With the witch doctor chosen, the buttons count how many of each thing are still left to make.",
            when: "Witch doctor",
            needs: Needs::Verified,
        },
    ],
};
