// SPDX-License-Identifier: GPL-3.0-only
//! Eye of the Beholder (European Mega-CD). The party, what it wears, can cast and can heal, and a map that fills in as it
//! walks and is kept.

pub mod added;
mod floor;
mod guide;
mod hand;
mod heroes;
mod look;
mod map;
mod pages;
mod record;
mod watch;

use mdengine::renderer::Renderer;
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Bytes, Console, Entry, Game, Kept, Room, Style};
use shared::facts::{self, Table};
use shared::follow::{Around, Follow, Frame};
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{Module, View};

pub const DISC_MARK: &str = "790792C7F0A796CE3DC48E96FF180CDA9935E1A4";

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "cd-def1f881",
        title: "Eye of the Beholder",
        six_button: false,
        speed_steps: false,
        tall_table: false,
        button_names: Table(&[("A", "Take or move items"), ("B", "Attack with a weapon icon"), ("C", "Speed up the pointer")]),
        touch_names: Table(&[]),
        right_stick: Table(&[]),
        title_buttons: &[],
        buttons_help: Some("For touch play, turn on <b>Drag to steer the cursor</b> in Controls. Tapping the game picture won't select. To show A, B and C on screen, set <b>Touch buttons</b> to On in Controls."),
        pad: Table(&[]),
        keys: Table(&[]),
        settings: Table(&[]),
        save: None,
        no_save: false,
        eeprom: None,
    },
    cartridges: &[],
    tweaks: &[],
    picture: || Box::new(Renderer::new()),
    view: || Box::new(Reader),
    pages: Some(&Pages {
        rows: &[THEME],
        squares: Squares { left: false, top: false },
        open: |with| {
            let map = map::Map::new(with.kept.is_on(FULL, false));
            let theme = with.disc.map(look::Theme::from_disc).unwrap_or_default();
            with.show(Party { map, theme, ..Party::default() })
        },
        earlier: None,
    }),
    hands: Some(&hand::HANDS),
    slow_down: None,
    at_title: |_| None,
};

/// Printable letters up to a 0, 40 at most.
fn text_at(ram: &[u8], at: usize) -> String {
    let bytes = ram.iter().skip(at).take(40).take_while(|&&b| b != 0);
    bytes.map(|&b| char::from(b)).filter(|c| c.is_ascii_graphic() || *c == ' ').collect()
}

/// Frames between two readings of the whole floor and of what the party has.
const READ_EVERY: u64 = 8;

/// The name in `Kept` of the choice to show the full map.
const FULL: &str = "full-map";

#[derive(Clone, Copy, PartialEq)]
struct Member {
    name: [u8; 7],
    hp: i8,
    max_hp: i8,
    food: Option<u8>,
    poison: Option<&'static str>,
    paralysed: bool,
}
mdpages::say::fields!(Member { name, hp, max_hp, food, poison, paralysed });

#[derive(Clone, Copy, PartialEq)]
struct Here {
    level: i32,
    square: i32,
    /// 0 is north, 1 east, 2 south and 3 west.
    way: usize,
    facing: &'static str,
    members: [Option<Member>; 6],
}
mdpages::say::fields!(Here { level, square, way, facing, members });

struct Reader;

impl View for Reader {
    type Seen = Option<Here>;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Self::Seen {
        party_in(ram).filter(|_| is_loaded(ram))
    }
}

/// The level loader clears this bit before changing the level ($2ABEC) and sets it after loading the squares ($2AFB4).
/// It is also clear in the game's menus and while its creatures move.
fn is_loaded(ram: &[u8]) -> bool {
    ram.u16(0x35e66) & 2 != 0
}

/// The party as it is in CD program RAM, whether it can walk now or not.
fn party_in(ram: &[u8]) -> Option<Here> {
    if ram.len() != 0x80000 || ram[0x402f2] != 0 {
        return None;
    }
    let level = ram.u16(0x3d37c);
    let square = ram.u16(0x3d37e);
    if !(1..=12).contains(&level) || square >= 1024 {
        return None;
    }
    // $16406 passes the square and direction to $107CC. The four steps
    // at $4783C are -32, +1, +32, -1. $1DC00 splits a square at bit 5.
    let way = ram.u16(0x3d380) as usize;
    let facing = *["north", "east", "south", "west"].get(way)?;
    let mut members = [const { None }; 6];
    for (slot, member) in members.iter_mut().enumerate() {
        let at = 0x3cddc + slot * 0xf0;
        // $26174 marks the portraits it draws after the membership check
        // at $1E5F0. Hide a partial refresh until both lists agree.
        let flags = ram[at + 1];
        let active = flags & 1 != 0;
        if active != (ram.u16(0x3b5ca + 2 * slot) & 0x8000 != 0) {
            return None;
        }
        if active {
            // $26944 reads seven name characters. $2666C draws the HP bar
            // from two signed bytes, and healing at $23704 caps the first.
            let hp = ram[at + 0x1b] as i8;
            let max_hp = ram[at + 0x1c] as i8;
            if max_hp <= 0 || hp < -10 || hp > max_hp {
                return None;
            }
            let name = ram[at + 2..at + 9].try_into().ok()?;
            // $26CD2 scales food to a 48-pixel gauge. Eating caps it at
            // 100 ($1671C). Omit a bad reading without hiding the party.
            let food = ram[at + 0x23];
            // $1D3C6 and $1D41C pass poison and paralysis to $23C44.
            // Slow Poison leaves bit 1 set but suspends damage ($18D70).
            let poison = if flags & 2 == 0 {
                None
            } else if ram[at + 0xe3] & 0x80 != 0 {
                Some("Poison slowed")
            } else {
                Some("Poisoned")
            };
            *member = Some(Member {
                name, hp, max_hp,
                food: (food <= 100).then_some(food),
                poison,
                paralysed: flags & 4 != 0,
            });
        }
    }
    members.iter().any(Option::is_some).then_some(Here { level, square, way, facing, members })
}

