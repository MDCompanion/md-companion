// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

// The pages read fixed places in memory and have no test of the copy, so every entry asks for a verified one.
pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-vikings",
            label: "Vikings",
            what: "All three Vikings side by side, with their hearts, what each has in the bag, who you are playing and who is out.",
            when: "Levels",
            needs: Needs::VerifiedPanel("vikings"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The whole level in the game's own art, with where each of the three Vikings stands and the one you play highlighted.",
            when: "Levels",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "marks",
            label: "Keys, locks and exits",
            what: "Off until Show marks on the map is pressed: the exit, keys, locks and many switches where they start, keys and locks in their colours.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "switch",
            label: "Tap to switch",
            what: "Tap the card of another living Viking and the game switches to that one.",
            when: "Levels",
            needs: Needs::Verified,
        },
        Added {
            key: "key-names",
            label: "Key colours",
            what: "A Viking's card names the colour of each key in their bag: red, blue or yellow.",
            when: "Keys carried",
            needs: Needs::Verified,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "Four seconds after you stop looking around, the map goes back to the Viking you play and keeps your zoom.",
            when: "Map",
            needs: Needs::Verified,
        },
    ],
};
