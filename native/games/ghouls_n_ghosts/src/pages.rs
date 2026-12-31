// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Ghouls 'n Ghosts: the journey map with the player's place on it, and the weapons with, once asked
//! for, what the next chest holds and what the last fight asks for.

use crate::code;
use crate::journey::{self, Journey, HIGH, MARK, WIDE};
use crate::status::{Chests, Reader, Seen, CANNON, WEAPONS};
use crate::style;
use mdpages::ui::{when, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style};
use mdpages::ui::Look;
use shared::watched::Watched;
use shared::serde_json;

const ARMOUR: [&str; 4] = ["No armour", "No armour", "Armour", "Gold armour"];
const LAST: [&str; 2] =
    ["Last fight: hold the Psycho Cannon", "In the second round, open a weapon chest in gold armour. Keep the cannon to the end."];
/// The least of the map shown across and down, the game showing 320: a little closer in than the game.
const VIEW: [i32; 2] = [240, 168];
/// The line of the picture that stays in the middle where there is room.
const MIDDLE: i32 = 104;

/// What may be told only after a tap: what chests and pots hold, and what the last fight asks for.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Secret {
    Chests,
    Last,
}

impl Secret {
    /// Its name in `Kept`.
    fn name(self) -> &'static str {
        match self {
            Secret::Chests => "tell-chests",
            Secret::Last => "tell-last",
        }
    }
}

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Tell(Secret),
}

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    for name in [Secret::Chests, Secret::Last].map(Secret::name) {
        if let Some(bytes) = record(name) {
            let on = bytes.first() == Some(&1) || serde_json::from_slice::<bool>(&bytes).unwrap_or(false);
            kept.fill(name, if on { "on" } else { "off" });
        }
    }
}

/// What the page says of the chest and the pot: the answer in large letters, and a line or two under it.
fn chest_words(chests: &Chests) -> (String, Vec<String>) {
    let after = format!("Next pot: {}.", chests.pot);
    let Some(chest) = &chests.chest else { return ("No chest near".into(), vec![after]) };
    let line = match chest.find {
        "magician" => "Leave it shut, or jump clear of his spell.".into(),
        "weapon" => format!("Which one is chance, most often {}.", chest.likely.join(" or ")),
        _ => "Decided as you open it, by the armour you wear then.".to_string(),
    };
    let find = match chest.find {
        "magician" => "the magician",
        "weapon" => "a weapon",
        "cannon" => "the Psycho Cannon",
        armour => armour,
    };
    let which = if chest.here { "This chest: " } else { "Next chest: " };
    (format!("{which}{find}"), vec![line, after])
}

pub struct Pages {
    watched: Watched<Reader>,
    journey: Option<Journey>,
    /// Some(None) when the cartridge has no matching font.
    look: Option<Option<Look>>,
    read_journey: bool,
    /// The cartridge is one whose tables the pages know.
    known: bool,
    chests: bool,
    last: bool,
}

type P<'a> = Page<'a, Act<Ask>>;

fn secret(p: &mut P, which: Secret, ask: &str, said: Option<(String, Vec<String>)>) {
    p.button(&[when(said.is_none(), "off")], Act::Do(Ask::Tell(which)), |p| match &said {
        None => p.text(ask),
        Some((big, lines)) => {
            p.say("span", &["big"], big);
            for line in lines {
                p.say("span", &[], line);
            }
        }
    });
}

impl Pages {
    /// Read once on opening, or at the first frame for callers without a cartridge at construction.
    pub(crate) fn prepare_look(&mut self, rom: &[u8]) {
        self.known = code::of(rom).is_some();
        self.look.get_or_insert_with(|| code::of(rom).and_then(|code| style::look(rom, code)));
    }

    pub fn new(kept: &Kept) -> Pages {
        Pages {
            watched: Watched::new(Reader),
            journey: None,
            look: None,
            read_journey: false,
            known: false,
            chests: kept.is_on(Secret::Chests.name(), false),
            last: kept.is_on(Secret::Last.name(), false),
        }
    }

    /// What the page is told: the answers only once the player has asked for them.
    pub fn told(&self) -> Option<Seen> {
        self.watched.seen().map(|seen| Seen {
            game: seen.game.clone(),
            chests: seen.chests.clone().filter(|_| self.chests),
            last: self.last,
        })
    }

