// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the chart with the player's marks in the opening reef, and the whole level everywhere else.

use super::chart::{Ask, Chart};
use super::level::{status, Disc};
use mdpages::gamestyle::Source;
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::ecco::whole::Whole;
use shared::ecco::{look, pages as common};
use shared::follow::{Around, Follow, Frame};
use shared::pages::Follows;

/// The CD's own rules for the game's look, on top of those it shares with the cartridge. The warnings and the three
/// marks keep their own colours.
const LOOK: &str = "
.look .reef { color: var(--gs-text); }
.look .reef button { color: var(--gs-text); background: var(--gs-deep); border-color: var(--gs-border); border-radius: 0; }
";

pub(super) struct Pages {
    chart: Chart,
    whole: Whole<Disc>,
    changed: bool,
    /// The game's letters, once this disc has shown them all, in the cartridge's colours. A load or a jump keeps them.
    look: Option<Look>,
}

impl Pages {
    pub(super) fn new(ratio: f32) -> Self {
        Pages { chart: Chart::new(ratio), whole: Whole::new(ratio, status), changed: true, look: None }
    }

    fn forget(&mut self) {
        self.chart.set_state("", 0);
        self.whole.forget();
        self.changed = true;
    }
}

impl Follows for Pages {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(self)
    }
}

impl Follow for Pages {
    fn open(&mut self, _: &[u8], _: u64, _: Around) {
        self.forget();
    }

    fn jumped(&mut self, _: Frame, _: &str) {
        self.forget();
    }
}

impl Game for Pages {
    type Ask = Ask;
    const STYLE: Style =
        Style { sheets: Chart::STYLE.sheets, letters: [5.2, 6.4], look: &[common::LOOK, LOOK] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn beside(&mut self, sides: [i32; 2], figures: &[i32]) {
        Game::beside(&mut self.chart, sides, figures);
    }

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        Game::after_frame(&mut self.chart, c, kept);
        self.changed |= self.whole.after_frame(c);
        if self.look.is_none() && c.frame % 30 == 0 {
            self.look = look::shapes(&Source { vram: &c.vdp.vram[..], cram: &c.vdp.cram, reg: &c.vdp.reg[..] }, 0x540);
            self.changed |= self.look.is_some();
        }
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            "overview" => Now::Chosen(if self.chart.overview { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn set_state(&mut self, _: &str, _: u64) {
        self.forget();
    }

    fn changed(&mut self) -> bool {
        self.chart.changed() | std::mem::take(&mut self.changed)
    }

    fn entries(&self) -> Vec<Entry> {
        self.chart.entries()
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        if !self.chart.is_idle() {
            return self.chart.page(id, room, p);
        }
        p.el("div", &["reef"], |p| {
            if !self.whole.page(Ask::Pan, None, room, p) {
                p.text("The map appears once Ecco swims in a level.");
            }
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        self.chart.ask(ask, kept)
    }

    fn moved(&mut self, ask: Ask, gesture: Gesture, now: f64) {
        if self.chart.is_idle() {
            self.whole.view.moved(gesture, now);
            self.changed = true;
        } else {
            self.chart.moved(ask, gesture, now);
        }
    }

    fn moving(&self, now: f64) -> bool {
        self.chart.moving(now) || self.whole.view.moving(now)
    }
}

#[test]
fn the_look_outlives_a_load_and_its_rules_parse() {
    use mdpages::ui::{Screen, Ui};
    // Made-up letters and colours.
    let made = || {
        let accents = ["air", "health", "border", "deep"].map(|name| (name.to_string(), [0, 0, 68, 255])).into();
        Look { text: [238; 4], back: [0, 0, 68, 255], palette: [[0; 4]; 16], frame: vec![0; 24 * 24], accents, letters: Vec::new(), wide: Vec::new(), tall: false, slant: [0; 8] }
    };
    let mut pages = Pages::new(2.0);
    assert!(pages.look().is_none());
    pages.look = Some(made());
    pages.set_state("", 0);
    assert_eq!(pages.look(), Some(&made()));
    let screen = Screen { width: 640.0, height: 456.0, unit: 4.0, ratio: 2.0 };
    let [body, head] = Pages::STYLE.letters;
    assert!(Ui::<()>::new(screen, Some(made()), Pages::STYLE.sheets, (body, head, &Pages::STYLE.look.concat())).is_ok());
}
