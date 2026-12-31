// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-map",
            label: "Map",
            what: "The whole stage in the game's own tiles, with you as a red dot, the original picture framed in white and a count of the hostages left.",
            when: "Stages",
            needs: Needs::Panel("map"),
        },
        Added {
            key: "hostages",
            label: "Hostage locations",
            what: "Numbers each hostage left on the map and lists what each gives, in green if not just points. Your choice is remembered.",
            when: "Map",
            needs: Needs::Pages,
        },
        Added {
            key: "hidden-lives",
            label: "Hidden extra lives",
            what: "With locations shown, a question mark stands where a hidden extra life still waits, and the list says what it gives.",
            when: "Locations shown",
            needs: Needs::Pages,
        },
        Added {
            key: "nearest-left",
            label: "Nearest on your left",
            what: "With locations shown, the panel names the nearest hostage on your left and circles that mark in white.",
            when: "Locations shown",
            needs: Needs::Pages,
        },
        Added {
            key: "rows",
            label: "Long stages in rows",
            what: "A long, low stage can be cut into rows, read like lines of text, so that all of it shows at once. Your row is the bright one.",
            when: "Long stages",
            needs: Needs::Pages,
        },
        Added {
            key: "map-return",
            label: "Map follows you",
            what: "After you zoom or move the map, it follows you again four seconds after your last touch and keeps your zoom.",
            when: "Map",
            needs: Needs::Pages,
        },
    ],
};
