// SPDX-License-Identifier: GPL-3.0-only
//! What the Beasts panel does. It reads fixed places of the game's memory, so every entry is for a checked copy.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-beasts",
            label: "Beasts",
            what: "All four beasts' life and level, who is out or fallen, their strength where there is room, and your life, thunder, harm and continues.",
            when: "In a game",
            needs: Needs::VerifiedPanel("beasts"),
        },
        Added {
            key: "call",
            label: "Call a beast at once",
            what: "Tap a beast on the panel, or use its own button, to call it or send it away. The app works the game's choosing screen for you.",
            when: "Stages",
            needs: Needs::Verified,
        },
        Added {
            key: "find",
            label: "What a find would do",
            what: "While an opened find waits for you, see what it would change before you take it. It is dimmed when leaving it would cost you nothing.",
            when: "Opened finds",
            needs: Needs::Verified,
        },
        Added {
            key: "next-level",
            label: "Next beast level",
            what: "For each beast that can still grow, see what one more level would add to what it does and to its life.",
            when: "Beasts panel",
            needs: Needs::Verified,
        },
    ],
};
