// SPDX-License-Identifier: GPL-3.0-only
//! The map of a whole level for the pages of the Ecco games on CD, with Ecco and the console's picture on it. Their second
//! processor runs the cartridge's program, so the cartridge's reader makes the map: `Machine::rom` is Program RAM here and
//! `Machine::ram` Word RAM. It is there only while both planes hold what it says, cell for cell.

use super::chart::{Status, Swim, Views};
use super::heard::{self, Heard};
use super::pages::{self as common, Sheet};
use super::Ecco;
use crate::watched::Watched;
use crate::View;
use mdpages::map::{Follow, Map, MapView, Open};
use mdpages::ui::{when, Page};
use mdpages::{Act, Console, Room};
use widescreen::Machine;

/// Pixels of the level across and down the map as it opens, and the seconds until it goes back to Ecco.
const NEAR: [f32; 2] = [960.0, 512.0];
const HOLD: f64 = 4.5;

pub struct Whole<E: Ecco> {
    watched: Watched<Swim<E>>,
    sheet: Sheet,
    pub view: MapView,
}

fn percentage(value: f64) -> String {
    let text = common::percent(value);
    if value > 0.0 && text == "0%" { "<1%".into() } else { text }
}

impl<E: Ecco> Whole<E> {
    /// `ratio` is that of the screen. `status` is given Word RAM in the place of work RAM and no cartridge.
    pub fn new(ratio: f32, status: fn(rom: &[u8], ram: &[u8]) -> Status) -> Self {
        Whole { watched: Watched::new(Swim::new(status)), sheet: Sheet::new(1), view: MapView::new(ratio) }
    }

    /// A saved state was loaded, or a rewind ended.
    pub fn forget(&mut self) {
        self.watched.view.chart.forget();
    }

    /// After every frame, for a page that has Word RAM and Program RAM. True when the map was read anew.
    pub fn after_frame(&mut self, c: &Console) -> bool {
        View::after_frame(&mut self.watched.view, &Machine { rom: c.more, ram: c.ram, vdp: c.vdp });
        let fresh = self.watched.after_frame(c);
        if let Some(views) = self.watched.seen().filter(|_| fresh) {
            self.sheet.update(&views.map);
        }
        fresh
    }

    /// The level's name with the meters, and the map. False when there is no map to show.
    pub fn page<'a, A: Clone + PartialEq>(&'a self, pan: A, heard: Option<&'a Heard>, room: Room<'a>, p: &mut Page<'a, Act<A>>) -> bool {
        self.page_with_numbers(pan, heard, true, None, room, p)
    }

    pub fn numbers<'a>(&self, heard: &'a Heard) -> Option<heard::Numbers<'a>> {
        let Views { map, status: Some(s) } = self.watched.seen()? else { return None };
        let (key, _) = self.sheet.land()?;
        if !map.on || map.at.is_none() || map.key.as_deref() != Some(key) { return None }
        heard.numbers(s.level, [map.level_width, map.level_height])
    }

    /// `log`: Status shows the words of the clues.
    pub fn page_with_numbers<'a, A: Clone + PartialEq>(&'a self, pan: A, heard: Option<&'a Heard>, log: bool,
        numbers: Option<heard::Numbers<'a>>, room: Room<'a>, p: &mut Page<'a, Act<A>>) -> bool {
        let Some(Views { map: chart, status: Some(s) }) = self.watched.seen() else { return false };
        if self.sheet.land().is_none() {
            return false;
        }
        p.el("div", &["head"], |p| {
            p.say("b", &[], &common::level_name(s));
            let low = when(s.air.min(s.health) < common::LOW, "low");
            p.say("b", &[low], &format!("Air {} · Health {}", percentage(s.air), percentage(s.health)));
        });
        p.grip(&[], Act::Do(pan), move |pen| {
            let Some((key, land)) = self.sheet.land() else { return };
            let step = self.sheet.step();
            let near = step * (pen.width / NEAR[0]).min(pen.height / NEAR[1]);
            let fit = (pen.width / chart.width as f32).min(pen.height / chart.height as f32);
            let map = Map { follow: Follow::After(HOLD), ..Map::new(key, land, common::target(chart, step), Open::At(near.max(fit))) };
            self.view.draw(pen, room.now, &map, |pen, at| {
                common::screen(pen, at, chart, step, &room);
                if let Some(heard) = heard {
                    heard::squares(pen, at, heard, step, &room);
                }
                if let (Some(numbers), Some(target)) = (&numbers, at.target) {
                    let [ex, ey] = at.to(target);
                    numbers.draw(pen, at, step, &room, |[x, y], half| {
                        let clear = half + 6.5 * room.unit;
                        if (x - ex).abs() <= clear && (y - ey).abs() <= clear { return true }
                        let Some(s) = chart.screen else { return false };
                        let [l, t] = at.to([s.x, s.y].map(|n| n as f32 / step));
                        let [r, b] = at.to([s.x + s.width, s.y + s.height].map(|n| n as f32 / step));
                        let pad = half + room.ratio.max(1.0);
                        x >= l - pad && x <= r + pad && y >= t - pad && y <= b + pad
                            && (x <= l + pad || x >= r - pad || y <= t + pad || y >= b - pad)
                    });
                }
                common::ecco(pen, at, chart, (5.5 * room.unit).round());
            });
        });
        p.say("div", &[], &legend(heard.is_some_and(|h| h.places().next().is_some()), log));
        true
    }
}

/// The line under the map. `squares`: at least one speaker's square is on it.
fn legend(squares: bool, log: bool) -> String {
    let squares = match (squares, log) {
        (false, _) => "",
        (true, true) => " Squares: clues heard, on the Status page.",
        (true, false) => " Squares: where speakers were.",
    };
    format!("Arrow: Ecco. White box: your screen.{squares}")
}

#[test]
fn the_legend_names_status_only_when_it_has_the_clues() {
    let base = "Arrow: Ecco. White box: your screen.";
    assert_eq!(legend(false, true), base);
    assert_eq!(legend(false, false), base);
    assert_eq!(legend(true, true), format!("{base} Squares: clues heard, on the Status page."));
    assert_eq!(legend(true, false), format!("{base} Squares: where speakers were."));
}