/// What can be pressed.
#[derive(Clone, Debug, PartialEq)]
enum Ask {
    Locate(heroes::Find),
    StopLocating,
    Map,
    /// Another floor, that many further down; none for the party's own.
    Floor(Option<isize>),
    /// The full map, on or off.
    Full,
    Guide(guide::Action),
}

#[derive(Default)]
struct Party {
    here: Option<Here>,
    here_level: Option<i32>,
    watch: watch::Watch,
    map: map::Map,
    heroes: Vec<heroes::Hero>,
    changed: bool,
    theme: look::Theme,
}

impl Follows for Party {
    fn follow(&mut self) -> Option<&mut dyn Follow> {
        Some(self)
    }
}

impl Follow for Party {
    fn open(&mut self, _: &[u8], _: u64, around: Around) {
        self.watch.open(around);
    }

    // The CD program's memory is given to the pages alone, just after this, so the name is that of the frame before.
    fn after_frame(&mut self, at: Frame) -> Option<String> {
        self.watch.keep(Some(at.now));
        self.watch.name()
    }

    fn jumped(&mut self, _: Frame, name: &str) {
        self.watch.jumped(name);
        self.heroes.clear();
        self.here_level = None;
        self.map.moved_on();
        (self.here, self.changed) = (None, true);
    }

    fn close(&mut self, _: u64) {
        self.watch.keep(None);
    }
}

impl Game for Party {
    type Ask = Ask;

