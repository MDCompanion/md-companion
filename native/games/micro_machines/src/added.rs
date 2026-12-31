// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-race",
            label: "Race",
            what: "The whole track in the game's own art with the cars on it and the race in words; between races, how your challenge stands.",
            when: "Races, challenge",
            needs: Needs::Panel("race"),
        },
        Added {
            key: "places",
            label: "Every car's place",
            what: "Each car on the track is a disc in its colour with its race place on it; yours is bigger, with a white rim.",
            when: "Races",
            needs: Needs::Pages,
        },
        Added {
            key: "follow",
            label: "Follow your car",
            what: "Zoom in on the track and the view follows your car; after you drag away, it comes back a few seconds later.",
            when: "Races",
            needs: Needs::Pages,
        },
        Added {
            key: "way",
            label: "The way round",
            what: "Arrows on the road show which way the lap goes, and a chequered bar marks the start line.",
            when: "Races",
            needs: Needs::Pages,
        },
        Added {
            key: "order",
            label: "Running order",
            what: "The cars are listed in race order in their colours, with the drivers' names once the challenge has chosen them.",
            when: "Races",
            needs: Needs::Pages,
        },
        Added {
            key: "qualifying",
            label: "Your qualifying place",
            what: "A line in one fixed spot says whether you lead or are 2nd, 3rd or 4th, as the order changes.",
            when: "Qualifying race",
            needs: Needs::Pages,
        },
        Added {
            key: "laps",
            label: "Laps to go",
            what: "The laps you have left are counted, with a Final lap notice on the last one.",
            when: "Challenge races",
            needs: Needs::Pages,
        },
        Added {
            key: "points",
            label: "Head to head points",
            what: "Each of the two cars has its points, out of 8, beside its name.",
            when: "Head to head",
            needs: Needs::Pages,
        },
        Added {
            key: "rival-out",
            label: "Next rival out",
            what: "How many more times you must come first or second before a rival is knocked out of the challenge.",
            when: "Challenge",
            needs: Needs::Pages,
        },
        Added {
            key: "bonus",
            label: "Next bonus race",
            what: "How many more wins bring the next bonus race, while there is still one to come.",
            when: "Challenge",
            needs: Needs::Pages,
        },
        Added {
            key: "drivers",
            label: "Who is left",
            what: "Once the rivals are chosen, the drivers are listed as in the race, still to come, or out.",
            when: "Between races",
            needs: Needs::Pages,
        },
        Added {
            key: "lives",
            label: "Lives",
            what: "Your lives left are shown during the challenge's races and between them.",
            when: "Challenge",
            needs: Needs::Pages,
        },
        Added {
            key: "race-title",
            label: "Which race",
            what: "The race's number and name, or what you must do in the qualifying, last or bonus race.",
            when: "Challenge",
            needs: Needs::Pages,
        },
    ],
};
