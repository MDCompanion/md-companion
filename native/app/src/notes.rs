// SPDX-License-Identifier: GPL-3.0-only
//! The short lines over the game: what just happened, how fast it runs, and its frame rate.

use crate::page::Brush;
use mdmenus::ScreenSize;
use mdprogram::saves::OTHER_BIOS;
use mdui::{when, Atlas, List, Page, Screen, Ui};

/// How long a line is shown, in milliseconds.
const STANDS: u64 = 3200;
/// The same for `OTHER_BIOS`, which is long and asks the player to do something first.
const STANDS_LONG: u64 = 10_000;
const MOST: usize = 3;

const STYLE: &str = "
.notes { position: relative; width: 100%; height: 100%; line-height: 1.3; }
.column { position: absolute; left: 0; right: 0; top: 0.7em; display: flex; flex-direction: column; align-items: center; gap: 0.35em; }
.pill { box-sizing: border-box; max-width: 78%; padding: 0.25em 1em; background: rgba(11,13,18,0.92); border: 1px solid rgba(255,255,255,0.25); border-radius: 1em; color: #fff; font-weight: 600; }
.badge { position: absolute; left: 0.7em; top: 0.7em; }
.info { position: absolute; left: 0.7em; bottom: 0.7em; }
.log { position: absolute; left: 0; right: 0; bottom: 0; padding: 0.4em 0.7em 0.5em 0.7em; background: rgba(11,13,18,0.82); border-top: 1px solid #2b2f3a; color: #d5d9e2; font-size: 0.8em; }
.aside > .info { left: 28%; }
.aside > .log { padding-left: 28%; }
.log > div { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.log .info { position: relative; left: 0; bottom: 0; display: inline-block; }
";

pub struct Notes {
    ui: Ui<()>,
    brush: Brush,
    /// Each with the time it disappears, which is set when it is first shown.
    lines: Vec<(String, Option<u64>)>,
    badge: String,
    info: String,
    log: Vec<String>,
    /// The on-screen controls use the left corner.
    aside: bool,
    /// The shapes must be made again.
    stale: bool,
}

fn describe(p: &mut Page<()>, lines: &[(String, Option<u64>)], badge: &str, info: &str, log: &[String], aside: bool) {
    p.el("div", &["notes", when(aside, "aside")], |p| {
        p.el("div", &["column"], |p| lines.iter().for_each(|(line, _)| p.say("div", &["pill"], line)));
        if !badge.is_empty() {
            p.say("div", &["pill", "badge"], badge);
        }
        let foot = |p: &mut Page<()>| if !info.is_empty() { p.say("div", &["pill", "info"], info); };
        if log.is_empty() {
            return foot(p);
        }
        p.el("div", &["log"], |p| {
            foot(p);
            log.iter().for_each(|line| p.say("div", &[], line));
        });
    });
}

impl Notes {
    pub fn new(view: ScreenSize) -> Notes {
        let mut notes = Notes {
            ui: new_ui(view),
            brush: Brush::default(),
            lines: Vec::new(),
            badge: String::new(),
            info: String::new(),
            log: Vec::new(),
            aside: false,
            stale: false,
        };
        // Fills the glyph cache now, before a game runs.
        let letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 .,:;'\"!?()%+-";
        notes.ui.show(|p| describe(p, &[(letters.into(), None)], "", "", &[], false));
        notes.ui.show(|_| {});
        notes
    }

    pub fn resize(&mut self, view: ScreenSize) {
        self.ui = new_ui(view);
        self.stale = true;
    }

    /// Adds a line. It replaces an equal one.
    pub fn say(&mut self, line: String) {
        self.lines.retain(|(old, _)| *old != line);
        self.lines.push((line, None));
        self.lines.drain(..self.lines.len().saturating_sub(MOST));
        self.stale = true;
    }

    pub fn badge(&mut self, words: String) {
        self.stale |= words != self.badge;
        self.badge = words;
    }

    pub fn info(&mut self, words: String) {
        self.stale |= words != self.info;
        self.info = words;
    }

    /// The last lines of the log, at the bottom of the game.
    pub fn log(&mut self, lines: Vec<String>) {
        self.stale |= lines != self.log;
        self.log = lines;
    }

    /// Leaves the lower left corner to the on-screen controls.
    pub fn aside(&mut self, on: bool) {
        self.stale |= on != self.aside;
        self.aside = on;
    }

    /// Removes the lines that expired by `now`, in milliseconds, and returns when the next one does. Call it only while
    /// they can be seen.
    pub fn tick(&mut self, now: u64) -> Option<u64> {
        let before = self.lines.len();
        self.lines.retain(|(_, until)| until.is_none_or(|until| until > now));
        self.stale |= self.lines.len() != before;
        let stands = |line: &str| if line == OTHER_BIOS { STANDS_LONG } else { STANDS };
        self.lines.iter_mut().map(|(line, until)| *until.get_or_insert(now + stands(line))).min()
    }

    pub fn stale(&self) -> bool {
        self.stale
    }

    pub fn drawn(&mut self) -> (&List, &mut Atlas) {
        if std::mem::take(&mut self.stale) {
            let Notes { ui, lines, badge, info, log, aside, .. } = self;
            ui.show(|p| describe(p, lines, badge, info, log, *aside));
        }
        self.ui.drawn()
    }

    pub fn draw(&mut self, canvas: &mut dyn mdhost::Canvas) {
        self.drawn();
        if !self.ui.list().shapes.is_empty() {
            self.brush.over(self.ui.drawn(), canvas);
        }
    }

    pub fn ready(&mut self, canvas: &dyn mdhost::Canvas) {
        self.brush.ready(self.ui.drawn().1, canvas);
    }
}

fn new_ui(view: ScreenSize) -> Ui<()> {
    // As large as the menu's text on the same screen.
    let letters = (view.height / view.ratio * 0.0416).clamp(15.0, 24.0);
    let size = format!(".notes {{ font-size: {letters}px; }}");
    let screen = Screen { width: view.width, height: view.height, unit: letters * view.ratio / 4.5, ratio: view.ratio };
    Ui::new(screen, None, &[STYLE, &size], (0.0, 0.0, "")).expect("the styles are our own")
}
