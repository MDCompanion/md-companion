// SPDX-License-Identifier: GPL-3.0-only
//! Ecco the Dolphin (Mega-CD, Europe). Air, health, the clues heard, a map of each level, and a chart of the opening bay,
//! which can be shown wider.

pub mod added;
mod chart;
mod level;
mod wide;

use mdpages::console::is_dark;
use mdpages::gamestyle::Source;
use mdpages::ui::{when, Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::ecco::{chart::part, heard, look, pages as meters};
use shared::facts::{self, Table};
use shared::follow::{Around, Follow, Frame};
use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::{Bytes, Module, View};

pub const DISC_MARK: &str = "1BBA47C12A2BBCE1CD75C7D3EC43B7C7CC6A117D";

const CLUE_LOG: Row = Row {
    name: "clue-log",
    label: "Clue log",
    choices: &[("on", "On"), ("off", "Off")],
    normal: "on",
    hint: "Show messages heard in this level on Status. Off hides the log without forgetting messages.",
};

const SPEAKER_SQUARES: Row = Row {
    name: "speaker-squares",
    label: "Speaker squares",
    choices: &[("on", "On"), ("off", "Off")],
    normal: "on",
    hint: "Mark where each speaker was on the map. Off hides these squares and keeps your own mark.",
};

const CLUE_NUMBERS: Row = Row {
    name: "clue-numbers",
    label: "Clue numbers",
    choices: &[("on", "On"), ("off", "Off")],
    normal: "on",
    hint: "Match messages to map squares where space allows. Numbers need both Clue log and Speaker squares on.",
};

const BAY_TRAIL: Row = Row {
    name: "bay-trail",
    label: "Bay trail",
    choices: &[("on", "On"), ("off", "Off")],
    normal: "on",
    hint: "Show Ecco’s recent swim as dots on the opening bay map. Off hides the dots and keeps your mark.",
};

const WATERLINE: Row = Row {
    name: "waterline-distance",
    label: "Waterline distance",
    choices: &[("on", "On"), ("off", "Off")],
    normal: "on",
    hint: "Say how far Ecco is above or below the waterline on the opening bay map, with blue ticks at the water level. Off hides the words, the ticks and their key.",
};

const HEALTH_SINCE_MARK: Row = Row {
    name: "health-since-mark",
    label: "Health since mark",
    choices: &[("on", "On"), ("off", "Off")],
    normal: "on",
    hint: "With a mark set, show Ecco’s health at the mark and the lowest since. Off hides that line and keeps your mark; the lowest health is still noted.",
};

#[derive(Clone, Copy, PartialEq)]
struct DisplayChoices {
    log: bool,
    squares: bool,
    numbers: bool,
    trail: bool,
    water: bool,
    since: bool,
}

impl DisplayChoices {
    fn read(kept: &Kept) -> Self {
        Self {
            log: kept.is_on(CLUE_LOG.name, true),
            squares: kept.is_on(SPEAKER_SQUARES.name, true),
            numbers: kept.is_on(CLUE_NUMBERS.name, true),
            trail: kept.is_on(BAY_TRAIL.name, true),
            water: kept.is_on(WATERLINE.name, true),
            since: kept.is_on(HEALTH_SINCE_MARK.name, true),
        }
    }
}

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "cd-f0bcc900",
        title: "Ecco the Dolphin",
        six_button: false,
        speed_steps: false,
        tall_table: false,
        button_names: Table(&[("A", "Sing, or hold for the map"), ("B", "Charge"), ("C", "Tap repeatedly to speed up")]),
        touch_names: Table(&[]),
        right_stick: Table(&[]),
        title_buttons: &[],
        buttons_help: Some("Hold <b>A</b> until the echo returns to see the game's own map. It is not the app's Map panel."),
        pad: Table(&[]),
        keys: Table(&[]),
        settings: Table(&[("view", "original")]),
        save: None,
        no_save: false,
        eeprom: None,
    },
    cartridges: &[],
    tweaks: &[],
    picture: || Box::new(wide::BayPicture::default()),
    view: || Box::new(Reader),
    pages: Some(&Pages {
        rows: &[THEME, CLUE_LOG, SPEAKER_SQUARES, CLUE_NUMBERS, BAY_TRAIL, WATERLINE, HEALTH_SINCE_MARK],
        squares: Squares { left: false, top: false },
        open: |with| {
            let chart = chart::Bay::new(with.screen.ratio);
            let level = level::Level::new(with.screen.ratio);
            let display = DisplayChoices::read(&with.kept);
            with.show(Status { current: None, changed: true, chart, level, display, look: None })
        },
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

#[derive(Clone, Copy, PartialEq)]
struct Reading {
    air: i32,
    health: i32,
}
mdpages::say::fields!(Reading { air, health });

struct Reader;

/// The CD's own rules for the game's look, on top of those it shares with the cartridge.
const LOOK: &str = "
.look .bay, .look .bay b { color: var(--gs-text); }
.look .bay .low { color: #ff6a5a; }
.look .bay button { color: var(--gs-text); background: var(--gs-deep); border-color: var(--gs-border); border-radius: 0; }
";

// The sub-CPU passes $084B86 and $084B84 to its meter routine at $D466.
// $18084 refills air and restores health up to $38. At $DC20 air falls,
// then at $DC58 health falls when there is no air left.
const AIR_FULL: i32 = 0x380;
const HEALTH_FULL: i32 = 0x38;

impl View for Reader {
    type Seen = Option<Reading>;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Self::Seen {
        if ram.len() != 0x40000 || ram.u16(0x4d1c) != 0 {
            return None;
        }
        let (air, health) = (ram.u16(0x4b86), ram.u16(0x4b84));
        (air <= AIR_FULL && (1..=HEALTH_FULL).contains(&health)).then_some(Reading { air, health })
    }
}

// A level's values can survive a fade. The CD shows the meter as 16 by 8
// sprites in two columns. The order and palette change as Ecco swims.
fn meter_on_screen(c: &Console) -> bool {
    let v = c.vdp;
    if is_dark(v) || !v.h40() {
        return false;
    }
    let table = i32::from(v.reg[5] & 0x7e) << 9;
    let bytes = &v.vram[..];
    let x = (bytes.u16(table + 6) & 511) - 128;
    let y = (bytes.u16(table) & 511) - 128;
    bytes.u8(table + 2) == 4
        && bytes.u16(table + 4) & 0x9fff == 0x8400
        && matches!(x, 10 | 29)
        && matches!(y, 20 | 28 | 36 | 44)
}

struct Status {
    current: Option<Reading>,
    changed: bool,
    chart: chart::Bay,
    level: level::Level,
    display: DisplayChoices,
    /// The game's own look, once this disc has shown it whole.
    look: Option<Look>,
}

#[derive(Clone, Debug, PartialEq)]
enum Ask {
    Pan,
    Mark,
    FocusMark(bool),
    Clear,
}

fn warning(s: Reading) -> Option<&'static str> {
    let low_health = part(s.health, HEALTH_FULL) < meters::LOW;
    match (s.air == 0, part(s.air, AIR_FULL) < meters::LOW, low_health) {
        (true, _, _) => Some("No air · health at risk"),
        (_, true, true) => Some("Low air and health"),
        (_, true, _) => Some("Low air"),
        (_, _, true) => Some("Low health"),
        _ => None,
    }
}

impl Follows for Status {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(self)
    }
}

impl Follow for Status {
    fn open(&mut self, _: &[u8], _: u64, _: Around) {}

    fn jumped(&mut self, _: Frame, _: &str) {
        self.set_state("", 0);
    }
}

fn percentage(value: f64) -> String {
    let text = meters::percent(value);
    if value > 0.0 && text == "0%" { "<1%".into() } else { text }
}

impl Game for Status {
    type Ask = Ask;

    const STYLE: Style =
        Style { sheets: &[meters::STYLE, heard::STYLE, chart::STYLE], letters: [5.2, 6.4], look: &[meters::LOOK, LOOK] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        let display = DisplayChoices::read(kept);
        self.changed |= self.display != display;
        self.display = display;
        let next = Reader.read(c.rom, c.ram, c.frame).filter(|_| meter_on_screen(c));
        self.changed |= self.chart.observe(c, next);
        self.changed |= self.level.observe(c, next.is_some());
        self.changed |= self.current != next;
        self.current = next;
        if self.look.is_none() && c.frame % 30 == 0 {
            self.look = look::live(&Source { vram: &c.vdp.vram[..], cram: &c.vdp.cram, reg: &c.vdp.reg[..] }, 0x5c0);
            self.changed |= self.look.is_some();
        }
    }

    fn set_state(&mut self, _: &str, _: u64) {
        self.current = None;
        self.chart.clear();
        self.level.forget();
        self.changed = true;
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status"), Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let numbers = if self.display.log && self.display.squares && self.display.numbers {
            self.chart.numbers(&self.level)
        } else {
            None
        };
        if id == "map" {
            return self.chart.page(self.current, &self.level, self.display, numbers, room, p);
        }
        p.el("div", &["eccos"], |p| {
            let Some(s) = self.current else {
                p.text("Air and health appear with Ecco’s meters.");
                return;
            };
            let air = part(s.air, AIR_FULL);
            p.say("div", &["level", when(warning(s).is_some(), "danger")], warning(s).unwrap_or("Ecco"));
            for (name, kind, value) in [("Air", "air", air), ("Health", "health", part(s.health, HEALTH_FULL))] {
                p.el("div", &["row", kind, when(value < meters::LOW, "low")], |p| {
                    p.say("div", &[], name);
                    p.el("div", &["bar"], |p| meters::fill(p, value));
                    p.say("div", &["pc"], &percentage(value));
                });
            }
            if let Some(summary) = self.chart.dive_summary().filter(|_| self.display.since) {
                p.say("div", &[], &summary);
            }
            if !self.display.log {
                return;
            }
            if let Some(numbers) = numbers {
                p.say("div", &["note"], "Newest first. The numbers are the game's own, so some can be missing.");
                numbers.list(p);
            } else if self.display.squares {
                heard::clues(p, &self.level.heard);
            } else {
                for (i, clue) in self.level.heard.texts().enumerate() {
                    if i == 0 {
                        p.say("div", &["note"], "Heard in this level. Newest first.");
                    }
                    p.el("div", &["clue"], |p| {
                        for page in &clue.pages {
                            p.say("div", &[], page);
                        }
                    });
                }
            }
        });
    }

    fn ask(&mut self, action: Ask, _: &mut Kept) -> Option<&'static str> {
        match action {
            Ask::Pan => return None,
            Ask::Mark => self.chart.mark_here(self.current),
            Ask::FocusMark(focused) => self.chart.focus_mark(focused),
            Ask::Clear => self.chart.clear_mark(),
        }
        self.changed = true;
        None
    }

    fn moved(&mut self, action: Ask, gesture: Gesture, now: f64) {
        if action == Ask::Pan {
            if self.chart.is_on() {
                self.chart.view.moved(gesture, now);
            } else {
                self.level.whole.view.moved(gesture, now);
            }
            self.changed = true;
        }
    }

    fn moving(&self, now: f64) -> bool {
        self.chart.view.moving(now) || self.level.whole.view.moving(now)
    }
}
