// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: what the level asks for, in the game's own pictures, and a map of the level with the dolphin and the
//! wanted things on it.

use crate::look;
use crate::tasks::{Icon, JrViews, Reader};
use mdpages::gamestyle::Source;
use mdpages::map::{Follow, Folding, Map, MapView, Open};
use mdpages::signs::tick_in;
use mdpages::ui::{when, Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style};
use shared::ecco::pages::{self as common, Sheet};
use shared::hash_bytes;
use shared::watched::Watched;
use shared::View;
use widescreen::Machine;

/// Pixels of the level across and down the map near the dolphin: about five console pictures.
const NEAR: [f32; 2] = [1600.0, 850.0];
/// Pixels of the map's picture to a square, as the squares of a long level are large.
const FINER: usize = 4;
/// Seconds until the map goes back to the dolphin.
const HOLD: f64 = 4.5;
/// Layout units that a picture is wide in its box.
const PICTURE: f32 = 11.0;

const STYLE: &str = "
.jr { overflow: auto; }
.jr .find { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: calc(var(--mm) * 2); }
.jr .find strong { font-size: calc(var(--mm) * 5.8); font-weight: 700; }
.jr .task { position: relative; box-sizing: border-box; display: flex; align-items: center; justify-content: center; width: calc(var(--mm) * 13); height: calc(var(--mm) * 11); background: #0b1830; border: 2px solid #d8b24a; overflow: hidden; }
.jr .task.done img { opacity: .35; }
.jr .tick { position: absolute; right: 0; bottom: 0; width: calc(var(--mm) * 6); height: calc(var(--mm) * 6); color: #7dff8a; }
.jr .chart { flex: 1 0 calc(var(--mm) * 20); }
.jr .actions { flex: none; display: flex; gap: calc(var(--mm) * 1.2); }
.jr .actions button { flex: 1 1 auto; min-height: calc(var(--mm) * 12); padding: .15em .4em; background: #162843; border: 2px solid #5180ac; }
.jr .actions button.on { border-color: #dfe4ec; }
";

const LOOK: &str = "
.look .jr .find strong { font-size: var(--gs-head); }
.look .jr .task, .look .jr .actions button { background: var(--gs-deep); border-color: var(--gs-border); }
.look .jr .actions button.on { border-color: var(--gs-text); }
";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Near the dolphin, or the whole level.
    Follow,
    Level,
}

pub struct Pages {
    pub watched: Watched<Reader>,
    sheet: Sheet,
    view: MapView,
    whole: bool,
    /// The game's own letters, once read; the words that hold them leave video memory.
    look: Option<Look>,
}

/// The name of a picture on the shelf.
fn named(icon: &Icon) -> String {
    hash_bytes(icon.pixels.iter().copied())
}

fn left(left: i32, total: i32) -> String {
    match (left, total) {
        (_, 0) => String::new(),
        (0, _) => "All found".into(),
        _ => format!("{left} left"),
    }
}

impl Pages {
    /// `ratio` is that of the screen.
    pub fn new(ratio: f32) -> Pages {
        Pages { watched: Watched::new(Reader::default()), sheet: Sheet::new(FINER), view: MapView::new(ratio), whole: true, look: None }
    }

    fn map<'a>(&'a self, p: &mut Page<'a, Act<Ask>>, views: &'a JrViews, room: Room<'a>) {
        let (chart, find) = (&views.map, &views.find);
        p.el("div", &["eccomap jr"], |p| {
            if find.total != 0 || !find.tasks.is_empty() {
                p.el("div", &["find"], |p| {
                    p.say("strong", &[], "Find");
                    for task in &find.tasks {
                        p.el("span", &["task", when(task.done, "done")], |p| {
                            let icon = find.icons.get(&task.picture);
                            if let Some((icon, id)) = icon.and_then(|icon| Some((icon, room.picture(&named(icon))?))) {
                                let k = PICTURE * room.unit / icon.width as f32;
                                p.picture(&[], id, icon.width as f32 * k, icon.height as f32 * k);
                            }
                            if task.done {
                                p.ornament(&["tick"], tick_in);
                            }
                        });
                    }
                    p.say("span", &[], &left(find.left, find.total));
                });
            }
            p.grip(&["chart"], Act::Do(Ask::Map), move |pen| {
                let Some((key, land)) = self.sheet.land() else { return };
                let step = self.sheet.step();
                let near = step * (pen.width / NEAR[0]).min(pen.height / NEAR[1]);
                let fit = (pen.width / land.width() as f32).min(pen.height / land.height() as f32);
                // A long level is shown whole in rows.
                let (open, fold) = if self.whole { (Open::Fit, Folding::Always) } else { (Open::At(near.max(fit)), Folding::No) };
                let map = Map { follow: Follow::After(HOLD), fold, ..Map::new(key, land, common::target(chart, step), open) };
                self.view.draw(pen, room.now, &map, |pen, at| {
                    common::screen(pen, at, chart, step, &room);
                    for mark in &find.marks {
                        let r = (4.0 * room.unit).round();
                        let [x, y] = at.mark([mark.x, mark.y].map(|n| n as f32 / step), r);
                        let thick = (0.6 * room.unit).round().max(2.0);
                        pen.circle(x, y, r, r, [11, 24, 48, 217]);
                        pen.circle(x, y, r + thick / 2.0, thick, [255, 225, 74, 255]);
                        let icon = find.icons.get(&mark.picture);
                        if let Some((icon, id)) = icon.and_then(|icon| Some((icon, room.picture(&named(icon))?))) {
                            let k = r * 1.5 / icon.width.max(icon.height) as f32;
                            let (w, h) = (icon.width as f32 * k, icon.height as f32 * k);
                            pen.picture(id, x - w / 2.0, y - h / 2.0, w, h);
                        }
                    }
                    common::ecco(pen, at, chart, (if self.whole { 3.6 } else { 5.5 } * room.unit).round());
                });
            });
            p.el("div", &["actions"], |p| {
                p.button(&[when(!self.whole, "on")], Act::Do(Ask::Follow), |p| p.text("Follow"));
                p.button(&[when(self.whole, "on")], Act::Do(Ask::Level), |p| p.text("Level"));
            });
        });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[common::STYLE, STYLE], letters: [5.0, 6.0], look: &[common::LOOK, LOOK] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if self.look.is_none() && c.frame % 8 == 0 {
            self.look = look::live(&Source { vram: &c.vdp.vram[..], cram: &c.vdp.cram, reg: &c.vdp.reg[..] });
        }
        View::after_frame(&mut self.watched.view, &Machine { rom: c.rom, ram: c.ram, vdp: c.vdp });
        if self.watched.after_frame(c) {
            if let Some(views) = self.watched.seen() {
                self.sheet.update(&views.map);
            }
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            "view" => Now::Chosen(if self.whole { "Level" } else { "Follow" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        let Some(views) = self.watched.seen() else { return };
        for icon in views.find.icons.values() {
            let wide = icon.width as usize;
            shelf.add(&named(icon), wide, icon.height as usize, |x, y| {
                let at = (y * wide + x) * 4;
                [icon.pixels[at], icon.pixels[at + 1], icon.pixels[at + 2], icon.pixels[at + 3]]
            });
        }
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        match self.watched.seen() {
            Some(views) if views.map.on => self.map(p, views, room),
            _ => p.el("div", &["eccomap"], |p| p.say("div", &["note"], common::NO_MAP)),
        }
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        if ask != Ask::Map {
            self.whole = ask == Ask::Level;
            self.view.zoom_to(self.whole);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.watched.view.forget();
        // The next scheduled read may still be several frames away.
        if let Some(views) = self.watched.seen_mut() {
            *views = JrViews::default();
        }
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
