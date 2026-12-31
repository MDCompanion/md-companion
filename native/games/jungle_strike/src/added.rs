// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

/// The pages read the cartridge and work memory at fixed places with no test of their own, so every entry asks for a
/// verified copy.
pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-level",
            label: "Map",
            what: "The whole level round your helicopter, with mission targets, enemies, people, supplies and landing zones, with your fuel and ammunition above it.",
            when: "In a campaign",
            needs: Needs::VerifiedPanel("level"),
        },
        Added {
            key: "panel-status",
            label: "Status and missions",
            what: "Fuel, armour, load, lives, rounds and score, with each mission the game has shown you and how far you are with it.",
            when: "In a campaign",
            needs: Needs::VerifiedPanel("status"),
        },
        Added {
            key: "panel-weapons",
            label: "Weapons",
            what: "How many shots each of your weapons needs for each kind of armed enemy left, with the best one in green and the nearest enemy on top.",
            when: "In flight",
            needs: Needs::VerifiedPanel("weapons"),
        },
        Added {
            key: "panel-plan",
            label: "Plan",
            what: "Which mission to do first and why, what each one counts, and what loses the campaign. It names missions still to come.",
            when: "In flight",
            needs: Needs::VerifiedPanel("plan"),
        },
        Added {
            key: "panel-crew",
            label: "Crew",
            what: "The co-pilots and vehicles compared in figures, with who is missing, and the codes of the campaigns you have reached.",
            when: "Any time",
            needs: Needs::VerifiedPanel("crew"),
        },
        Added {
            key: "danger-zones",
            label: "Danger zones",
            what: "The map reddens zones where enemies hit harder and rings what ends them. Weapons warns you when the nearest enemy stands in one.",
            when: "Map, Weapons",
            needs: Needs::Verified,
        },
        Added {
            key: "fuel",
            label: "Fuel forecast",
            what: "How long your fuel lasts at least, and the flying time to a drum and a landing zone. When it gets low, a line leads to the drum.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "keep",
            label: "Do not shoot",
            what: "A red cross on the map marks what must not be shot.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "hits-left",
            label: "Hits you can take",
            what: "How many hits of the nearest enemy you last. The map's figures show it when they are few, in warning colours.",
            when: "Enemy near",
            needs: Needs::Verified,
        },
        Added {
            key: "low",
            label: "Low figures",
            what: "Fuel, armour and ammunition change colour when they run low, at the amounts the game itself uses.",
            when: "Map, Status",
            needs: Needs::Verified,
        },
        Added {
            key: "on-map",
            label: "Find a mission",
            what: "From a mission, you can have its targets ringed on the whole map.",
            when: "Status, Plan",
            needs: Needs::Verified,
        },
        Added {
            key: "briefing",
            label: "Mission details",
            what: "A mission opens to its briefing again, with the targets left and their armour.",
            when: "Status",
            needs: Needs::Verified,
        },
        Added {
            key: "mend",
            label: "Seats and repairs",
            what: "Plan says how many people are on board, how many fit, and what armour each one you land mends.",
            when: "Plan",
            needs: Needs::Verified,
        },
        Added {
            key: "one-line",
            label: "One thing at a time",
            what: "With the key closed, you can step through its lines and see one mission or kind of thing alone on the whole map.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "marks",
            label: "Marks on the map",
            what: "Tap a kind in the map's key to hide or show its marks. Your choice is kept.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "map-style",
            label: "Map style",
            what: "The map can be drawn in the game's own art or as simple squares of colour.",
            when: "Map",
            needs: Needs::Verified,
        },
        Added {
            key: "show-plan",
            label: "Show the plan",
            what: "The plan stays covered until you ask for it, as it tells what is to come.",
            when: "Plan",
            needs: Needs::Verified,
        },
        Added {
            key: "foe",
            label: "Enemy on top",
            what: "Tap an enemy in the list to keep its figures on top in place of the nearest one's.",
            when: "Weapons",
            needs: Needs::Verified,
        },
        Added {
            key: "zone-shots",
            label: "Figures in a zone",
            what: "The list of enemies can show the shots and hits as they are inside a danger zone.",
            when: "Weapons",
            needs: Needs::Verified,
        },
    ],
};
