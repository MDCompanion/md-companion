// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-notes",
            label: "Notes and map",
            what: "The note goal of the world you are in, with a map of the part you are playing and where you stand in it.",
            when: "In a world",
            needs: Needs::Panel("notes"),
        },
        Added {
            key: "panel-rules",
            label: "How notes count",
            what: "The rules of notes and spells that are easy to miss in play, set out on one page.",
            when: "In a world",
            needs: Needs::Panel("rules"),
        },
        Added {
            key: "so-far",
            label: "Notes so far",
            what: "See while you play how many notes your score has earned in this world, one mark for each note the goal asks for.",
            when: "In a world",
            needs: Needs::Pages,
        },
        Added {
            key: "to-go",
            label: "Points still wanting",
            what: "Says how many more points this world needs, and turns to Ready for the world exit once you have enough notes.",
            when: "In a world",
            needs: Needs::Pages,
        },
        Added {
            key: "show",
            label: "Notes and doors",
            what: "Ask the map to mark blue notes, the bonus room, the world exit and which part each door leads to, with a key.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "hidden",
            label: "Hidden notes",
            what: "With Notes and doors on, the map marks notes not yet brought out and, where found nearby, what to beat, touch or stand on.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "stones",
            label: "Stepping stones",
            what: "The map draws the stones you can stand on as bars, and with Notes and doors on also the ones you cannot see yet.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "spells",
            label: "Spells left",
            what: "Says how many small spells your magic is good for, or how many big ones.",
            when: "In a world",
            needs: Needs::Pages,
        },
        Added {
            key: "goals",
            label: "Every world's goal",
            what: "Lists the notes each of the four worlds asks for at your difficulty, counted from the points won since the last world passed.",
            when: "How notes count",
            needs: Needs::Pages,
        },
        Added {
            key: "kept",
            label: "What you keep",
            what: "Tells that doors and lost dreams bring everything back and leave your points, while a continue sets them to 0.",
            when: "How notes count",
            needs: Needs::Pages,
        },
        Added {
            key: "blue",
            label: "What a blue note gives",
            what: "Tells what picking one up is worth: points towards your goal, a dream, hearts and a few seconds without harm.",
            when: "How notes count",
            needs: Needs::Pages,
        },
        Added {
            key: "blows",
            label: "Spells and the free blow",
            what: "Compares the big spell with the small one, and tells how to beat an enemy without using magic.",
            when: "How notes count",
            needs: Needs::Pages,
        },
        Added {
            key: "forward",
            label: "Panels come forward",
            what: "Notes and map can come forward while you are in a world.",
            when: "In a world",
            needs: Needs::Pages,
        },
        Added {
            key: "map-rows",
            label: "Long parts in rows",
            what: "A long, low part can be folded into rows so that all of it shows larger.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "After you look closer, the map goes back to following you once left alone for four seconds, and keeps your zoom.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "game-look",
            label: "The game's lettering",
            what: "With Theme set to Game, the second screen uses the hand-drawn letters of the story and title, and the figures of the status display.",
            when: "Second screen",
            needs: Needs::Pages,
        },
    ],
};
