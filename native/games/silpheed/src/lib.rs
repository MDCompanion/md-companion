// SPDX-License-Identifier: GPL-3.0-only
//! Silpheed (Mega-CD, Europe). A reference for the pilot, independent of the ship's current equipment.

pub mod added;
mod look;

use mdengine::renderer::Renderer;
use mdpages::gamestyle::Source;
use mdpages::ui::{Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::facts::{self, Table};
use shared::pages::{button_names, Follows, Pages, Squares, THEME, UNASSIGNED};
use shared::{Module, View};

/// The disc mark (first 32 KiB and track starts) for MK-4423-50. Keep the original disc save id.
pub const DISC_MARK: &str = "6D78F9CDA271DBD575B1E2890CE00A34DBAC3C35";

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "cd-050de24a",
        title: "Silpheed",
        six_button: false,
        speed_steps: false,
        tall_table: false,
        button_names: Table(&[("Start", "Pause in flight")]),
        touch_names: Table(&[]),
        right_stick: Table(&[]),
        title_buttons: &[],
        buttons_help: Some("By default, <b>A</b> or <b>C</b> fires the main guns and <b>B</b> fires the optional weapon. While choosing weapons, <b>Start</b> clears the optional slot, or launches the ship at the last step."),
        pad: Table(&[]),
        keys: Table(&[]),
        settings: Table(&[]),
        save: None,
        no_save: false,
        eeprom: None,
    },
    cartridges: &[],
    tweaks: &[],
    picture: || Box::new(Renderer::new()),
    view: || Box::new(Guide::new(&Kept::default())),
    pages: Some(&Pages {
        rows: &[THEME],
        squares: Squares { left: false, top: false },
        open: |with| {
            let guide = Guide::new(&with.kept);
            with.show(guide)
        },
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

struct Guide {
    /// A, B, C and Start as the player has them.
    own: [String; 4],
    changed: bool,
    /// The game's own letters and colours, once flight has shown them whole.
    look: Option<Look>,
}

impl Guide {
    fn new(kept: &Kept) -> Guide {
        Guide { own: button_names(kept), changed: false, look: None }
    }

    /// The buttons that fire the main guns: the player's A and C.
    fn fire(&self) -> String {
        let [a, _, c, _] = &self.own;
        match (a.as_str(), c.as_str()) {
            (UNASSIGNED, UNASSIGNED) => "A or C (unassigned)".into(),
            (UNASSIGNED, one) | (one, UNASSIGNED) => one.into(),
            (a, c) if a == c => a.into(),
            (a, c) => format!("{a} or {c}"),
        }
    }

    /// B (1) or Start (3) by the player's name for it.
    fn button(&self, at: usize) -> String {
        match self.own[at].as_str() {
            UNASSIGNED => format!("{} (unassigned)", ["A", "B", "C", "Start"][at]),
            name => name.into(),
        }
    }
}

impl View for Guide {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}

impl Follows for Guide {}

// The European selector reads the pad directly, bypassing the flight button settings.
// Weapon roles follow Sega's Silpheed instruction manual, pp. 5–10 and 13.
const FLIGHT: &[(&str, &str)] = &[
    ("Stage 1", "Guns are fixed. Shoot the carriers, then fly into the items they drop."),
    ("Shields down", "A hit can slow you or disable one gun. Look for a repair."),
    ("One gun left", "Aim with the side that still fires. If the engine is hit, dodge earlier."),
];

const GUNS: &[(&str, &str)] = &[
    ("Forward", "Fires straight ahead."),
    ("Wide", "Sweeps to its side."),
    ("Phalanx", "Narrow arc ahead."),
    ("Auto-aim", "Picks a target on firing."),
];

const OPTIONAL: &[(&str, &str)] = &[
    ("Graviton bomb", "Stops shots from ahead."),
    ("E.M. defence", "Barrier around the ship."),
    ("Photon torpedo", "Tracks enemies in several directions."),
    ("Anti-matter bomb", "Direct hit sets it off."),
];

/// A heading, and under it in the game's look a line of green, white and red as under SCORE.
fn heading(p: &mut Page<'_, Act<()>>, classes: &[&str], words: &str) {
    p.say("b", classes, words);
    p.el("div", &["rule"], |p| {
        for part in ["green", "cream", "red"] {
            p.el("div", &[part], |_| {});
        }
    });
}

fn compare(p: &mut Page<'_, Act<()>>, weapons: &[(&str, &str)]) {
    for &(name, role) in weapons {
        p.el("div", &["weapon"], |p| {
            p.say("b", &[], name);
            p.say("span", &[], role);
        });
    }
}

impl Game for Guide {
    type Ask = ();

    const STYLE: Style = Style {
        sheets: &["
            .flight { height: 100%; overflow: auto; font-size: calc(var(--mm) * 4.5); line-height: 1.3; }
            .flight b { display: block; color: #83e5ea; font-weight: bold; }
            .flight .rule { display: none; }
            .flight .note { margin-bottom: 0.25em; }
            .flight .weapon { display: flex; flex-wrap: wrap; gap: 0 0.4em; padding: 0.1em 0; border-top: 1px solid #444e61; }
            .flight .weapon b { flex: 1 1 11em; min-width: 0; color: #f6d690; }
            .flight .weapon span { flex: 2 1 16em; min-width: 0; }
            .flight .pair { display: flex; flex-wrap: wrap; gap: 0.4em; margin: 0.2em 0 0.25em; }
            .flight .pair .weapon { display: block; flex: 1 1 12em; min-width: 0; padding: 0.1em 0.4em; border: 1px solid #444e61; }
            .flight .next { margin-top: 0.25em; }
            .flight .gap { margin-top: 1em; }
        "],
        letters: [5.0, 6.0],
        look: &["
            .look .flight { color: var(--gs-text); line-height: 1.1; }
            .look .flight b { color: var(--gs-green); }
            .look .flight .weapon b { color: var(--gs-blue); }
            .look .flight .weapon, .look .flight .pair .weapon { border-color: var(--gs-green); }
            .look .flight .rule { display: flex; height: 0.2em; margin-bottom: 0.15em; }
            .look .flight .rule .green { flex: 1 1 0; background: var(--gs-green); }
            .look .flight .rule .cream { flex: 6 1 0; background: var(--gs-cream); }
            .look .flight .rule .red { flex: 1 1 0; background: var(--gs-red); }
        "],
    };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, console: &Console, kept: &mut Kept) {
        if self.look.is_none() && console.frame % 30 == 0 {
            self.look = look::live(&Source { vram: &console.vdp.vram[..], cram: &console.vdp.cram, reg: &console.vdp.reg[..] });
            self.changed |= self.look.is_some();
        }
        let own = button_names(kept);
        self.changed |= own != self.own;
        self.own = own;
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("flight", "Flight"), Entry::new("guns", "Main guns"), Entry::new("optional", "Optional weapon")]
    }

    fn page<'a>(&'a self, id: &str, _room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        let (fire, b, start) = (self.fire(), self.button(1), self.button(3));
        p.el("div", &["flight"], |p| match id {
            "guns" => {
                heading(p, &[], "After Stage 1 · Choose left, then right");
                p.say("div", &["note"], &format!("Tap left or right to browse. {fire} selects. {b} goes back."));
                heading(p, &[], "Try this if Wide is offered on the left");
                p.el("div", &["pair"], |p| {
                    compare(p, &[("Left gun", "Wide"), ("Right gun", "Forward")]);
                });
                p.say("div", &["note"], "Both guns fire at once, left and ahead.");
                compare(p, GUNS);
                heading(p, &["next"], "Optional weapon");
                p.say("div", &[], "Try E.M. defence for cover or a Photon torpedo to chase foes as you dodge.");
            }
            "optional" => {
                heading(p, &[], &format!("Press {fire} to equip. {b} goes back."));
                p.el("div", &["pair"], |p| {
                    let (clears, launches) = (format!("{start} clears the slot."), format!("{start} launches the ship."));
                    compare(p, &[("While choosing", clears.as_str()), ("Final step", launches.as_str())]);
                });
                heading(p, &[], "Energy example · 2.4 means two uses");
                p.say("div", &["note"], "Move left or right to compare. Destroy enemies to recharge.");
                compare(p, OPTIONAL);
                heading(p, &["next"], "Can’t repeat your last pick?");
                p.say("div", &[], "It may be unavailable for one stage.");
            }
            _ => {
                heading(p, &[], "Default flight controls");
                p.say("div", &["note"], &format!("{fire} fires the main guns. Hold to keep firing. Tap {b} for the optional weapon. {start} pauses."));
                for &(label, detail) in FLIGHT {
                    heading(p, &["gap"], label);
                    p.say("div", &["note"], detail);
                }
            }
        });
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }
}

#[test]
fn flight_and_weapon_guides() {
    use mdpages::{ui::Screen, Surface};
    let screen = Screen { width: 1280.0, height: 960.0, unit: 8.0, ratio: 2.0 };
    let mut renamed = Kept::default();
    renamed.set("buttons", "Square|Cross|Unassigned|Options");
    for (kept, fires) in [(Kept::default(), "A or C fires the main guns"), (renamed, "Square fires the main guns")] {
        let mut pages = Surface::new(Guide::new(&kept), screen, kept).ok().unwrap();
        for (tab, words) in [("flight", fires), ("guns", "Choose left, then right"), ("optional", "Graviton bomb")] {
            assert!(pages.nav.open(tab, 0.0));
            assert!(pages.changed());
            pages.show(0.0);
            assert!(pages.ui().faults().is_empty());
            assert!(pages.ui().said().contains(words));
            assert!(!pages.changed());
        }
    }
}
