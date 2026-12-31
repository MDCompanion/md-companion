// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-status",
            label: "Status",
            what: "The level, health, lives, apples, gems and continues, with health, lives or apples in red when you are nearly out.",
            when: "In levels",
            needs: Needs::Panel("status"),
        },
        Added {
            key: "panel-map",
            label: "Map",
            what: "The level in the game's own art: you circled, apples, gems, hearts, pots and the pedlar still there, and a flag where a lost life starts.",
            when: "Levels on foot",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "panel-foes",
            label: "Foes",
            what: "See who is near, with their pictures, and how many sword hits or apples each one takes.",
            when: "In levels",
            needs: Needs::Panel("foes"),
        },
        Added {
            key: "panel-guardian",
            label: "Guardian",
            what: "The guardian's name and the hits or apples still needed to win, as a large figure and a row of marks.",
            when: "Guardian fights",
            needs: Needs::Panel("guardian"),
        },
        Added {
            key: "panel-pedlar",
            label: "Pedlar",
            what: "Your gems beside the pedlar's prices for a life and a wish, your Genie bonus tries and how often each bonus comes.",
            when: "Levels, Genie bonus",
            needs: Needs::Panel("pedlar"),
        },
        Added {
            key: "secrets",
            label: "Show secrets",
            what: "Add extra lives, Genie and Abu tokens, flutes and other easily missed finds, places that make hidden things appear, and the level's end.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "whole-map",
            label: "Whole map",
            what: "Switch between the level round you and all of it, long levels folded into rows, for this session.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "how",
            label: "Show how",
            what: "The Guardian panel adds how to beat the one you face, and warns that a second fight follows Jafar.",
            when: "Guardian fights",
            needs: Needs::Pages,
        },
        Added {
            key: "stall",
            label: "Before you buy",
            what: "At the stall, shows the lives or continues you would have, the gems left over or still short, and how to buy.",
            when: "Pedlar's stall",
            needs: Needs::Pages,
        },
        Added {
            key: "advice",
            label: "Life or continue",
            what: "At the stall, says how many more gems a life needs, or weighs buying against the lives a continue brings.",
            when: "Pedlar's stall",
            needs: Needs::Pages,
        },
        Added {
            key: "foe-tips",
            label: "Foe warnings",
            what: "The Foes panel notes who may parry, burst or cannot be hurt, and which thrown knives your sword sends back.",
            when: "Foes near",
            needs: Needs::Pages,
        },
        Added {
            key: "forward",
            label: "Panels come forward",
            what: "Guardian can come forward while a guardian is awake, and Pedlar during the Genie's bonus.",
            when: "Fights, Genie bonus",
            needs: Needs::Pages,
        },
        Added {
            key: "left",
            label: "Left to find",
            what: "Above the map, counts the gems and apples still in the level, and any flutes or scarab halves.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "Four seconds after you stop looking round the near view, the map goes back to you and keeps its zoom.",
            when: "Map",
            needs: Needs::Pages,
        },
    ],
};
