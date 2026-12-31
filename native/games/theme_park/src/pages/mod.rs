// SPDX-License-Identifier: GPL-3.0-only
//! Theme Park's second screen: the park's figures and map, its rides and bank, and the pages that speak before money is
//! spent and before things go wrong. A tap on the map moves the game's pointer there.
//!
//! In the game's own look the pages have the white capitals that the game writes over its park and menus, on the black of
//! their shadow. The game draws no boxes round its words, so what can be pressed is outlined in the letters' white.

mod advice;
mod choose;
mod park;

pub use advice::Topic;
pub use choose::List;

use crate::guide::{read_guide, Guide};
use crate::park::{read_park, Park};
use choose::Choice;
use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::{Look, Tap};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted, Wish};
use std::cell::Cell;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The park's map in place of its figures, and back.
    Figures,
    Map,
    /// One kind of ground on the map, shown or not: its letter in `Park::plan`.
    Key(char),
    List(List),
    Pick(i32),
    /// The map of the visitors who want one thing.
    Want(&'static str),
    Back,
    Topic(Topic),
    /// What research brings next: shown or not.
    Next,
}

/// Names in `Kept`.
const NEXT: &str = "next";
/// Frames between two looks at the memory.
const EVERY: u64 = 4;

/// The ROM holds the font that stays in video memory from tile $7A0 on (code c is tile $7A0 + c), and its palette line.
const FONT_AT: usize = 0x10dd20;
const LINE_AT: usize = 0x70fb4;

/// Capitals in colour 6 with a shadow in colour 1, the black the pages stand on; colour 0 is see-through. Codes `&` and
/// `@` hold a low bar rather than their marks.
const LOOK: StyleFacts = StyleFacts {
    text: 6,
    back: 1,
    shadows: &[0],
    // No frame: nine tiles that stay empty.
    frame: Some([0x2100, 0x2101, 0x2102, 0x2103, 0x2104, 0x2105, 0x2106, 0x2107, 0x2108]),
    frame_line: Some(1),
    capitals: true,
    accept: |look| look.back == [0, 0, 0, 255] && mdpages::ui::contrast(look.text, look.back) >= 7.0,
    ..StyleFacts::new(0x7a0, 0x5a, |code| match code {
        0x26 | 0x40 => None,
        0x21..=0x5a => Some(code as u8 as char),
        _ => None,
    })
};

