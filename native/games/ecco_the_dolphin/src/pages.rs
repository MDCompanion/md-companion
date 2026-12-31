// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: a map of the level with Ecco, his air and health on it, and a page with the meters alone.

use crate::history::History;
use crate::level::Dolphin;
use crate::status::{is_title, level, status};
use mdpages::map::{Follow, Map, MapView, Open};
use mdpages::ui::{when, Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::added::Now;
use shared::ecco::chart::{Status, Swim, Views};
use shared::ecco::heard::{self, Heard};
use shared::ecco::look;
use shared::ecco::pages::{self as common, Sheet};
use shared::follow::{Around, Follow as Playback, Frame};
use shared::watched::Watched;
use shared::View;
use widescreen::Machine;

/// Pixels of the level in the close view. Open at half this scale for more context.
const NEAR: [f32; 2] = [960.0, 512.0];
/// The font in the cartridge, and the sea's colours.
const FONT: usize = 0x6bf34;
const COLOURS: usize = 0x729e8;

/// Seconds until the map goes back to Ecco, so that it can be looked over while he swims.
const HOLD: f64 = 4.5;

const STYLE: &str = "
.swim { overflow: auto; }
.swim .heading, .swim .readout { flex: none; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: .25em; }
.swim strong { font-weight: 700; }
.swim .heading span { white-space: nowrap; }
.swim .meters { flex: none; display: flex; gap: calc(var(--mm) * 4); }
.swim .gauge { flex: 1 1 0; min-width: 0; }
.swim .track { box-sizing: border-box; margin-top: .18em; height: calc(var(--mm) * 3); background: #0b0d12; border: 2px solid #345879; }
.swim .fill { height: 100%; background: #5fb8ff; }
.swim .health .fill { background: #f2d488; }
.swim .low .readout { background: #962524; color: #ffffff; padding-inline: .25em; }
.swim .low .fill { background: #ff6a5a; }
.swim .chart { flex: 1 0 calc(var(--mm) * 20); }
.swim .actions { flex: none; display: flex; gap: calc(var(--mm) * 1.2); }
.swim .actions button { flex: 1 1 auto; min-height: calc(var(--mm) * 12); padding: .15em .4em; background: #162843; border: 2px solid #5180ac; }
.swim .actions button.on { border-color: #dfe4ec; }
.swim .advice { flex: none; }
";

const LOOK: &str = "
.look .swim .heading strong { font-size: var(--gs-head); }
.look .swim .track { border-color: var(--gs-border); background: var(--gs-deep); }
.look .swim .fill { background: var(--gs-air); }
.look .swim .health .fill { background: var(--gs-health); }
.look .swim .low .fill { background: #ff6a5a; }
.look .swim .actions button { background: var(--gs-deep); border-color: var(--gs-border); }
.look .swim .actions button.on { border-color: var(--gs-text); }
";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Back to Ecco, or the whole level.
    Follow,
    Level,
    Tip,
}

#[derive(Clone, Copy, PartialEq)]
enum Focus {
    Opening,
    Ecco,
    Level,
}

struct ClueDisplay {
    log: bool,
    squares: bool,
    numbers: bool,
}

impl ClueDisplay {
    fn read(kept: &Kept) -> Self {
        let enabled = |row: &shared::pages::Row| kept.get(row.name).unwrap_or(row.normal) == "on";
        Self {
            log: enabled(&crate::CLUE_LOG),
            squares: enabled(&crate::SPEAKER_SQUARES),
            numbers: enabled(&crate::CLUE_NUMBERS),
        }
    }
}

pub struct Pages {
    pub watched: Watched<Swim<Dolphin>>,
    look: Option<Look>,
    sheet: Sheet,
    view: MapView,
    focus: Focus,
    tip: bool,
    clues: ClueDisplay,
    heard: Heard,
    history: History,
}

impl Pages {
    /// `ratio` is that of the screen.
    pub fn new(kept: &Kept, ratio: f32) -> Pages {
        Pages {
            watched: Watched::new(Swim::new(status)),
            look: None,
            sheet: Sheet::new(1),
            view: MapView::new(ratio),
            focus: Focus::Opening,
            tip: false,
            clues: ClueDisplay::read(kept),
            heard: Heard::default(),
            history: History::default(),
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look = look::look(rom, FONT, COLOURS);
        self
    }

    /// The numbers of the clues, when Status and the map can give the same ones. None in the title and the first bay.
    fn numbers<'a>(&'a self) -> Option<heard::Numbers<'a>> {
        if !self.clues.log || !self.clues.squares || !self.clues.numbers { return None }
        let Views { map, status: Some(s) } = self.watched.seen()? else { return None };
        let (key, _) = self.sheet.land()?;
        if s.level >= 254 || !map.on || map.at.is_none() || map.key.as_deref() != Some(key) { return None }
        self.heard.numbers(s.level, [map.level_width, map.level_height])
    }

    fn map<'a>(&'a self, p: &mut Page<'a, Act<Ask>>, views: &'a Views, s: &Status, room: Room<'a>) {
        let chart = &views.map;
        let whole = self.focus == Focus::Level;
        let (label, tip) = advice(s);
        p.el("div", &["eccomap swim"], |p| {
            p.el("div", &["heading"], |p| {
                p.say("strong", &[], &common::level_name(s));
                p.say("span", &[], &chart.at.map_or(String::new(), |at| format!("Facing {}", bearing(at.angle))));
            });
            p.el("div", &["meters"], |p| {
                for (kind, label, part) in [("air", label, s.air), ("health", "Health", s.health)] {
                    let text = common::percent(part);
                    p.el("div", &["gauge", kind, when(part < common::LOW, "low")], |p| {
                        p.el("div", &["readout"], |p| {
                            p.say("span", &[], label);
                            p.say("span", &[], if part > 0.0 && text == "0%" { "<1%" } else { &text });
                        });
                        p.el("div", &["track"], |p| common::fill(p, part));
                    });
                }
            });
            let numbers = self.numbers();
            p.grip(&["chart"], Act::Do(Ask::Map), move |pen| {
                let Some((key, land)) = self.sheet.land() else { return };
                let step = self.sheet.step();
                let open = if whole {
                    Open::Fit
                } else {
                    let start = if self.focus == Focus::Opening { 0.5 } else { 1.0 };
                    Open::Span { close: NEAR.map(|n| n / step), start }
                };
                let map = Map { follow: Follow::After(HOLD), ..Map::new(key, land, common::target(chart, step), open) };
                self.view.draw(pen, room.now, &map, |pen, at| {
                    common::screen(pen, at, chart, step, &room);
                    if self.clues.squares {
                        heard::squares(pen, at, &self.heard, step, &room);
                    }
                    let arrow = if whole { 3.6 } else { 5.5 } * room.unit;
                    if let (Some(numbers), Some(target)) = (&numbers, at.target) {
                        let [ex, ey] = at.to(target);
                        numbers.draw(pen, at, step, &room, |[x, y], half| {
                            // Clear of Ecco's arrow and of the white box's edge.
                            let clear = half + arrow + room.unit;
                            if (x - ex).abs() <= clear && (y - ey).abs() <= clear { return true }
                            let Some(s) = chart.screen else { return false };
                            let [l, t] = at.to([s.x, s.y].map(|n| n as f32 / step));
                            let [r, b] = at.to([s.x + s.width, s.y + s.height].map(|n| n as f32 / step));
                            let pad = half + room.ratio.max(1.0);
                            x >= l - pad && x <= r + pad && y >= t - pad && y <= b + pad
                                && (x <= l + pad || x >= r - pad || y <= t + pad || y >= b - pad)
                        });
                    }
                    common::ecco(pen, at, chart, arrow.round());
                });
            });
            p.el("div", &["actions"], |p| {
                p.button(&[when(!whole, "on")], Act::Do(Ask::Follow), |p| p.text("Ecco"));
                p.button(&[when(whole, "on")], Act::Do(Ask::Level), |p| p.text("Level"));
                p.button(&[when(self.tip, "on")], Act::Do(Ask::Tip), |p| p.text("Tip"));
            });
            if self.tip {
                p.say("div", &["advice"], tip);
            }
        });
    }
}

fn bearing(angle: i32) -> &'static str {
    ["E", "SE", "S", "SW", "W", "NW", "N", "NE"][(angle * 2 + 45) as usize / 90 % 8]
}

/// What the air meter is called, and the tip. Only an empty meter costs health.
fn advice(s: &Status) -> (&'static str, &'static str) {
    if s.air == 0.0 {
        ("No air", "Without air you lose health. The surface refills air.")
    } else if s.air < common::LOW {
        ("Low air", "The surface refills air. At zero air you lose health.")
    } else if s.health < 1.0 {
        ("Air", "Stay at the surface to regain health gradually.")
    } else {
        ("Air", "The white box shows your screen. The arrow points the way you face.")
    }
}

impl Playback for Pages {
    fn open(&mut self, _: &[u8], _: u64, _: Around) {}

    fn jumped(&mut self, at: Frame, _: &str) {
        // Rewind draws one replacement frame after the saved one. Even if its
        // number is unchanged, the old frame's message no longer belongs.
        // Load and Undo immediately follow this notification with set_state.
        self.history.rollback(&mut self.heard, at.rom, at.number);
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[common::STYLE, heard::STYLE, STYLE], letters: [5.2, 6.4], look: &[common::LOOK, LOOK] };

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.clues = ClueDisplay::read(kept);
        View::after_frame(&mut self.watched.view, &Machine { rom: c.rom, ram: c.ram, vdp: c.vdp });
        if self.watched.after_frame(c) {
            if let Some(views) = self.watched.seen() {
                // A new level opens wide again unless the player chose the whole-level view.
                if self.focus == Focus::Ecco && views.map.on
                    && self.sheet.land().map(|(key, _)| key) != views.map.key.as_deref()
                {
                    self.focus = Focus::Opening;
                }
                self.sheet.update(&views.map);
            }
        }
        if is_title(c.ram) {
            self.history.clear(&mut self.heard);
        } else {
            let live = level(c.ram);
            let shown = self.watched.seen().and_then(|v| v.status.as_ref()).map(|s| s.level);
            self.history.observe(&mut self.heard, c.rom, c.ram, c.frame, live, shown == Some(live));
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            "view" => Now::Chosen(if self.focus == Focus::Level { "Level" } else { "Ecco" }.into()),
            "tip" => Now::Chosen(if self.tip { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map"), Entry::new("status", "Status")]
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        let views = self.watched.seen();
        if id == "status" {
            if !self.clues.log {
                return common::status(p, views);
            }
            return common::status_and(p, views, |p| match self.numbers() {
                Some(numbers) => numbers.list(p),
                None => heard::clues(p, &self.heard),
            });
        }
        match views.and_then(|v| Some((v, v.status.as_ref()?))) {
            Some((views, s)) => self.map(p, views, s, room),
            None => p.el("div", &["eccomap"], |p| p.say("div", &["note"], common::NO_MAP)),
        }
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Map => {}
            Ask::Tip => self.tip = !self.tip,
            Ask::Follow | Ask::Level => {
                self.focus = if ask == Ask::Level { Focus::Level } else { Focus::Ecco };
                self.view.zoom_to(self.focus == Focus::Level);
            }
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.watched.view.chart.forget();
        self.history.clear(&mut self.heard);
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn he_faces_the_nearest_of_eight_ways() {
        assert_eq!([0, 22, 23, 90, 180, 270, 337, 338, 359].map(bearing), ["E", "E", "SE", "S", "W", "N", "NE", "E", "E"]);
    }
}
