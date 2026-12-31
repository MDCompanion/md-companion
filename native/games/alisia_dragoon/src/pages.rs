// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Alisia Dragoon: the player's figures, what the find in sight would change, and the four beasts,
//! each called by a tap.

use crate::caller::CALL;
use crate::sprites::places;
use crate::status::{bars, Beast, Reader, Status, STRENGTH};
use mdpages::ui::{when, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wish};
use shared::watched::Watched;

/// Narrower than this many millimetres, a beast's figures stand under one another.
const NARROW: f32 = 120.0;

const STYLE: &str = "
.ad { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.4); height: 100%; box-sizing: border-box; padding: calc(var(--mm) * 1.2); font-size: calc(var(--mm) * 5); line-height: 1.12; color: #f3ead2; }
.ad b { color: #ffffff; }
.ad .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.15em 0.9em; padding: 0 0.3em; }
.ad .pair { display: flex; align-items: center; gap: 0.35em; white-space: nowrap; }
.ad .find { display: flex; flex-wrap: wrap; gap: 0 0.6em; padding: 0.25em 0.5em; border-radius: calc(var(--mm)); background: #7a4a08; font-size: calc(var(--mm) * 5.6); color: #ffffff; }
.ad .find.idle { background: #3a3346; }
.ad .beasts { flex: 1; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.4); min-height: 0; }
.ad .beast { flex: 1 0 auto; display: flex; flex-direction: column; justify-content: center; gap: 0.15em; margin: 0; padding: 0.2em 0.5em; color: #f3ead2; text-align: left; background: #141b3c; border: 2px solid #4d5fae; border-radius: calc(var(--mm) * 1.2); }
.ad .beast.out { background: #4a2c08; border-color: #f0b63a; }
.ad .beast.fallen { background: #2a1218; border-color: #a03540; }
.ad .line { display: flex; align-items: center; justify-content: space-between; gap: 0.8em; }
.ad .name { font-size: calc(var(--mm) * 6); font-weight: bold; color: #ffffff; flex: 1; }
.ad .meter { display: flex; align-items: center; gap: 0.4em; }
.ad .level { flex: 1; min-width: 0; }
.ad .life { width: calc(var(--mm) * 24); height: 0.7em; flex: none; }
.ad .power { width: calc(var(--mm) * 18); height: 0.62em; flex: none; }
";

/// With the game's letters: its black ground and white, square boxes, and lines that wrap for the larger letters. The
/// colours of a beast that is out or fallen and of a find keep their meaning, on their lines.
const LOOK: &str = "
.look .ad { padding: 0; gap: calc(var(--mm) * 0.8); line-height: 1.2; color: var(--gs-text); background: var(--gs-back); }
.look .ad b, .look .ad .name { color: var(--gs-text); }
.look .ad .beasts { gap: calc(var(--mm) * 0.8); }
.look .ad .line { flex-wrap: wrap; gap: 0 0.8em; }
.look .ad .name { flex: 1 0 auto; }
.look .ad .find { color: var(--gs-text); background: var(--gs-back); border: 2px solid #f0b63a; border-radius: 0; }
.look .ad .find.idle { background: var(--gs-back); border-color: var(--gs-text); }
.look .ad .beast { color: var(--gs-text); background: var(--gs-back); border-color: var(--gs-text); border-radius: 0; }
.look .ad .beast.out { background: var(--gs-back); border-color: #f0b63a; }
.look .ad .beast.fallen { background: var(--gs-back); border-color: #ee6a4a; }
";

/// What can be pressed: a beast to call.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Call(i32),
}

pub struct Pages {
    pub watched: Watched<Reader>,
    asked: Option<i32>,
    /// Whether the cartridge is the one whose menu is known.
    known: bool,
    /// The capitals, once the menu has shown them or as an earlier run kept them.
    look: Option<Look>,
    /// The menu that stands now was read and refused.
    refused: bool,
}

impl Default for Pages {
    fn default() -> Pages {
        Pages { watched: Watched::new(Reader), asked: None, known: false, look: None, refused: false }
    }
}

impl Pages {
    pub fn new(kept: &Kept, rom: &[u8]) -> Pages {
        // Only the US cartridge's menu was read; `begin` tells it from the other two.
        let known = places(rom).is_some_and(|p| p.begin == 0x45c8);
        let look = kept.get("look").filter(|_| known).and_then(Look::read);
        Pages { known, look, ..Pages::default() }
    }
}

type P<'a> = Page<'a, Act<Ask>>;

/// A bar of life for every four quarters of `most`, `now` of them full.
fn life(p: &mut P, now: i32, most: i32) {
    p.ornament(&["life"], move |pen| {
        let cells = (most + 3) / 4;
        let wide = (pen.width / cells.max(1) as f32).min(pen.height * 2.4);
        for i in 0..cells {
            let x = i as f32 * wide;
            pen.fill(x, 0.0, wide - 2.0, pen.height, [0x50, 0x4c, 0x48, 255]);
            let part = (now - i * 4).clamp(0, 4) as f32;
            pen.fill(x, 0.0, (wide - 2.0) * part / 4.0, pen.height, [0xee, 0x6a, 0x4a, 255]);
        }
    });
}

fn health(p: &mut P, now: i32, most: i32) {
    life(p, now, most);
    p.say("b", &[], &format!("{} of {}", bars(now), bars(most)));
}

fn card(p: &mut P, i: i32, beast: &Beast, narrow: bool) {
    let classes = [when(beast.out && !beast.fallen, "out"), when(beast.fallen, "fallen"), "beast"];
    let inside = |p: &mut P| {
        let name = |p: &mut P| p.say("span", &["name"], beast.name);
        if beast.fallen {
            p.el("div", &["line"], name);
            return p.say("div", &[], "Fallen: only a Revival brings it back");
        }
        let state = if beast.out { "With you" } else { "Tap to call" };
        let meter = |p: &mut P| p.el("span", &["meter"], |p| health(p, beast.life, beast.most));
        p.el("div", &["line"], |p| {
            name(p);
            if !narrow {
                meter(p);
            }
            p.say("span", &[], state);
        });
        if narrow {
            meter(p);
        }
        p.el("div", &["line"], |p| {
            p.el("span", &["level"], |p| {
                p.say("b", &[], &format!("Level {}", beast.level));
                match &beast.next {
                    Some(next) => p.say("span", &[], &format!(" Next: {next}")),
                    None => p.say("span", &[], &format!(" Its best: {}", beast.does)),
                }
            });
            if !narrow {
                p.el("span", &["meter"], |p| {
                    p.say("span", &[], "Strength");
                    let full = beast.strength as f32 / STRENGTH as f32;
                    p.ornament(&["power"], move |pen| {
                        pen.fill(0.0, 0.0, pen.width, pen.height, [0x50, 0x4c, 0x48, 255]);
                        pen.fill(0.0, 0.0, pen.width * full, pen.height, [0xf0, 0xb6, 0x3a, 255]);
                    });
                });
            }
        });
    };
    if beast.fallen {
        p.el("div", &classes, inside);
    } else {
        p.button(&classes, Act::Do(Ask::Call(i)), inside);
    }
}

fn page(p: &mut P, game: &Status, narrow: bool) {
    p.el("div", &["top"], |p| {
        p.el("span", &["pair"], |p| {
            p.say("span", &[], "You");
            health(p, game.life, game.most);
        });
        p.el("span", &["pair"], |p| {
            p.say("span", &[], "Thunder");
            p.say("b", &[], &format!("level {}, harm {}", game.thunder, game.harm));
        });
        p.el("span", &["pair"], |p| {
            p.say("span", &[], "Continues");
            p.say("b", &[], &game.continues.to_string());
        });
    });
    if let Some(find) = &game.find {
        p.el("div", &["find", when(find.idle, "idle")], |p| {
            p.say("b", &[], find.name);
            p.say("span", &[], &find.effect);
        });
    }
    p.el("div", &["beasts"], |p| {
        for (i, beast) in (0..).zip(&game.beasts) {
            card(p, i, beast, narrow);
        }
    });
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.0, 6.0], look: &[LOOK] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if self.known && self.look.is_none() {
            self.look = crate::look::watch(c.vdp, c.frame, &mut self.refused);
        }
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("beasts", "Beasts")]
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let narrow = room.units() < NARROW;
        p.el("div", &["ad"], |p| match self.watched.seen().and_then(|seen| seen.game.as_ref()) {
            Some(game) => page(p, game, narrow),
            None => p.say("div", &[], "Start a game to see your four beasts."),
        });
    }

    fn ask(&mut self, Ask::Call(beast): Ask, _kept: &mut Kept) -> Option<&'static str> {
        self.asked = Some(beast);
        None
    }

    fn wish(&mut self) -> Option<Wish> {
        self.asked.take().map(|beast| Wish::Press { what: CALL, numbers: [beast, 0] })
    }
}
