// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. The pages read fixed places in work RAM and have no test of their own for the copy,
//! so every entry asks for a verified one.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-fight",
            label: "Fight",
            what: "See from above where the players and foes stand, and how much strength each foe has left.",
            when: "In a stage",
            needs: Needs::VerifiedPanel("fight"),
        },
        Added {
            key: "panel-magic",
            label: "Magic",
            what: "See each player's magic books in large marks, and how many their hero can hold.",
            when: "In a stage",
            needs: Needs::VerifiedPanel("magic"),
        },
        Added {
            key: "panel-journey",
            label: "Journey",
            what: "See which of the seven stages you are in, each player's lives and life bars, and the continues left.",
            when: "In a stage",
            needs: Needs::VerifiedPanel("journey"),
        },
        Added {
            key: "full",
            label: "Full strength remembered",
            what: "A foe seen arriving shows what is left as a bar against its full strength, also after it has hidden for a moment.",
            when: "Fight",
            needs: Needs::Verified,
        },
        Added {
            key: "nearest",
            label: "Nearest foe first",
            what: "Up to five foes are listed from the one nearest the first player, with those in line counting as nearer.",
            when: "Fight",
            needs: Needs::Verified,
        },
        Added {
            key: "strong",
            label: "Strong foes stand out",
            what: "A foe that begins with 48 strength or more gets a taller row framed in gold and a gold mark, where its full strength is known.",
            when: "Fight",
            needs: Needs::Verified,
        },
        Added {
            key: "one-button-run",
            label: "One-button running",
            what: "With the Tweak on and a button chosen for Run, player 1 runs at once by holding it with left or right.",
            when: "In a stage",
            needs: Needs::Verified,
        },
    ],
};