    const STYLE: Style = Style {
        sheets: &["
            .party { height: 100%; overflow-y: auto; color: #f1f3ff; font-size: calc(5 * var(--mm)); line-height: 1.3; }
            .party b { display: block; font-weight: bold; color: #ffda86; font-size: calc(6 * var(--mm)); }
            .party .place { color: #b9d4ff; margin-bottom: 0.6em; }
            .party .member { padding: 0.2em; border-bottom: 2px solid #484d73; }
            .party .row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 0.5em; }
            .party .low { color: #ffda86; }
            .party .critical { color: #ff9c8c; font-weight: bold; }
            .eye { color: #f1f3ff; font-size: calc(5 * var(--mm)); line-height: 1.25; }
            .eye h3 { margin: 0; font-weight: bold; color: #ffda86; font-size: calc(6 * var(--mm)); }
            .eye .warn { color: #ffda86; }
            .eye button { min-width: calc(12 * var(--mm)); min-height: calc(11 * var(--mm)); padding: 0 calc(2 * var(--mm)); box-sizing: border-box; border: 2px solid #484d73; border-radius: calc(1.5 * var(--mm)); background: #1d2440; color: #f1f3ff; font-size: calc(5 * var(--mm)); }
            .eye .off { opacity: 0.45; }
            .eye .choices { display: flex; flex-wrap: wrap; gap: calc(2 * var(--mm)); }
            .eye.list { height: 100%; overflow: auto; padding-right: calc(2 * var(--mm)); box-sizing: border-box; }
            .eye section { padding: calc(1 * var(--mm)) 0; border-bottom: 2px solid #484d73; }
            .eye .row { display: flex; justify-content: space-between; gap: calc(2 * var(--mm)); }
            .eye .figure { white-space: nowrap; }
            .eye .name { color: #ffda86; font-weight: bold; }
            .eye .bad { color: #ff9c8c; font-weight: bold; }
            .eye .better { color: #9be3a8; }
            .eye.map { display: flex; flex-direction: column; gap: calc(2 * var(--mm)); width: 100%; height: 100%; overflow: auto; }
            .eye.map .chart { flex: none; height: 62%; display: flex; }
            .eye.map .chart canvas { flex: 1; }
            .eye.map .side { display: flex; flex-direction: column; gap: calc(1.5 * var(--mm)); }
            .eye.map .side > * { flex: none; }
            .eye.map .keys { display: flex; flex-wrap: wrap; gap: calc(1.5 * var(--mm)); }
            .eye.map.wide { flex-direction: row; overflow: hidden; }
            .eye.map.wide .chart { width: 60%; height: 100%; }
            .eye.map.wide .side { flex: 1 1 0; min-width: 0; height: 100%; overflow: auto; }
        "],
        // In the game's look both are four of its dots: its capitals are then as tall as a larger size of a shorter set.
        letters: [5.2, 5.2],
        look: &["
            .look .party, .look .eye { color: var(--gs-text); font-size: var(--gs-body); }
            .look .party b, .look .eye h3, .look .eye .name { font-weight: normal; color: var(--gs-text); font-size: var(--gs-head); }
            .look .party .place, .look .party .low, .look .party .critical, .look .eye .warn, .look .eye .bad, .look .eye .better { font-weight: normal; color: var(--gs-text); }
            .look .party .low, .look .eye .warn { text-decoration: underline dotted; }
            .look .party .critical, .look .eye .bad { text-decoration: underline dotted; font-size: var(--gs-head); }
            .look { frame: none; }
            .look .party, .look .eye { line-height: 1.3; }
            .look .party .heroes { display: flex; flex-wrap: wrap; gap: calc(1.5 * var(--mm)); }
            .look .party .member, .look .eye section { border: none; background: var(--gs-panel); frame: var(--gs-button-fw); padding: var(--gs-button-fw); box-sizing: border-box; }
            .look .party .member { flex: 1 1 40%; }
            .look .party .line { width: 100%; }
            .look .eye section { margin-bottom: calc(1.5 * var(--mm)); }
            .look .party .gauge { width: 100%; height: calc(2 * var(--mm)); }
            .look .party .food.low, .look .party .food.critical { background: var(--gs-text); color: var(--gs-panel); text-decoration: none; }
            .look .eye button { padding: var(--gs-button-fw); background: var(--gs-panel); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); white-space: normal; }
        "],
    };

    fn look(&self) -> Option<&Look> {
        self.theme.look()
    }

    fn after_frame(&mut self, c: &Console, _: &mut Kept) {
        let now = if mdpages::console::is_dark(c.vdp) { None } else { party_in(c.ram) };
        // $3B596 is 0 in the game's menus ($C5BE), and 2 for a moment while poison does its damage ($18D82).
        let walks = now.as_ref().filter(|_| is_loaded(c.ram) && matches!(c.ram.u16(0x3b596), 1 | 2));
        self.changed |= self.watch.observe(c.ram, walks);
        let on_the_floor = walks.is_some();
        // The colours of a floor, about twice a second.
        if on_the_floor && c.frame % 32 == 0 {
            self.changed |= self.theme.see(&c.vdp.cram);
        }
        // In a menu the pages stay with the party, until another one takes its place.
        let next = if self.watch.is_in_play() { now.or(self.here) } else { None };
        if on_the_floor && (self.map.layout.squares.is_empty() || c.frame % READ_EVERY == 0) {
            self.changed |= self.map.layout.read(c.ram);
        }
        if next.as_ref().map(|h| h.level) != self.here_level {
            // The next floor may still be loading.
            self.here_level = next.as_ref().map(|h| h.level);
            self.map.moved_on();
        }
        if next.is_none() {
            self.heroes.clear();
        } else if self.heroes.is_empty() || c.frame % READ_EVERY == 0
            || self.here.as_ref().map(|h| &h.members) != next.as_ref().map(|h| &h.members) {
            let heroes = heroes::read(c.ram);
            self.changed |= heroes != self.heroes;
            self.heroes = heroes;
        }
        self.changed |= self.here != next;
        self.here = next;
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn added_now(&self, key: &str) -> mdpages::Now {
        match key {
            "full-map" => mdpages::Now::Chosen(if self.map.full { "On" } else { "Off" }.into()),
            _ => mdpages::Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        [("party", "Party"), ("map", "Map"), ("gear", "Gear"), ("spells", "Spells"), ("healing", "Healing"), ("guide", "Guide")]
            .map(|(id, title)| Entry::new(id, title))
            .into()
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<Ask>>) {
        match id {
            "guide" => return guide::page(&self.watch, self.here.as_ref(), &self.heroes, p),
            "map" => return self.map.page(&self.watch, self.here.as_ref(), room, p),
            "gear" => return pages::gear(p, &self.heroes),
            "spells" => return pages::spells(p, &self.heroes),
            "healing" => return pages::healing(p, &self.heroes),
            _ => {}
        }
        let worn = room.look.is_some();
        p.el("div", &["party"], |p| {
            let Some(here) = &self.here else {
                p.text("Party details appear with the portraits in the dungeon.");
                return;
            };
            p.say("b", &[], &format!("Level {}, Facing {}", here.level, here.facing));
            p.say("div", &["place"], &format!("{} east, {} south of the top left", here.square % 32, here.square / 32));
            let lowest_food = here.members.iter().flatten().filter_map(|m| m.food).min();
            p.el("div", &["heroes"], |p| for (i, member) in here.members.iter().enumerate() {
                let Some(m) = member else { continue };
                let bytes = m.name.split(|&b| b == 0).next().unwrap_or_default();
                let name = std::str::from_utf8(bytes).unwrap_or_default().trim();
                p.el("div", &["member"], |p| {
                    let label = if name.is_empty() || name.chars().any(char::is_control) {
                        format!("Slot {}", i + 1)
                    } else {
                        format!("{}  {name}", i + 1)
                    };
                    p.el("div", &["row"], |p| {
                        p.say("span", &["line"], &label);
                        p.say("span", if m.hp <= 0 { &["line", "critical"] } else { &["line"] }, &format!("{} / {} HP", m.hp, m.max_hp));
                        if let Some(food) = m.food {
                            // The gauge changes colour at 12 and 24 pixels ($26D3E).
                            let colour: &[&str] = match food {
                                0..=24 => &["food", "critical"],
                                25..=49 => &["food", "low"],
                                _ => &[],
                            };
                            let label = if food < 50 && Some(food) == lowest_food { "Lowest food" } else { "Food" };
                            p.say("span", colour, &format!("{label} {food}%"));
                        }
                    });
                    if worn {
                        let share = (f32::from(m.hp) / f32::from(m.max_hp)).clamp(0.0, 1.0);
                        p.drawing(&["gauge"], move |pen| {
                            // The bar of the portraits: green in a dark frame.
                            let edge = (pen.height / 4.0).floor();
                            pen.fill(0.0, 0.0, pen.width, pen.height, [34, 34, 34, 255]);
                            pen.fill(edge, edge, (pen.width - 2.0 * edge) * share, pen.height - 2.0 * edge, [0, 170, 0, 255]);
                        });
                    }
                    // At -10 the game's healing does nothing ($1E62A).
                    let gone = m.hp <= -10;
                    if gone || m.poison.is_some() || m.paralysed {
                        p.el("div", &["row", "critical"], |p| {
                            if gone {
                                p.say("span", &[], "Healing cannot help");
                            }
                            if let Some(poison) = m.poison {
                                p.say("span", &[], poison);
                            }
                            if m.paralysed {
                                p.say("span", &[], "Paralysed");
                            }
                        });
                    }
                });
            });
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Locate(item) => {
                let (floor, _) = self.watch.position()?;
                if item.level != floor + 1 || !self.watch.walk.finds.contains(&item) {
                    return None;
                }
                self.watch.walk.journal.trace = None;
                self.watch.walk.locate = Some(item);
                self.map.look(None, &self.watch, self.here.as_ref());
                self.changed = true;
                return Some("map");
            }
            Ask::StopLocating => self.watch.walk.locate = None,
            Ask::Guide(action) => {
                self.watch.guide_action(action);
                if self.watch.walk.journal.trace.is_some() {
                    self.watch.walk.locate = None;
                }
            }
            Ask::Map => {}
            Ask::Full => {
                self.map.full = !self.map.full;
                kept.turn(FULL, self.map.full);
            }
            Ask::Floor(step) => self.map.look(step, &self.watch, self.here.as_ref()),
        }
        self.changed = true;
        None
    }

    fn moved(&mut self, _: Ask, gesture: Gesture, _: f64) {
        self.map.chart.moved(gesture);
        self.changed = true;
    }
}

#[test]
fn party_requires_matching_portraits_and_a_loaded_floor() {
    let mut ram = vec![0; 0x80000];
    ram[0x35e67] = 2;
    ram[0x3d37c..0x3d382].copy_from_slice(&[0, 2, 1, 5, 0, 1]);
    let at = 0x3cddc + 5 * 0xf0;
    ram[at + 1] = 1;
    ram[at + 2..at + 5].copy_from_slice(b"Ada");
    ram[at + 0x1b] = (-2i8) as u8;
    ram[at + 0x1c] = 18;
    assert!(Reader.read(&[], &ram, 1).is_none());
    ram[0x3b5ca + 10] = 0x80;
    let here = Reader.read(&[], &ram, 2).unwrap();
    assert_eq!((here.level, here.square, here.facing), (2, 261, "east"));
    let member = here.members[5].as_ref().unwrap();
    assert_eq!((&member.name[..3], member.hp, member.max_hp), (&b"Ada"[..], -2, 18));
    ram[0x35e67] = 0;
    assert!(Reader.read(&[], &ram, 3).is_none());
}
