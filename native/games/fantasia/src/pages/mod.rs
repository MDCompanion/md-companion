// SPDX-License-Identifier: GPL-3.0-only
//! The second screen: the notes of this world with the part of it as a map, and how notes are counted.

mod art;
mod draw;

use crate::level::same_code;
use crate::view::{Place, Reader};
use art::Art;
use mdpages::artmap::{Builder, Pace};
use mdpages::map::{Folding, Follow, Map, MapView, Open};
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::watched::Watched;

/// The name under which the button is kept.
const SHOW: &str = "notesShown";
/// Between two pieces of a folded part.
const SEAM: [u8; 4] = [0x4a, 0x5a, 0xa8, 0xff];

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Show,
    /// The map: dragged and pinched.
    Map,
}

type P<'a> = Page<'a, Act<Ask>>;

/// The record of the button in earlier versions: one byte.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&shown) = record("notes-shown").as_deref().and_then(<[u8]>::first) {
        kept.fill(SHOW, if shown == 1 { "on" } else { "off" });
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    art: Builder<Art>,
    view: MapView,
    show: bool,
    /// Whether the cartridge has the code that the pages read by; None until it was seen.
    tables: Option<bool>,
    look: Option<Look>,
}

impl Pages {
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader::default()),
            art: Builder::new(Art::default(), Pace::default(), run),
            view: MapView::new(ratio),
            show: kept.is_on(SHOW, false),
            tables: None,
            look: None,
        }
    }

    /// The letters, for the first page already.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look = crate::look::read(rom);
        self
    }

    fn top<'a>(p: &mut P<'a>, at: &'a Place, own: bool) {
        let Some(notes) = &at.notes else {
            return p.el("div", &["fa-row"], |p| {
                p.say("div", &[], "Note goal unavailable");
                p.say("div", &[], &draw::spells(at.magic));
            });
        };
        p.el("div", &["fa-count"], |p| {
            p.say("div", &[], &format!("Notes earned {}", notes.have));
            for n in 0..notes.need {
                p.el("i", if n < notes.have { &["fa-note", "won"] } else { &["fa-note"] }, |_| {});
            }
            p.say("div", &[], &format!("World goal {}", notes.need));
        });
        p.el("div", &["fa-row"], |p| {
            let want: &[&str] = if notes.have >= notes.need { &["fa-want", "enough"] } else { &["fa-want"] };
            p.say("div", want, &draw::wanting(notes, own));
            p.say("div", &[], &draw::spells(at.magic));
        });
    }

    /// Where the player is, the button, and once asked for the key to the marks.
    fn words<'a>(&'a self, p: &mut P<'a>, at: &'a Place, own: bool) {
        p.el("div", &["fa-row", "tall"], |p| {
            p.el("div", &[], |p| {
                for line in draw::place_name(at, own).lines() {
                    p.say("div", &[], line);
                }
            });
            if !at.spots.is_empty() || at.stones.iter().any(|s| s.unseen) {
                let (names, words): (&[&str], _) = if self.show {
                    (&["fa-button", "on"], "Hide notes and doors")
                } else {
                    (&["fa-button"], "Show notes and doors")
                };
                p.button(names, Act::Do(Ask::Show), |p| p.text(words));
            }
        });
        if !self.show {
            return;
        }
        p.el("div", &["fa-key"], |p| {
            for (kind, mark, words) in draw::key(at, own) {
                p.el("div", &["fa-line"], |p| {
                    p.say("div", &["fa-mark", kind], mark);
                    p.say("div", &[], &words);
                });
            }
        });
    }

    fn map<'a>(&'a self, p: &mut P<'a>, at: &'a Place, room: Room<'a>) {
        let part = format!("{}#", art::key(at.world, at.part));
        let own = room.look.is_some();
        let made = self.art.picture().filter(|made| made.key.starts_with(&part));
        p.el("div", &["fa"], |p| {
            p.el("div", &["fa-top"], |p| Self::top(p, at, own));
            p.el("div", &["fa-room"], |p| {
                let Some(made) = made else {
                    return p.say("div", &["fa-wait"], if own { "Drawing the map..." } else { "Drawing the map…" });
                };
                p.grip(&["fa-map"], Act::Do(Ask::Map), move |pen| {
                    // The part is shown whole. A pinch or the wheel changes that until the next one.
                    let target = [at.x as f32, at.y as f32];
                    let map = Map {
                        follow: Follow::After(4.0),
                        fold: Folding::Far,
                        seam: SEAM,
                        ..Map::new(&made.key, &made.land, Some(target), Open::Fit)
                    };
                    self.view.draw(pen, room.now, &map, |pen, on| draw::marks(pen, on, room, at, self.show, target));
                });
            });
            p.el("div", &["fa-words"], |p| self.words(p, at, own));
        });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[draw::STYLE], letters: [5.2, 7.5], look: &[crate::look::STYLE] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.tables.get_or_insert_with(|| same_code(c.rom));
        self.art.after_frame(c);
        self.watched.after_frame(c);
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            _ if self.tables != Some(true) => Now::Absent,
            "show" => Now::Chosen(if self.show { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("notes", "Notes and map"), ("rules", "How notes count")].map(|(id, title)| Entry::new(id, title)).into()
    }

    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.at.as_ref()?;
        Some(Wanted { page: "notes", scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let at = self.watched.seen().and_then(|v| v.at.as_ref());
        match (id, at) {
            ("rules", Some(at)) => p.el("div", &["fa", "rules"], |p| {
                let Some(notes) = &at.notes else { return p.say("div", &["fa-wait"], "Note goal unavailable") };
                for (head, text) in draw::rules(notes, room.look.is_some()) {
                    p.el("div", &[], |p| {
                        p.say("div", &["fa-head"], &head);
                        p.say("div", &["fa-text"], &text);
                    });
                }
            }),
            (_, Some(at)) => self.map(p, at, room),
            (id, None) => {
                let words = if id == "rules" {
                    "Enter a world to see how notes count."
                } else {
                    "Enter a world to see its map and note target."
                };
                p.el("div", &["fa"], |p| p.say("div", &["fa-wait"], words));
            }
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Show {
            self.show ^= true;
            kept.turn(SHOW, self.show);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.watched = Watched::new(Reader::default());
        self.art.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}
