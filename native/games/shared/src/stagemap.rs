// SPDX-License-Identifier: GPL-3.0-only
//! The Map page of the Illusion games: a stage in the game's own art, the player on it, and a frame round what the console
//! shows. A long, low stage is folded into rows until it is pinched larger.

use mdpages::artmap::{Builder, Facts, Pace, Picture};
use mdpages::console::is_dark;
use mdpages::map::{Follow, Folding, Map, MapView, Open};
use mdpages::ui::{Colour, Gesture, Page};
use mdpages::{Act, Console, Room};

/// Where the player is in the stage.
pub struct Place {
    /// The stage, as `Facts::key` names it.
    pub key: String,
    /// The player's middle, and the corner of the console's picture.
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
}
say::fields!(Place { key, x, y, screen_x, screen_y });

/// Pixels of the stage across the page as it opens.
const ACROSS: f32 = 1024.0;
/// Seconds until the map goes back to the player.
const HOLD: f64 = 4.0;
/// Of the player's dot, in layout units.
const RADIUS: f32 = 2.1;
const PLAYER: Colour = [0xff, 0x4a, 0x3d, 255];

pub const STYLE: &str = "
.stagemap { display: flex; flex-direction: column; height: 100%; font-size: calc(5.4 * var(--mm)); line-height: 1.3; color: #ffffff; }
.stagemap .room { flex: 1; min-height: 0; }
.stagemap .wait { padding: 1em; }
";

pub struct StageMap<F> {
    builder: Builder<F>,
    view: MapView,
    /// The stage is on the screen.
    playing: bool,
    /// The text where there is no stage to show, and while the picture is being made.
    pub words: [&'static str; 2],
}

impl<F: Facts> StageMap<F> {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(facts: F, ratio: f32, run: u32) -> StageMap<F> {
        let words = ["Maps appear in scrolling stages.", "Drawing the stage…"];
        StageMap { builder: Builder::new(facts, Pace::default(), run), view: MapView::new(ratio), playing: false, words }
    }

    pub fn after_frame(&mut self, c: &Console) {
        self.playing = !is_dark(c.vdp) && self.builder.facts.in_play(c);
        self.builder.after_frame(c);
    }

    /// A saved state was loaded, or a rewind ended.
    pub fn reset(&mut self) {
        self.builder.reset();
    }

    pub fn moved(&self, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    pub fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }

    /// For a page that draws its own map of the stage.
    pub fn view(&self) -> &MapView {
        &self.view
    }

    /// The picture of the stage `key`, while it is on the screen.
    pub fn picture(&self, key: &str) -> Option<&Picture> {
        self.built(key).filter(|_| self.playing)
    }

    /// The same also while the stage is not on the screen, for a page that keeps showing its map.
    pub fn built(&self, key: &str) -> Option<&Picture> {
        let here = |p: &&Picture| p.key.rsplit_once('#').is_some_and(|(of, _)| of == key);
        self.builder.picture().filter(here)
    }

    /// `ask`: what the page asks for when the map is dragged or pinched.
    pub fn page<'a, A: Clone + PartialEq>(&'a self, p: &mut Page<'a, Act<A>>, room: Room<'a>, at: Option<&'a Place>, ask: A) {
        p.el("div", &["stagemap"], |p| {
            let Some(at) = at else {
                return p.say("div", &["wait"], self.words[0]);
            };
            let Some(picture) = self.picture(&at.key) else {
                return p.say("div", &["wait"], self.words[1]);
            };
            p.grip(&["room"], Act::Do(ask), move |pen| {
                let open = Open::At(pen.width / ACROSS);
                let target = Some([at.x as f32, at.y as f32]);
                let map = Map { follow: Follow::After(HOLD), fold: Folding::Far, ..Map::new(&picture.key, &picture.land, target, open) };
                self.view.draw(pen, room.now, &map, |pen, to| {
                    to.frame(pen, [at.screen_x as f32, at.screen_y as f32, 320.0, 224.0], 1.5 * room.ratio, [255; 4]);
                    let Some(player) = to.target else { return };
                    let radius = RADIUS * room.unit;
                    let [x, y] = to.mark(player, radius);
                    pen.circle(x, y, radius + room.ratio / 2.0, 0.0, [0, 0, 0, 255]);
                    pen.circle(x, y, radius - room.ratio / 2.0, 0.0, PLAYER);
                });
            });
        });
    }
}
