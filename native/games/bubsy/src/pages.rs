// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Bubsy: the ground of the whole chapter in the game's own tiles, where Bubsy is on it, the yarn
//! still to get and the way out; the yarn and the way out only when the player asks for them.

use crate::map::{same_code, Ground, CAMERA_X, CAMERA_Y, CHAPTER};
use crate::resting::asleep;
use mdpages::artmap::Facts;
use mdpages::map::{At, Follow, Map, Open};
use mdpages::ui::{contrast, when, Gesture, Look, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::stagemap::StageMap;
use shared::watched::Watched;
use shared::{Bytes, View};
use std::cell::Cell;

/// Bubsy's feet, in the chapter.
const PLAYER_X: i32 = 0x00;
const PLAYER_Y: i32 = 0x04;
/// Kinds of things: up to this one every kind is yarn; and the sign at the chapter's end.
const YARN: i32 = 0x19;
const WAY_OUT: i32 = 0x1e;
/// The name in `Kept` of the player's choice to see the yarn and the end sign.
const MARKS: &str = "marks";

const STYLE: &str = "
.bub { display: flex; flex-direction: column; height: 100%; font-size: calc(5.4 * var(--mm)); line-height: 1.15; color: #ffffff; }
.bub .room { flex: 1; min-height: 0; }
.bub .key { flex: none; display: flex; align-items: center; justify-content: space-around; height: calc(7.5 * var(--mm)); }
.bub .key span { display: flex; align-items: center; gap: .4em; }
.bub i { display: inline-block; box-sizing: border-box; width: .8em; height: .8em; border: .12em solid #000000; border-radius: .4em; background: #ffe14a; }
.bub .he i { background: #ff4a3d; border-color: #ffffff; }
.bub .sign { width: 1.1em; height: 1.1em; background: #4dff88; }
.bub .count i { display: none; }
.bub button { flex: none; min-height: calc(12 * var(--mm)); box-sizing: border-box; font-weight: bold; color: #ffffff; background: #4a2a86; border: 2px solid #cdb4ff; border-radius: .4em; }
.bub button.on { background: #1c4a2c; border-color: #5dff8a; }
.bub .wait { padding: 1em; }
";

const THEMED: &str = "
.look .bub { color: var(--gs-text); }
.look .bub .key { flex-wrap: wrap; height: auto; min-height: calc(7.5 * var(--mm)); }
.look .bub .key span { flex: none; }
.look .bub button { color: var(--gs-text); background: var(--gs-back); border-color: var(--gs-text); border-radius: 0; }
.look .bub button.on { color: var(--gs-back); background: var(--gs-text); }
";

pub struct Place {
    pub chapter: i32,
    /// The middle of Bubsy, and the console's picture, in pixels of the chapter.
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
    /// Places of the yarn still to get, across and down in turn, and of the way out.
    pub yarn: Vec<i32>,
    pub out: Vec<i32>,
}
say::fields!(Place { chapter, x, y, screen_x, screen_y, yarn, out });

fn place(ram: &[u8]) -> Option<Place> {
    Ground::read(ram)?;
    let (mut yarn, mut out) = (Vec::new(), Vec::new());
    asleep(ram, 0, 0x7f00, |_, x, y, kind| match kind >> 8 {
        ..=YARN => yarn.extend([x, y]),
        WAY_OUT => out.extend([x, y]),
        _ => {}
    });
    Some(Place {
        chapter: ram.u16(CHAPTER),
        x: ram.u16(PLAYER_X),
        y: ram.s16(PLAYER_Y) - 20,
        screen_x: ram.u16(CAMERA_X),
        screen_y: ram.u16(CAMERA_Y),
        yarn,
        out,
    })
}

pub struct Seen {
    pub at: Option<Place>,
}
say::fields!(Seen { at });

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { at: place(ram) }
    }
}

fn key(chapter: i32) -> String {
    format!("chapter {chapter}")
}

/// The ground alone: what is behind it moves at a speed of its own.
#[derive(Default)]
struct Land {
    ground: Option<Ground>,
}

impl Facts for Land {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        self.ground = Ground::read(c.ram);
        key(Bytes::u16(c.ram, CHAPTER))
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        self.ground.map(|g| g.size().map(|n| n as usize))
    }

    fn in_play(&mut self, c: &Console) -> bool {
        let camera = [CAMERA_X, CAMERA_Y].map(|at| Bytes::s16(c.ram, at));
        same_code(c.rom) && self.ground.is_some_and(|g| g.on_screen(c.vdp, c.ram, c.rom, camera))
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        self.ground.map_or(0, |g| g.entry(c.ram, c.rom, x, y)) as u16
    }
}

fn marks(pen: &mut Pen, map: &At, at: &Place, room: &Room, show: bool) {
    let (mm, dot) = (room.unit, room.ratio);
    // A round mark with a rim half inside and half outside it.
    let round = |pen: &mut Pen, [x, y]: [i32; 2], radius: f32, fill: [u8; 4], rim: [u8; 4]| {
        let ([x, y], r) = (map.to([x as f32, y as f32]), radius * mm);
        let half = (r * 0.4).max(dot) / 2.0;
        pen.circle(x, y, r + half, 0.0, rim);
        pen.circle(x, y, r - half, 0.0, fill);
    };
    let (yarn, out): (&[i32], &[i32]) = if show { (&at.yarn, &at.out) } else { (&[], &[]) };
    for &yarn in yarn.as_chunks::<2>().0 {
        round(pen, yarn, 0.7, [0xff, 0xe1, 0x4a, 255], [0, 0, 0, 255]);
    }
    for &[x, y] in out.as_chunks::<2>().0 {
        let [x, y] = map.to([x as f32, y as f32]);
        pen.fill(x - 2.3 * mm, y - 2.3 * mm, 4.6 * mm, 4.6 * mm, [0, 0, 0, 255]);
        pen.fill(x - 2.0 * mm, y - 2.0 * mm, 4.0 * mm, 4.0 * mm, [0x4d, 0xff, 0x88, 255]);
    }
    map.frame(pen, [at.screen_x, at.screen_y, 256, 224].map(|n| n as f32), 1.5 * dot, [255; 4]);
    round(pen, [at.x, at.y], 1.6, [0xff, 0x4a, 0x3d, 255], [255; 4]);
}

/// A straight bearing to one known sign, never a suggested path through the tunnels.
fn sign_bearing(map: &At, at: &Place) -> Option<f32> {
    let &[x, y] = at.out.as_slice() else { return None };
    let player = map.to([at.x as f32, at.y as f32]);
    let sign = map.to([x as f32, y as f32]);
    if !map.inside(player) || map.inside(sign) {
        return None;
    }
    // Both points must be on the chapter's land even when the sign is outside the view.
    map.place(player)?;
    map.place(sign)?;
    Some((sign[1] - player[1]).atan2(sign[0] - player[0]).to_degrees())
}

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// The yarn and the end sign, on the map.
    Marks,
}

type P<'a> = Page<'a, Act<Ask>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    map: StageMap<Land>,
    look: Option<Look>,
    // The map paints first. Put its bearing in the key so it cannot hide a landing.
    bearing: Cell<Option<f32>>,
    show: bool,
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(ratio: f32, run: u32) -> Pages {
        let map = StageMap::new(Land::default(), ratio, run);
        Pages { watched: Watched::new(Reader), map, look: None, bearing: Cell::new(None), show: false }
    }

    pub fn with_rom(mut self, rom: &[u8]) -> Self {
        self.look = crate::card::read(rom);
        self
    }

    /// Takes up what the player chose before; without a choice the marks are not shown. The page opens in the
    /// colours of the last time, on this copy's own letters.
    pub(crate) fn choose(&mut self, kept: &Kept) {
        self.show = kept.is_on(MARKS, false);
        let Some((look, last)) = self.look.as_mut().zip(kept.get("look").and_then(Look::read)) else { return };
        // An entry still clear: no card has shown its colours.
        if last.palette[15][3] != 0 && contrast(last.text, last.back) >= 4.5 {
            (look.text, look.back, look.palette) = (last.text, last.back, last.palette);
        }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[THEMED] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if let Some(look) = &mut self.look {
            crate::card::ink(c, look);
        }
        self.map.after_frame(c);
        self.watched.after_frame(c);
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            MARKS => Now::Chosen(if self.show { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(v) = self.watched.seen() else { return };
        p.el("div", &["bub"], |p| {
            let here = v.at.as_ref().and_then(|at| Some((at, self.map.picture(&key(at.chapter))?)));
            let Some((at, picture)) = here else { return p.say("div", &["wait"], "Waiting for the chapter map.") };
            let show = self.show;
            p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
                // It opens with the whole height of the chapter, round Bubsy.
                let land = &picture.land;
                let open = Open::At((pen.height / land.height() as f32).max(pen.width / land.width() as f32));
                let target = Some([at.x as f32, at.y as f32]);
                let map = Map { follow: Follow::After(4.0), ..Map::new(&picture.key, land, target, open) };
                self.map.view().draw(pen, room.now, &map, |pen, to| {
                    self.bearing.set(if show { sign_bearing(to, at) } else { None });
                    marks(pen, to, at, &room, show);
                });
            });
            p.el("div", &["key"], |p| {
                let mut entry = |class: &str, text: &str| {
                    p.el("span", &[class], |p| {
                        p.el("i", &[], |_| {});
                        p.say("b", &[], text);
                    });
                };
                entry("he", "Bubsy");
                // Without the marks there is no dot to explain: the count alone.
                entry(if show { "yarn" } else { "count" }, &format!("Yarn left: {}", at.yarn.len() / 2));
                if show && !at.out.is_empty() {
                    p.el("span", &[], |p| {
                        p.ornament(&["sign"], |pen| {
                            if let Some(angle) = self.bearing.take() {
                                let centre = [pen.width * 0.5, pen.height * 0.5];
                                let length = pen.width.min(pen.height) * 0.6;
                                mdpages::signs::arrow(pen, centre, angle, length);
                            }
                        });
                        p.say("b", &[], "End sign");
                    });
                }
            });
            let words = if show { "Hide marks" } else { "Show marks" };
            p.button(&[when(show, "on")], Act::Do(Ask::Marks), |p| p.text(words));
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        // Only the button makes a choice to keep, not a tap on the map.
        if ask == Ask::Marks {
            self.show = !self.show;
            kept.turn(MARKS, self.show);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.map.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_marks_wait_to_be_asked_for() {
        let chosen = |words: &str| Now::Chosen(words.into());
        let mut kept = Kept::default();
        let mut pages = Pages::new(1.0, 0);
        pages.choose(&kept);
        pages.ask(Ask::Map, &mut kept);
        assert_eq!(pages.added_now(MARKS), chosen("Off"));
        assert_eq!(kept.get(MARKS), None);
        pages.ask(Ask::Marks, &mut kept);
        let mut again = Pages::new(1.0, 0);
        again.choose(&kept);
        assert_eq!(again.added_now(MARKS), chosen("On"));
    }
}
