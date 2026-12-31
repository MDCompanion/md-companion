// SPDX-License-Identifier: GPL-3.0-only
//! What the pages do by themselves.

use shared::added::{Added, Needs, Reviewed};

pub static ADDED: Reviewed = Reviewed {
    all: true,
    list: &[
        Added {
            key: "panel-weapons",
            label: "Weapons",
            what: "Once you have a weapon, see what each one does alongside health, power and flight gauges, plus bike health in stages with a bike.",
            when: "In stages",
            needs: Needs::Panel("weapons"),
        },
        Added {
            key: "low-gauges",
            label: "Low gauges",
            what: "On the Weapons panel, each bar and its percentage turn orange when the reading drops below 25%.",
            when: "In stages",
            needs: Needs::Pages,
        },
        Added {
            key: "low-flight",
            label: "Landing reminder",
            what: "When you are outside the bike or dock and Flight drops below 25%, the Weapons panel can remind you to land to cool the booster.",
            when: "Low flight",
            needs: Needs::Pages,
        },
        Added {
            key: "selected",
            label: "Selected weapon",
            what: "Your chosen weapon is highlighted and its name and status stay above the list as you scroll, even while switching or offline.",
            when: "In stages",
            needs: Needs::Pages,
        },
        Added {
            key: "weapon-power",
            label: "What your power buys",
            what: "The Weapons panel shows charge or power requirements, counting shots or estimating seconds of use where applicable.",
            when: "In stages",
            needs: Needs::Pages,
        },
        Added {
            key: "shield-restart",
            label: "Shield restart warning",
            what: "The selected weapon line warns when the shield is still running but you lack the power to start it again.",
            when: "Shield active",
            needs: Needs::Pages,
        },
        Added {
            key: "switching",
            label: "Weapon switching",
            what: "The Weapons panel can point you to the bike or dock to switch weapons, or remind you that light restores power.",
            when: "In stages",
            needs: Needs::Pages,
        },
        Added {
            key: "next-weapon",
            label: "Next weapon with power",
            what: "When your chosen weapon lacks power, the Weapons page can name the next one you own that has enough.",
            when: "Low power",
            needs: Needs::Pages,
        },
        Added {
            key: "finds",
            label: "What lies here",
            what: "The Weapons panel can list up to three nearby repair docks, single-use repairs or uncollected weapons and show where they are.",
            when: "In stages",
            needs: Needs::Pages,
        },
        Added {
            key: "range-note",
            label: "Widescreen range reminder",
            what: "While waiting for a stage, the Weapons panel explains that seeing enemies beyond the original view does not extend your range.",
            when: "Waiting for stage",
            needs: Needs::Pages,
        },
    ],
};
