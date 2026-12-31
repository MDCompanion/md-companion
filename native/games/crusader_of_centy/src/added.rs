// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "The area you are in, drawn in the game's own art, with an arrow where you are and land not yet seen left dark.",
            when: "Playing",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "panel-next",
            label: "Next",
            what: "Read where the story goes on once you ask, and see how many Apples of Life and money bags you have found.",
            when: "Playing",
            needs: Needs::Panel("next"),
        },
        Added {
            key: "panel-partners",
            label: "Partners",
            what: "What each animal travelling with you does, and what your equipped pair does together once you have tried it.",
            when: "With animals",
            needs: Needs::Panel("partners"),
        },
        Added {
            key: "secrets",
            label: "Show secrets",
            what: "Mark on the map the Apples of Life, money bags, medals, other chests and animals still waiting where you are.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "way",
            label: "Show the way",
            what: "Ask for the next step and how to do it. Its name and place also stand under the map. It tells what is to come.",
            when: "Map, Next",
            needs: Needs::Pages,
        },
        Added {
            key: "pairs",
            label: "Show untried pairs",
            what: "See what a pair of animals does before you have ever used it, instead of Not tried yet.",
            when: "Partners",
            needs: Needs::Pages,
        },
        Added {
            key: "swap",
            label: "Compare a swap",
            what: "Point at an animal in the game's animal menu to see the pair it would make in place of each partner.",
            when: "Animal menu",
            needs: Needs::Pages,
        },
        Added {
            key: "way-mark",
            label: "The way on the map",
            what: "With the way shown, the map marks in green the exit to take or the place itself, where it can, even on land not seen.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "exits",
            label: "Exits by name",
            what: "White dots mark the exits you have seen and name where they lead. A dot with no name leads to another part of this area.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "world-names",
            label: "World map names",
            what: "On the world map, the places whose land you have seen are marked by name.",
            when: "World map",
            needs: Needs::Pages,
        },
        Added {
            key: "side-tasks",
            label: "Also worth doing",
            what: "With the way shown, Next also points out side tasks once they are open, such as a medal or the Holy Sword.",
            when: "Next",
            needs: Needs::Pages,
        },
        Added {
            key: "doors",
            label: "Guardians left",
            what: "With the way shown, Next counts the last guardians you have beaten and names those still to face.",
            when: "Near the end",
            needs: Needs::Pages,
        },
        Added {
            key: "tried",
            label: "Pairs you tried",
            what: "Partners can list other pairs you have carried in play, until you load a state, rewind or close the game.",
            when: "Partners",
            needs: Needs::Pages,
        },
        Added {
            key: "explored",
            label: "Explored land kept",
            what: "The land you have seen is remembered for each hero by name, so the map stays filled in when you play again.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "Four seconds after you stop looking around, the map follows you again and keeps your zoom.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "folded",
            label: "Long areas in rows",
            what: "Long or tall areas can be cut into rows or columns, so that they are drawn larger.",
            when: "Map",
            needs: Needs::Pages,
        },
    ],
};
