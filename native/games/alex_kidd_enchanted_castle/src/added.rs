// SPDX-License-Identifier: GPL-3.0-only
use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "See the stage in the game's own art, including the whole castle. A red dot marks Alex and a white frame outlines the console view.",
            when: "In a stage",
            needs: Needs::VerifiedPanel("map"),
        },
        Added {
            key: "panel-hands",
            label: "Hands",
            what: "In a gambling house or a guardian match, see the hand your opponent reveals even if you keep the winning move hidden.",
            when: "Rock, paper, scissors",
            needs: Needs::VerifiedPanel("hands"),
        },
        Added {
            key: "prize",
            label: "Show the prize",
            what: "Map can show the prize behind 11 doors in stages 1, 2 and 7. The preview closes when you leave the door, load a save or rewind.",
            when: "At a prize door",
            needs: Needs::Verified,
        },
        Added {
            key: "hands-tell",
            label: "Show the winning hand",
            what: "The Hands panel predicts your opponent's move as the music plays and shows what beats it, even after the reveal. The app remembers your choice.",
            when: "Hands",
            needs: Needs::Verified,
        },
        Added {
            key: "music",
            label: "Music warning",
            what: "When you ask for the winning hand, the panel warns that ending the music early can change your opponent's move.",
            when: "Gambling houses",
            needs: Needs::Verified,
        },
        Added {
            key: "follow-scenes",
            label: "Automatic panel changes",
            what: "Hands can come forward for a match and Map can return when you resume the stage.",
            when: "Stages and matches",
            needs: Needs::Verified,
        },
        Added {
            key: "map-follow",
            label: "Follow Alex",
            what: "Pan or zoom to look around. After four seconds without moving the map, it follows Alex again.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "map-rows",
            label: "Long stages",
            what: "When you zoom out, the map can fold a long stage into rows to fit more of it on screen.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "scenery",
            label: "More of the stage",
            what: "In widescreen, see more ahead at the start and behind at the end. The tall cliff and castle keep the original view.",
            when: "Scrolling stages",
            needs: Needs::Verified,
        },
        Added {
            key: "objects",
            label: "Enemies and money bags",
            what: "The sides show enemies and items the game has already placed. On the way back, an enemy can reappear inside the left edge.",
            when: "Wide stages",
            needs: Needs::Verified,
        },
    ],
};
