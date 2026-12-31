// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-page",
            label: "Page",
            what: "The whole comic page with you on it, the ways on and your three items, and where there is room your health and continues.",
            when: "In play",
            needs: Needs::Panel("page"),
        },
        Added {
            key: "panel-moves",
            label: "Moves",
            what: "What the buttons do as the game's Control screen has dealt them, how items are used, and each move's cost in health.",
            when: "Any time",
            needs: Needs::Panel("moves"),
        },
        Added {
            key: "panel-health",
            label: "Health",
            what: "Your health and continues, and a list of what takes or gives health and how much.",
            when: "In play",
            needs: Needs::Panel("health"),
        },
        Added {
            key: "hints",
            label: "Hints",
            what: "The Page panel's Hints switch offers help at puzzle spots on the first page: a nudge first, then the answer if you ask again.",
            when: "First page",
            needs: Needs::Pages,
        },
        Added {
            key: "drawn-in",
            label: "Page drawn as you go",
            what: "Frames you have been in fill with the game's own art, which is kept for next time. The frames you leave are faded.",
            when: "In play",
            needs: Needs::Pages,
        },
        Added {
            key: "items",
            label: "Items marked",
            what: "Diamonds mark items, hollow for hidden ones in frames ahead, and a note can tell you of a hidden item in your own frame.",
            when: "In play",
            needs: Needs::Pages,
        },
        Added {
            key: "use-items",
            label: "Tap to use an item",
            what: "Tap one of the items on the Page panel to use it. Stand still, as the game asks.",
            when: "Six-button pad",
            needs: Needs::Pages,
        },
        Added {
            key: "low-health",
            label: "Low health",
            what: "The health bar on the Page and Health panels turns red when a fifth or less is left.",
            when: "In play",
            needs: Needs::Pages,
        },
    ],
};