    fn journey_page<'a>(&'a self, room: Room<'a>, p: &mut P<'a>) {
        let game = self.watched.seen().and_then(|seen| seen.game.as_ref()).filter(|game| game.half < 2);
        let mark = game.and_then(|game| *self.journey.as_ref()?.marks.get((game.stage * 2 + game.half) as usize)?);
        p.el("div", &["gg", "journey"], |p| {
            let (Some((x, y)), Some(map), Some(marker)) = (mark, room.picture("gg-journey"), room.picture("gg-marker")) else {
                return p.say("div", &[], "The journey map appears here during play.");
            };
            p.drawing(&["room"], move |pen| {
                // A whole number of screen pixels to each pixel of the game.
                let k = (pen.width / VIEW[0] as f32).min(pen.height / VIEW[1] as f32).floor().max(1.0);
                let across = ((pen.width / k) as i32).clamp(16, WIDE);
                let down = ((pen.height / k) as i32).clamp(16, HIGH);
                let left = (x + 8 - (across >> 1)).clamp(0, WIDE - across);
                let top = (MIDDLE - (down >> 1)).min(y).max(y + 16 - down).min(HIGH - down).max(0);
                let at = |n: i32| n as f32 * k;
                let corner = [((pen.width - at(across)) / 2.0).floor(), ((pen.height - at(down)) / 2.0).floor()];
                pen.within([corner[0], corner[1], at(across), at(down)], |pen| {
                    pen.picture(map, corner[0] - at(left), corner[1] - at(top), at(WIDE), at(HIGH));
                    pen.picture(marker, corner[0] + at(x - left), corner[1] + at(y - top), at(MARK), at(MARK));
                });
            });
        });
    }

    fn arms_page<'a>(&'a self, p: &mut P<'a>) {
        let Some(seen) = self.told() else { return };
        p.el("div", &["gg"], |p| {
            let Some(game) = &seen.game else {
                return p.say("div", &[], "Weapon details appear here during play.");
            };
            p.el("div", &["top"], |p| {
                p.say("b", &[], ARMOUR[game.armour as usize & 3]);
                p.say("span", &[], &format!("Time {}", game.time));
            });
            p.el("div", &["table"], |p| {
                p.el("div", &["row", "th"], |p| {
                    p.say("div", &["name"], "Weapon");
                    p.say("div", &["n", "harm"], "Harm");
                    p.say("div", &["n"], "At once");
                });
                for (i, weapon) in (0..).zip(&WEAPONS) {
                    // The strongest one is part of the answer about the last fight.
                    if i == CANNON && game.weapon != CANNON && !seen.last {
                        continue;
                    }
                    p.el("div", &["row", when(i == game.weapon, "held")], |p| {
                        p.say("div", &["name"], weapon.name);
                        p.say("div", &["n", "harm"], weapon.harm);
                        p.say("div", &["n"], &weapon.most.to_string());
                        p.say("div", &["does"], weapon.does);
                    });
                }
            });
            p.el("div", &["ask"], |p| {
                secret(p, Secret::Chests, "Show what the next chest holds", seen.chests.as_ref().map(chest_words));
                let last = seen.last.then(|| (LAST[0].to_string(), vec![LAST[1].to_string()]));
                secret(p, Secret::Last, "Show what the last fight asks for", last);
            });
        });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [5.0, 6.2], look: &[style::LOOK] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if !std::mem::replace(&mut self.read_journey, true) {
            self.prepare_look(c.rom);
            self.journey = code::of(c.rom).and_then(|code| journey::read(c.rom, code));
        }
        self.watched.after_frame(c);
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()?.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            // The same tests as the pages make before they draw.
            "panel-map" if self.journey.is_none() => Now::Absent,
            "panel-arms" | "chests" | "last" if !self.known => Now::Absent,
            "chests" => chosen(self.chests),
            "last" => chosen(self.last),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("journey", "Map"), Entry::new("arms", "Weapons")]
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        let Some(journey) = &self.journey else { return };
        let (wide, mark) = (WIDE as usize, MARK as usize);
        shelf.add("gg-journey", wide, HIGH as usize, |x, y| journey.picture[y * wide + x]);
        shelf.add("gg-marker", mark, mark, |x, y| journey.marker[y * mark + x]);
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        if id == "arms" {
            self.arms_page(p);
        } else {
            self.journey_page(room, p);
        }
    }

    fn ask(&mut self, Ask::Tell(which): Ask, kept: &mut Kept) -> Option<&'static str> {
        let on = match which {
            Secret::Chests => &mut self.chests,
            Secret::Last => &mut self.last,
        };
        *on = !*on;
        kept.turn(which.name(), *on);
        None
    }
}
