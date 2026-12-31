// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Alex Kidd: the map of the stage in the game's own tiles with the player's place, and in a match of
//! rock, paper, scissors the hand that wins, and at a door with a prize what the prize is, each once the player has asked
//! for it. All of it is read from work RAM and the cartridge.

use crate::hands::{self, beats, Match};
use crate::look::Card;
use crate::map::{doing, same_code, Stage, CAMERA_Y, SCROLLS};
use mdpages::artmap::Facts;
use mdpages::ui::{when, Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wanted};
use shared::added::Now;
use shared::stagemap::{self, StageMap};
use shared::watched::Watched;
use shared::{Bytes, View};

const PLAYER_X: i32 = 0xd018;
const PLAYER_Y: i32 = 0xd014;
/// What the game is doing while a stage is played.
const PLAYING: i32 = 2;

/// The name of the setting that the button of the match keeps.
const TELL: &str = "hands-tell";

const STYLE: &str = "
.akh { display: flex; flex-direction: column; box-sizing: border-box; height: 100%; padding: calc(4 * var(--mm)); gap: calc(3 * var(--mm)); font-size: calc(5.8 * var(--mm)); line-height: 1.25; color: #ffffff; }
.akh .say { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; gap: calc(2 * var(--mm)); }
.akh .hand { font-size: calc(17 * var(--mm)); line-height: 1.05; font-weight: bold; color: #ffe25b; }
.akh button, .akdoor button { flex: none; height: calc(15 * var(--mm)); font-weight: bold; color: #ffffff; background: #0f5f55; border: 2px solid #7df0dd; border-radius: .4em; }
.akh button.on { background: #7a1f1a; border-color: #ffb9a8; }
.akdoor { display: flex; flex-direction: column; height: 100%; font-size: calc(5.4 * var(--mm)); }
.akdoor .room { flex: 1; min-height: 0; }
";

const LOOK: &str = "
.look .akstart { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: calc(4 * var(--mm)); }
.look .akstart .mark { width: calc(12 * var(--mm)); height: calc(12 * var(--mm)); }
.look .akh, .look .akdoor, .look .stagemap { color: var(--gs-text); font-size: var(--gs-body); }
.look .akh .hand { color: var(--gs-mark); font-size: calc(2 * var(--gs-body)); }
.look .akh button, .look .akdoor button, .themed .pp-nav .pp-name, .themed .pp-list button,
.look .push, .look .slot { color: var(--gs-text); background: var(--gs-back); border: 2px solid var(--gs-text); border-radius: 0; frame: none; }
.look .akh button.on, .themed .pp-list button.on { color: var(--gs-back); background: var(--gs-mark); border-color: var(--gs-mark); }
.look .push.go, .look .slot.go { color: var(--gs-mark); border-color: var(--gs-mark); }
";

fn key(number: i32) -> String {
    format!("stage {number}")
}

pub struct Place {
    pub stage: i32,
    /// The player, and the console's picture, in pixels of the stage.
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
}
say::fields!(Place { stage, x, y, screen_x, screen_y });

fn place(rom: &[u8], ram: &[u8]) -> Option<Place> {
    let stage = Stage::read(rom, ram);
    if doing(ram) != PLAYING || stage.width == 0 {
        return None;
    }
    let (screen_x, screen_y) = (stage.from - ram.u16(SCROLLS[0]), ram.u16(CAMERA_Y));
    Some(Place {
        stage: stage.number,
        x: ram.s16(PLAYER_X) - 128 + screen_x,
        y: ram.s16(PLAYER_Y) - 128 + screen_y,
        screen_x,
        screen_y,
    })
}

pub struct Seen {
    pub at: Option<Place>,
    pub r#match: Option<Match>,
    /// The player asked to be told the winning hand.
    pub tell: bool,
    /// The same place as the stage map takes it.
    shown: Option<stagemap::Place>,
}
say::fields!(Seen { at, r#match, tell });

impl Seen {
    /// The page is not told the hand at all until the player asks, unless it is on the table.
    fn hide(&mut self) {
        if let Some(found) = self.r#match.as_mut().filter(|found| !self.tell && !found.shown) {
            found.other = None;
        }
    }
}

#[derive(Default)]
pub struct Reader {
    tell: bool,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let known = same_code(rom);
        let at = known.then(|| place(rom, ram)).flatten();
        let shown = at.as_ref().map(|at| {
            let &Place { stage, x, y, screen_x, screen_y } = at;
            stagemap::Place { key: key(stage), x, y, screen_x, screen_y }
        });
        let found = known.then(|| hands::read(rom, ram)).flatten();
        let mut seen = Seen { at, r#match: found, tell: self.tell, shown };
        seen.hide();
        seen
    }
}

#[derive(Default)]
struct Land {
    stage: Stage,
}

impl Facts for Land {
    /// Asked first in every frame.
    fn key(&mut self, c: &Console) -> String {
        self.stage = Stage::read(c.rom, c.ram);
        key(self.stage.number)
    }

    /// As far as the camera goes: one stage's plan has ground beyond that, which is never seen.
    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        let Stage { width, height, from, to, .. } = self.stage;
        (width > 0).then(|| [(from - to + 320).max(0) as usize, height as usize * 8])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        same_code(c.rom) && doing(c.ram) == PLAYING && c.vdp.reg[1] & 0x40 != 0
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        self.stage.entry(c.rom, c.ram, layer, x, y) as u16
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The map is dragged or pinched.
    Map,
    /// Shows and hides the winning hand.
    Tell,
    /// Preview just this doorway's prize.
    Prize,
}

type P<'a> = Page<'a, Act<Ask>>;

/// What the page says: a line, the hand to play in large letters, and a line or two under it.
fn words(found: Option<Match>, tell: bool) -> (&'static str, &'static str, Vec<String>) {
    let other = found.and_then(|m| m.other);
    if let Some(other) = other.filter(|_| found.is_some_and(|m| m.shown)) {
        if !tell {
            return ("They show", other, Vec::new());
        }
        let beat = beats(other);
        let capital = beat[..beat.len().min(1)].to_uppercase() + beat.get(1..).unwrap_or("");
        return ("They show", other, vec![format!("{capital} beats it.")]);
    }
    if !tell {
        return ("Rock, paper, scissors", "", vec!["Winning hand hidden while you choose.".into()]);
    }
    let Some(other) = other else {
        return ("Rock, paper, scissors", "", vec!["Winning hand appears when the music starts.".into()]);
    };
    let mut after = vec![format!("They will show {other}.")];
    if found.is_some_and(|m| m.house) {
        after.push("Let the music end by itself. The jump button ends it early and can change their hand.".into());
    }
    ("Choose", beats(other), after)
}

fn match_page(p: &mut P, seen: &Seen) {
    let (before, hand, after) = words(seen.r#match, seen.tell);
    p.el("div", &["akh"], |p| {
        p.el("div", &["say"], |p| {
            p.say("div", &[], before);
            if !hand.is_empty() {
                p.say("div", &["hand"], &hand.to_uppercase());
            }
            for line in &after {
                p.say("div", &[], line);
            }
        });
        let words = if seen.tell { "Hide the winning hand" } else { "Show the winning hand" };
        p.button(&[when(seen.tell, "on")], Act::Do(Ask::Tell), |p| p.text(words));
    });
}

/// A door with a prize: the stage counted from 0, the x in the stage and the prize's number.
type Door = (i32, i32, i32);

/// The doors with a prize, from the game's lists of things.
const DOORS: [Door; 11] = [
    (0, 144, 4),
    (0, 240, 2),
    (0, 784, 5),
    (0, 1040, 3),
    (1, 80, 0),
    (1, 4000, 1),
    (6, 168, 2),
    (6, 704, 0),
    (6, 800, 3),
    (6, 1200, 6),
    (6, 1664, 4),
];

/// What the button calls each prize, by its number.
const PRIZES: [&str; 7] = [
    "Rolling ride",
    "Flying ride that shoots",
    "Bouncing ride",
    "Flight for 10 s",
    "Ranged punch",
    "Telepathy Ball",
    "Untouchable for 15 s",
];

/// The door the player stands in. A door can take any slot from $D900 to $E1C0; on entry $5206 copies its prize's
/// number to $C1A1, and the award at $5270 adds one to the count at $FE25 plus that number.
fn door_at(ram: &[u8], at: &Place) -> Option<Door> {
    if ram.u8(0xc141) != 0x88 || ram.u8(0xd024) != 4 {
        return None;
    }
    (0xd900..=0xe1c0).step_by(64).find_map(|slot| {
        // The active door and the collision shape set at $51BE.
        if ram.u8(slot) != 0xc7 || ram.u8(slot + 4) != 0x12 {
            return None;
        }
        let x = ram.u16(slot + 0x18);
        let y = ram.u16(slot + 0x14);
        // Only a door of this stage's list at its own place, even if the slot is reused.
        let door = (at.stage, x - 128 + at.screen_x, ram.u8(slot + 1));
        // The overlap tested at $26EE. Shape $12 spans four pixels across and 32 up.
        let touching = x - 2 <= ram.u16(0xcf80)
            && x + 2 >= ram.u16(0xcf82)
            && y - 32 <= ram.u16(0xcf84)
            && y >= ram.u16(0xcf86);
        (touching && DOORS.contains(&door)).then_some(door)
    })
}

pub struct Pages {
    pub watched: Watched<Reader>,
    card: Option<Card>,
    map: StageMap<Land>,
    /// Only offered at a door: which one, and whether its prize was asked for. Forget the choice on leaving, loading or
    /// rewinding.
    prize: Option<(Door, bool)>,
    last_frame: u64,
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let reader = Reader { tell: kept.is_on(TELL, false) };
        let mut map = StageMap::new(Land::default(), ratio, run);
        map.words[0] = "Enter a stage.";
        Pages { watched: Watched::new(reader), card: None, map, prize: None, last_frame: 0 }
    }

    pub fn with_rom(mut self, rom: &[u8]) -> Self {
        self.card = Card::read(rom);
        self
    }
}

/// What earlier versions kept: the button as the player left it, one byte.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&[tell, ..]) = record(TELL).as_deref() {
        kept.fill(TELL, if tell == 1 { "on" } else { "off" });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[stagemap::STYLE, STYLE], letters: [5.4, 6.4], look: &[LOOK] };

    fn look(&self) -> Option<&Look> {
        self.card.as_ref().map(|card| &card.look)
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.map.after_frame(c);
        self.watched.after_frame(c);
        let at = self.watched.seen().and_then(|seen| seen.at.as_ref());
        let here = at.filter(|_| !mdpages::console::is_dark(c.vdp)).and_then(|at| door_at(c.ram, at));
        // The choice holds only at the door where it was made.
        self.prize = here.map(|door| (door, c.frame >= self.last_frame && self.prize == Some((door, true))));
        self.last_frame = c.frame;
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            TELL => Now::Chosen(if self.watched.view.tell { "On" } else { "Off" }.into()),
            "prize" => match self.prize {
                Some((_, shown)) => Now::Chosen(if shown { "Shown" } else { "Hidden" }.into()),
                None => Now::Unknown,
            },
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map"), Entry::new("hands", "Hands")]
    }

    fn wanted(&self) -> Option<Wanted> {
        let seen = self.watched.seen()?;
        let page = if seen.r#match.is_some() { "hands" } else { seen.at.is_some().then_some("map")? };
        Some(Wanted { page, scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        if id == "map" && self.watched.seen().is_none_or(|seen| seen.shown.is_none()) {
            if let Some(card) = self.card.as_ref().filter(|_| room.look.is_some()) {
                p.el("div", &["akstart"], |p| {
                    p.ornament(&["mark"], move |pen| card.draw_mark(pen));
                    p.say("div", &[], self.map.words[0]);
                });
                return;
            }
        }
        let Some(seen) = self.watched.seen() else { return };
        if id == "hands" {
            match_page(p, seen);
        } else if let Some(((_, _, prize), show)) = self.prize {
            p.el("div", &["akdoor"], |p| {
                p.el("div", &["room"], |p| self.map.page(p, room, seen.shown.as_ref(), Ask::Map));
                let label =
                    if show { format!("{} · Hide", PRIZES[prize as usize]) } else { "Show the prize".to_string() };
                p.button(&[], Act::Do(Ask::Prize), |p| p.text(&label));
            });
        } else {
            self.map.page(p, room, seen.shown.as_ref(), Ask::Map);
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Prize {
            self.prize = self.prize.map(|(door, show)| (door, !show));
        }
        if ask == Ask::Tell {
            let tell = !self.watched.view.tell;
            self.watched.view.tell = tell;
            // The hand that was held back is there again from the next frame on.
            if let Some(seen) = self.watched.seen_mut() {
                seen.tell = tell;
                seen.hide();
            }
            kept.turn(TELL, tell);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.map.reset();
        self.prize = None;
        // A paused load can leave the previous round's advice on screen until the next sample.
        if let Some(seen) = self.watched.seen_mut() {
            seen.r#match = None;
        }
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}

#[test]
fn the_winning_move_stays_optional_after_the_reveal() {
    let shown = Some(Match { other: Some("rock"), shown: true, house: true });
    let (_, hand, advice) = words(shown, false);
    assert_eq!(hand, "rock");
    assert!(advice.is_empty());
    assert_eq!(words(shown, true).2, ["Paper beats it."]);
}

#[test]
fn each_door_gives_its_own_prize() {
    let mut ram = vec![0u8; 0x10000];
    let at = Place { stage: 0, x: 0, y: 0, screen_x: 0, screen_y: 0 };
    let word = |ram: &mut [u8], to: usize, value: u16| ram[to..to + 2].copy_from_slice(&value.to_be_bytes());
    ram[0xc141] = 0x88;
    ram[0xd024] = 4;
    for (slot, x, prize) in [(0xe100, 144, 4), (0xd900, 240, 2)] {
        ram[slot] = 0xc7;
        ram[slot + 1] = prize;
        ram[slot + 4] = 0x12;
        word(&mut ram, slot + 0x18, x + 128);
        word(&mut ram, slot + 0x14, 200);
    }
    word(&mut ram, 0xcf84, 200);
    word(&mut ram, 0xcf86, 200);
    let stand = |ram: &mut [u8], x: u16| {
        word(ram, 0xcf80, x + 128);
        word(ram, 0xcf82, x + 128);
    };
    stand(&mut ram, 144);
    assert_eq!(door_at(&ram, &at), Some((0, 144, 4)));
    stand(&mut ram, 240);
    assert_eq!(door_at(&ram, &at), Some((0, 240, 2)));
    word(&mut ram, 0xd900 + 0x18, 241 + 128);
    assert_eq!(door_at(&ram, &at), None);
}
