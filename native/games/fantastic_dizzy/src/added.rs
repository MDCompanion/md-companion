// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves. They read fixed places in memory without a test of the copy, so every entry asks for a
//! verified one.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "A map in the game's own art of the area Dizzy is in, with a ring where Dizzy stands.",
            when: "Adventure",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "panel-dizzy",
            label: "Dizzy",
            what: "Lives, stars still to find, the damage or air bar and pictures of what Dizzy carries, in the order of the pack.",
            when: "Adventure",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "help",
            label: "Item help",
            what: "Choose Off, Hints for a gentle clue on the item Dizzy would use, or Full for answers at once, errands and map marks.",
            when: "Dizzy panel",
            needs: Needs::Verified,
        },
        Added {
            key: "clues",
            label: "Clues in steps",
            what: "Tap a carried item for a question about it. Ask again for a stronger clue, and once more for the answer.",
            when: "Items carried",
            needs: Needs::Verified,
        },
        Added {
            key: "errand",
            label: "Next step",
            what: "The panel says what to do next, and which way to go when the item Dizzy would use belongs in this area.",
            when: "Full help",
            needs: Needs::Verified,
        },
        Added {
            key: "quests",
            label: "Quest items",
            what: "A list of the items that can be had now, where each one lies or that you carry it, and where it is used.",
            when: "Full help",
            needs: Needs::Verified,
        },
        Added {
            key: "marks",
            label: "Map marks",
            what: "The map marks where carried items are used, the items lying in Dizzy's area and its stars, and names the items.",
            when: "Full help",
            needs: Needs::Verified,
        },
        Added {
            key: "finds",
            label: "Finds",
            what: "Lists items you put down and stars you saw and left. Tap one to see the spot on the map.",
            when: "Adventure",
            needs: Needs::Verified,
        },
        Added {
            key: "danger",
            label: "Danger and low air",
            what: "The bar turns red and warns you at three quarters of the damage Dizzy can take, or with a quarter of the air left.",
            when: "Damage, under water",
            needs: Needs::Verified,
        },
        Added {
            key: "in-use",
            label: "Item in use",
            what: "Marks the item that Dizzy would use, and says while the pack is still sliding.",
            when: "Items carried",
            needs: Needs::Verified,
        },
        Added {
            key: "places",
            label: "Places seen",
            what: "Pick any area you have seen to look round its map from afar, then return to Dizzy.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "strip",
            label: "Whole long area",
            what: "Where there is room, a strip above the map shows all of a long area. Touch it to look there.",
            when: "Long areas",
            needs: Needs::Verified,
        },
        Added {
            key: "fog",
            label: "Fog",
            what: "Keeps screens you have not seen dark on the map, and leaves what is there out of the full help's marks.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "practice",
            label: "Challenge tips",
            what: "While you practise a challenge, the panel names it and gives advice, and in the bubbles the air left.",
            when: "Practice",
            needs: Needs::Verified,
        },
        Added {
            key: "beside",
            label: "Bar beside the picture",
            what: "Where there is room, shows stars left, the item in use and lives, and before play how to reach challenge practice.",
            when: "Room at the side",
            needs: Needs::Verified,
        },
    ],
};
