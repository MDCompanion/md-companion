// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "The whole world as you explore it, unseen land dark, with you, a frame for the game's picture and the names of places you have reached.",
            when: "Walking",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "panel-hero",
            label: "Hero",
            what: "Your brother's vitality, bravery, luck, kindness, gold, hunger, tiredness and weapon, each with a line on what it means.",
            when: "Any time in play",
            needs: Needs::Panel("hero"),
        },
        Added {
            key: "panel-bag",
            label: "Bag",
            what: "Everything you carry and what each thing does, those you can use first and the weapon in your hand marked.",
            when: "Any time in play",
            needs: Needs::Panel("bag"),
        },
        Added {
            key: "pins",
            label: "Pins",
            what: "Pick a place you have found, and the map says which way it lies and how far off it is in a straight line.",
            when: "Outdoors",
            needs: Needs::Pages,
        },
        Added {
            key: "land",
            label: "The land from indoors",
            what: "Under a roof you can turn the map to the land outside, with you where you were last out.",
            when: "Indoors",
            needs: Needs::Pages,
        },
        Added {
            key: "commands",
            label: "Commands by a tap",
            what: "Take, Look, Talk and Give gold under the map, and Use or Draw in the bag, work the game's own menu. Your own input stops it.",
            when: "In play",
            needs: Needs::Pages,
        },
        Added {
            key: "warnings",
            label: "Red warnings",
            what: "On Hero, red warns of low vitality, great hunger or tiredness, your last life and kindness too low for wizards and priests.",
            when: "Hero",
            needs: Needs::Pages,
        },
        Added {
            key: "saves-left",
            label: "Fairy's rescues",
            what: "The Hero panel counts how many more times the fairy saves this brother, or says that the next death is the last.",
            when: "Hero",
            needs: Needs::Pages,
        },
        Added {
            key: "wake",
            label: "Where you wake",
            what: "When you are some way off, the map marks the spot where the fairy brings you back to if you fall.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "place-time",
            label: "Place and time",
            what: "Over the map stand the name of where you are and whether it is night, morning, midday or evening.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "from-tambry",
            label: "Way from Tambry",
            what: "In open country, once you have found Tambry, the line over the map can say which way from it you are.",
            when: "Open country",
            needs: Needs::Pages,
        },
        Added {
            key: "rings",
            label: "Stone ring names",
            what: "Stone rings you have reached are marked on the map with the names the game gives them as places to travel to.",
            when: "Outdoors",
            needs: Needs::Pages,
        },
        Added {
            key: "indoor-map",
            label: "Rooms and caves",
            what: "Under a roof the map shows the rooms and caves you have explored, with the caves drawn brighter so that they can be made out.",
            when: "Indoors",
            needs: Needs::Pages,
        },
        Added {
            key: "explored",
            label: "Map is kept",
            what: "What you have explored goes into your saved states, and a new game starts with a dark map.",
            when: "Saved states",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "A map you have moved stays for a minute and then follows you again; Back to me brings it back at once.",
            when: "Map",
            needs: Needs::Pages,
        },
    ],
};