const SHEET: &str = "
.tp { height: 100%; box-sizing: border-box; overflow: auto; color: #dfe4ec; font-size: calc(var(--mm) * 4.6); line-height: calc(var(--mm) * 5.8); }
.tp h3 { margin: 0 0 var(--mm) 0; color: #f6ce67; font-size: calc(var(--mm) * 5.8); line-height: calc(var(--mm) * 7); }
.tp .heading { display: flex; justify-content: space-between; align-items: center; gap: calc(var(--mm) * 2); }
.tp button { border: 1px solid #63889c; border-radius: calc(var(--mm) * 1.5); background: #213749; color: #dfe4ec; padding: var(--mm) calc(var(--mm) * 2.5); min-height: calc(var(--mm) * 12); box-sizing: border-box; }
.tp .row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--mm) calc(var(--mm) * 4); padding: var(--mm) 0; border-bottom: 1px solid #555f68; }
.tp .row span { color: #bbc9db; }
.tp .row b { color: #92e4ca; }
.tp.small .row { display: grid; gap: 0; }
.tp .wear { flex-basis: 100%; }
.tp p { margin: calc(var(--mm) * 2.5) 0; color: #bbc9db; font-size: calc(var(--mm) * 4.2); }
.tp .good { color: #8ff0a4; }
.tp .bad { color: #ffab66; }
.tp.column { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); }
";

const LOOK_SHEET: &str = "
.look .tp, .look .tp h3, .look .tp .row span, .look .tp .row b, .look .tp p, .look .tp strong { color: var(--gs-text); }
.look .tp button { background: var(--gs-back); color: var(--gs-text); border: 2px solid var(--gs-text); border-radius: 0; }
.look .tp button.on, .look .tp .line.on { background: var(--gs-text); color: var(--gs-back); }
.look .tp .plot { background: var(--gs-back); }
.look .tp .row, .look .tp .want, .look .tp .list, .look .tp .line { border-color: var(--gs-text); }
.look .tp .line.on .good, .look .tp .line.on .bad { color: var(--gs-back); }
.look .tp .line .first { white-space: normal; }
.look .tp .line.rides { column-gap: calc(var(--mm) * 0.5); grid-template-columns: 12fr 5.5fr 3fr 5fr 5fr 6fr; }
.look .tp.narrow .tabs { display: grid; grid-template-columns: 1fr 1fr; }
.look .tp.narrow .list { min-height: calc(var(--mm) * 36); }
.look .tp.narrow .line { display: flex; flex-wrap: wrap; column-gap: calc(var(--mm) * 2); text-align: start; }
.look .tp.narrow .line .first { flex-basis: 100%; }
";

type P<'a> = mdpages::ui::Page<'a, Act<Ask>>;

/// What the pages show.
pub struct Views {
    pub park: Option<Park>,
    pub guide: Option<Guide>,
}
say::fields!(Views { park, guide });

#[derive(Default)]
pub struct Pages {
    views: Option<Views>,
    /// Some(None) when the cartridge has no matching font.
    look: Option<Option<Look>>,
    frame: u64,
    /// The park's map stands in place of its figures.
    map: bool,
    /// The letters of the ground hidden on the map.
    hidden: String,
    /// Left edge, top and square's side of the map as drawn last, in screen pixels.
    plot: Cell<[f32; 3]>,
    choice: Choice,
    /// The visitors whose map is shown.
    want: Option<&'static str>,
    topic: Topic,
    next: bool,
    wish: Option<Wish>,
    wanted: Option<Wanted>,
}

impl Pages {
    /// Read once on opening, or at the first frame for callers without a cartridge at construction.
    pub(crate) fn prepare_look(&mut self, rom: &[u8]) {
        self.look.get_or_insert_with(|| gamestyle::from_rom(&LOOK, rom, FONT_AT, LINE_AT));
    }

    pub fn new(kept: &Kept) -> Pages {
        Pages { next: kept.is_on(NEXT, false), ..Pages::default() }
    }

    pub fn views(&self) -> Option<&Views> {
        self.views.as_ref()
    }
}

/// What to ask for after `last`: the answer in the game's talks, the comparison in its buying menus, a ride about to go.
/// Such a ride is no scene of its own: the warnings stay when it is mended or gone.
fn next_wanted(last: Option<Wanted>, talk: bool, menu: bool, ride: bool) -> Option<Wanted> {
    const RIDE: Wanted = Wanted { page: "warnings", scene: "" };
    if talk {
        Some(Wanted { page: "warnings", scene: "talk" })
    } else if menu {
        Some(Wanted { page: "choose", scene: "" })
    } else if ride {
        Some(RIDE)
    } else {
        last.filter(|w| [RIDE, Wanted::STAY].contains(w)).map(|_| Wanted::STAY)
    }
}

/// The page that stands alone when there is no park yet.
fn empty(p: &mut P, words: &str) {
    p.el("div", &["tp"], |p| p.say("p", &[], words));
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[SHEET, park::SHEET, choose::SHEET, advice::SHEET], letters: [5.2, 6.4], look: &[LOOK_SHEET] };
    const STRIP: &'static str = "dashboard";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.prepare_look(c.rom);
        let jumped = c.frame != self.frame + 1;
        self.frame = c.frame;
        if !jumped && c.frame % EVERY != EVERY - 1 {
            return;
        }
        let views = Views { park: read_park(c.ram), guide: read_guide(c.rom, c.ram) };
        self.choice.follow(views.guide.as_ref());
        self.wanted = views.guide.as_ref().and_then(|g| {
            let ride = g.rides.iter().any(|r| r.left <= 3 && !r.mending);
            next_wanted(self.wanted, g.talk.is_some(), g.menu.is_some(), ride)
        });
        let wanted = |id| views.guide.as_ref().is_some_and(|g| g.wants.iter().any(|w| w.id == id));
        self.want = self.want.filter(|&id| wanted(id));
        self.views = Some(views);
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()?.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |words: &str| Now::Chosen(words.into());
        match key {
            "park-map" => chosen(if self.map { "Map" } else { "Figures" }),
            "map-key" => chosen(if self.hidden.is_empty() { "All shown" } else { "Some hidden" }),
            "research-next" => chosen(if self.next { "Shown" } else { "Hidden" }),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [
            ("park", "Park"),
            ("rides", "Rides"),
            ("bank", "Bank"),
            ("choose", "Choose"),
            ("visitors", "Visitors"),
            ("warnings", "Warnings"),
            ("secrets", "Secrets"),
        ]
        .map(|(id, title)| Entry::new(id, title))
        .into()
    }

    fn wanted(&self) -> Option<Wanted> {
        self.wanted
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(views) = &self.views else { return };
        let (park, guide) = (views.park.as_ref(), views.guide.as_ref());
        match (id, guide) {
            ("choose", Some(g)) => choose::choose(p, g, &self.choice, room.look.is_some() && room.units() < 130.0),
            ("choose", None) => empty(p, "Start a park to compare rides, shops and staff."),
            ("visitors", Some(g)) => advice::visitors(p, self, g, park, room),
            ("visitors", None) => empty(p, "Start a park to see what visitors want."),
            ("warnings", Some(g)) => advice::warnings_page(p, g),
            ("warnings", None) => empty(p, "Start a park to get warnings."),
            ("secrets", Some(g)) => advice::secrets(p, g, self.topic, self.next),
            ("secrets", None) => empty(p, "Start a park to see the hidden rules."),
            ("dashboard", _) => {
                if let Some(park) = park {
                    park::dashboard(p, park);
                }
            }
            _ => match park {
                Some(park) if id == "rides" => park::rides(p, park, guide),
                Some(park) if id == "bank" => park::bank(p, park),
                Some(park) if self.map => park::map(p, self, park, None, room),
                Some(park) => park::figures(p, park),
                None => empty(p, "Start a park."),
            },
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Figures => self.map = !self.map,
            Ask::Map => {}
            Ask::Key(id) => match self.hidden.find(id) {
                Some(at) => drop(self.hidden.remove(at)),
                None => self.hidden.push(id),
            },
            Ask::List(list) => (self.choice.list, self.choice.pick) = (list, None),
            Ask::Pick(kind) => self.choice.pick = Some(kind),
            Ask::Want(id) => self.want = Some(id),
            Ask::Back => self.want = None,
            Ask::Topic(topic) => self.topic = topic,
            Ask::Next => {
                self.next = !self.next;
                kept.turn(NEXT, self.next);
            }
        }
        None
    }

    fn tapped(&mut self, ask: Ask, tap: Tap, kept: &mut Kept) -> Option<&'static str> {
        if ask != Ask::Map {
            return self.ask(ask, kept);
        }
        let [left, top, side] = self.plot.get();
        let [x, y] = [(tap.at[0] - left) / side, (tap.at[1] - top) / side].map(|v| v.floor() as i32);
        let can_pan = self.views.as_ref().and_then(|v| v.park.as_ref()).is_some_and(|p| p.can_pan);
        if can_pan && (1..=46).contains(&x) && (1..=43).contains(&y) {
            self.wish = Some(Wish::Map { x, y });
        }
        None
    }

    fn wish(&mut self) -> Option<Wish> {
        self.wish.take()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdpages::nav::Nav;

    #[test]
    fn the_warnings_of_a_ride_stay_and_those_of_talks_go_again() {
        let entries = || ["park", "bank", "choose", "warnings"].map(|id| Entry::new(id, id)).to_vec();
        let mut nav = Nav::default();
        nav.start("bank", "", entries());
        let mut wanted = None;
        // Whether there are talks, a menu, a ride about to go.
        let mut look = |[talk, menu, ride]: [bool; 3], times: usize| {
            for _ in 0..times {
                wanted = next_wanted(wanted, talk, menu, ride);
                nav.update(entries(), wanted, 1.0);
            }
            nav.shown()
        };
        assert_eq!(look([true, false, false], 1), "warnings");
        assert_eq!(look([false; 3], 9), "bank");
        assert_eq!(look([false, true, false], 1), "choose");
        assert_eq!(look([false; 3], 9), "bank");
        assert_eq!(look([false, false, true], 1), "warnings");
        assert_eq!(look([false; 3], 9), "warnings");
        assert_eq!(look([false, true, false], 1), "choose");
        assert_eq!(look([false; 3], 9), "warnings");
    }
}
