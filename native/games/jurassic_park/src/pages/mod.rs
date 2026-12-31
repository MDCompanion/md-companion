// SPDX-License-Identifier: GPL-3.0-only
//! The second screen. Dr Grant: the weapons with what is left and how many hits each takes on which dinosaur, and a tap to
//! take one. The raptor: its energy. Both: the level's map, with more on it when asked for.

mod art;
mod draw;

use crate::buttons::WEAPON;
use crate::level::{Reader, Seen};
use crate::memory::shift;
use crate::pictures::{pictures, Pictures};
use art::Art;
use draw::{picture_name, Shown};
use mdpages::artmap::{Builder, Pace};
use mdpages::console::colour;
use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::map::{Follow, Map, MapView, Open};
use mdpages::ui::{contrast, Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Shelf, Style, Wanted, Wish};
use shared::watched::Watched;
use shared::Bytes;

const STYLE: &str = "
.jp { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 5.4); line-height: 1.15; color: #fff; }
.jp-room { flex: 1; min-height: 0; }
.jp-map { height: 100%; }
.jp-bar { width: 100%; height: calc(var(--mm) * 14); }
.jp-page { width: 100%; height: 100%; }
.jp-wait { padding: 1em; }
";
/// The names under which the two buttons of the Map page are kept.
const SUPPLIES: &str = "mapSupplies";
const WAYS: &str = "mapWays";

/// The instruction words of the password screen's two loaders (the US ones are at $1CB0 and $1CD2)
/// and of the routine that colours and prints that screen ($6674). `None` is an address, left open.
const DIRECT: [Option<u16>; 17] = words("48E7 FFFE 203C ? ? 223C 0010 4000 243C 0000 0400 4EB9 ? ? 4CDF 7FFF 4E75");
const RECOLOURED: [Option<u16>; 19] =
    words("2F08 45F9 ? ? 303C 07FF 6100 0018 201F 223C 0010 4000 243C 0000 0400 4EB9 ? ? 4E75");
const PRINTED: [Option<u16>; 18] =
    words("41FA ? 43F9 00FF 2500 7E07 22D8 51CF FFFC 207C 00FF 2542 43F9 ? ? 4EB9 ? ?");

const fn words<const N: usize>(text: &str) -> [Option<u16>; N] {
    let (text, mut words, mut i, mut at) = (text.as_bytes(), [None; N], 0, 0);
    while i < N {
        if text[at] == b'?' {
            at += 2;
        } else {
            let (mut word, end) = (0, at + 4);
            while at < end {
                let digit = if text[at] <= b'9' { text[at] - b'0' } else { text[at] - b'A' + 10 };
                word = word * 16 + digit as u16;
                at += 1;
            }
            words[i] = Some(word);
            at += 1;
        }
        i += 1;
    }
    assert!(at == text.len() + 1);
    words
}

/// Where the only run of these words starts. None or two of them: nothing.
fn only(rom: &[u8], words: &[Option<u16>]) -> Option<i32> {
    let mut found = (0..rom.len().saturating_sub(words.len() * 2 - 1)).step_by(2).filter(|&at| {
        words.iter().zip(rom[at..].chunks_exact(2)).all(|(word, b)| word.is_none_or(|w| w.to_be_bytes() == b))
    });
    let first = found.next()?;
    found.next().is_none().then_some(first as i32)
}

/// Where this cartridge keeps the password screen's letters, its list of inks and its colours.
fn password_places(rom: &[u8]) -> Option<(usize, usize, i32)> {
    let (direct, recoloured, printed) = (only(rom, &DIRECT)?, only(rom, &RECOLOURED)?, only(rom, &PRINTED)?);
    let font = rom.u32(direct + 6);
    if rom.u32(recoloured + 4) != font || rom.u32(printed + 32) != recoloured as u32 {
        return None;
    }
    Some((font as usize, rom.u32(printed + 26) as usize, printed + 2 + rom.s16(printed + 2)))
}

/// The password screen. No address of any copy is taken on trust: the player's own cartridge must hold
/// each loader exactly once, both loading the same 64 tiles.
fn password_look(rom: &[u8]) -> Option<Look> {
    if rom.len() != 0x200000 {
        return None;
    }
    shift(rom)?;
    let (font, inks, palette) = password_places(rom)?;
    // The selected character flashes all three inks together ($6758). Check that the brightest
    // steady ink loaded into palette line 2 at $6674 is readable before using that silhouette.
    let inks = rom.get(inks..)?.get(..4)?;
    if inks[0] != 0 || inks[1..].iter().any(|ink| !(1..=3).contains(ink)) {
        return None;
    }
    let mut brightest = 0;
    for &ink in &inks[1..] {
        let word = rom.u16(palette + 2 * i32::from(ink)) as u16;
        if contrast(colour(word), colour(0)) > contrast(colour(brightest), colour(0)) {
            brightest = word;
        }
    }
    password_letters(rom.get(font..)?.first_chunk()?, brightest)
}

fn password_letters(tiles: &[u8; 64 * 32], ink: u16) -> Option<Look> {
    // The printer at $1A6A indexes from ASCII space. Repeat that clear tile for an unframed page.
    if tiles[..32].iter().any(|&b| b != 0) || contrast(colour(ink), colour(0)) < 4.5 {
        return None;
    }
    let mut cram = [0; 64];
    cram[1] = 0x0eee; // Console white keeps the letters brighter than the password screen's grey.
    let facts = StyleFacts {
        text: 1,
        edges: &[2, 3],
        back: 0,
        frame: Some([0; 9]),
        frame_line: Some(0),
        capitals: true,
        ..StyleFacts::new(0, 0x3a, |code| char::from_u32(code as u32 + 0x20).filter(char::is_ascii_alphanumeric))
    };
    read_from(&facts, &Source { vram: tiles, cram: &cram, reg: &[0; 24] })
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Weapon(i32),
    Supplies,
    Ways,
    /// The map: dragged and pinched.
    Map,
}

type P<'a> = Page<'a, Act<Ask>>;

/// The record of the two buttons in earlier versions: bit 0 the supplies, bit 1 the ways out.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&bits) = record("map-shown").as_deref().and_then(<[u8]>::first) {
        for (name, bit) in [(SUPPLIES, 1), (WAYS, 2)] {
            kept.fill(name, if bits & bit != 0 { "on" } else { "off" });
        }
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    look: Option<Look>,
    art: Builder<Art>,
    view: MapView,
    pictures: Option<Pictures>,
    shown: Shown,
    /// The weapon a tap asked for that is not in hand yet, or 0.
    wanted: i32,
    wish: Option<Wish>,
}

impl Pages {
    pub fn new(rom: &[u8], kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader),
            look: password_look(rom),
            art: Builder::new(Art::default(), Pace::default(), run),
            view: MapView::new(ratio),
            pictures: pictures(rom),
            shown: Shown { supplies: kept.is_on(SUPPLIES, false), ways: kept.is_on(WAYS, false) },
            wanted: 0,
            wish: None,
        }
    }

    fn map<'a>(&'a self, p: &mut P<'a>, v: &'a Seen, room: Room<'a>) {
        let wait = |p: &mut P<'a>, words| p.el("div", &["jp"], |p| p.say("div", &["jp-wait"], words));
        let Some(place) = &v.place else { return wait(p, "Enter a level.") };
        let level = format!("level {}#", place.level);
        let Some(made) = self.art.picture().filter(|made| made.key.starts_with(&level)) else { return wait(p, "Drawing the map…") };
        p.el("div", &["jp"], |p| {
            p.el("div", &["jp-room"], |p| {
                p.grip(&["jp-map"], Act::Do(Ask::Map), move |pen| {
                    // The whole level where it is large enough to read, else as tall as the page, going with the player.
                    let fit = (pen.width / made.land.width() as f32).min(pen.height / made.land.height() as f32) / room.ratio;
                    let open = if fit >= 0.7 { Open::Fit } else { Open::Cover(1.0) };
                    let target = [place.x as f32, place.y as f32];
                    let map = Map { follow: Follow::After(4.0), ..Map::new(&made.key, &made.land, Some(target), open) };
                    self.view.draw(pen, room.now, &map, |pen, at| {
                        draw::marks(pen, at, room, place, self.shown, self.pictures.as_ref());
                    });
                });
            });
            let actions = vec![Act::Do(Ask::Ways), Act::Do(Ask::Supplies)];
            p.board(&["jp-bar"], actions, move |pen| draw::bar(&mut draw::sheet(pen, room.look), room, place, self.shown));
        });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.4, 6.2], look: &[".look .jp { color: var(--gs-text); }"] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.art.after_frame(c);
        self.watched.after_frame(c);
        if let Some(weapons) = self.watched.seen_mut().and_then(|v| v.weapons.as_mut()) {
            weapons.wanted = self.wanted;
        }
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            // The cartridge's pictures are read only from code that is known, as the pages' facts are.
            _ if self.pictures.is_none() => Now::Absent,
            "way-out" => chosen(self.shown.ways),
            "supplies" => chosen(self.shown.supplies),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("weapons", "Weapons"), Entry::new("map", "Map"), Entry::new("raptor", "Raptor")]
    }

    fn wanted(&self) -> Option<Wanted> {
        let v = self.watched.seen()?;
        let page = if v.raptor.is_some() { "raptor" } else if v.weapons.is_some() { "weapons" } else { return None };
        Some(Wanted { page, scene: "" })
    }

    fn pictures(&self, shelf: &mut Shelf<Ask>) {
        let Some(art) = &self.pictures else { return };
        for (kind, set) in [("w", &art.weapons), ("s", &art.supplies), ("d", &art.dinosaurs)] {
            for (n, p) in set.iter().enumerate().filter(|(_, p)| p.w > 0) {
                shelf.add(&picture_name(kind, n), p.w, p.h, |x, y| art.pixel(p, x, y));
            }
        }
        // The weapons with half their light taken away.
        for (n, p) in art.weapons.iter().enumerate().filter(|(_, p)| p.w > 0) {
            shelf.add(&picture_name("dark", n), p.w, p.h, |x, y| {
                let [r, g, b, a] = art.pixel(p, x, y);
                [r / 2, g / 2, b / 2, a]
            });
        }
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let wait = |p: &mut P<'a>, words| p.el("div", &["jp"], |p| p.say("div", &["jp-wait"], words));
        let Some(v) = self.watched.seen() else {
            if room.look.is_some() {
                wait(p, if id == "raptor" { "Play as the raptor." } else { "Enter a level." });
            }
            return;
        };
        let art = self.pictures.as_ref();
        let name = v.place.as_ref().map_or("", |place| place.name);
        match id {
            "map" => self.map(p, v, room),
            "raptor" => match &v.raptor {
                Some(raptor) => p.drawing(&["jp-page"], move |pen| draw::raptor(&mut draw::sheet(pen, room.look), room, raptor, name, art)),
                None => wait(p, "Play as the raptor."),
            },
            _ => match &v.weapons {
                Some(weapons) => p.board(&["jp-page"], draw::weapon_actions(), move |pen| {
                    draw::weapons(&mut draw::sheet(pen, room.look), room, weapons, name, art);
                }),
                None if v.raptor.is_some() => wait(p, "The raptor has no weapons."),
                None => wait(p, "Enter a level."),
            },
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        match ask {
            Ask::Weapon(weapon) => {
                let left = self.watched.seen().and_then(|v| v.weapons.as_ref()).and_then(|w| w.counts.get(weapon as usize - 1));
                if left.is_some_and(|&left| left > 0) {
                    self.wanted = weapon;
                    self.wish = Some(Wish::Press { what: WEAPON, numbers: [weapon, 0] });
                }
            }
            Ask::Supplies => {
                self.shown.supplies ^= true;
                kept.turn(SUPPLIES, self.shown.supplies);
            }
            Ask::Ways => {
                self.shown.ways ^= true;
                kept.turn(WAYS, self.shown.ways);
            }
            Ask::Map => {}
        }
        None
    }

    fn wish(&mut self) -> Option<Wish> {
        self.wish.take()
    }

    fn came(&mut self, _said: &[String], busy: bool) {
        if !busy {
            self.wanted = 0;
        }
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.art.reset();
        self.watched = Watched::new(Reader);
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn password_places_are_taken_only_from_loaders_found_once() {
        let mut rom = vec![0; 0x400];
        let mut put = |at: usize, words: &[Option<u16>], open: &[u16]| {
            let mut open = open.iter();
            for (i, word) in words.iter().enumerate() {
                let word = word.unwrap_or_else(|| *open.next().unwrap());
                rom[at + 2 * i..][..2].copy_from_slice(&word.to_be_bytes());
            }
        };
        put(0x100, &DIRECT, &[1, 0x2340, 0, 0x0f28]);
        put(0x140, &RECOLOURED, &[1, 0x2340, 0, 0x0f28]);
        put(0x200, &PRINTED, &[0x0100, 0, 0x0280, 0, 0x0140]);
        assert_eq!(password_places(&rom), Some((0x12340, 0x280, 0x302)));
        rom.copy_within(0x100..0x122, 0x300);
        assert_eq!(password_places(&rom), None);
    }

    #[test]
    fn password_letters_need_a_complete_readable_alphabet() {
        let mut tiles = [0; 64 * 32];
        for tile in tiles.chunks_exact_mut(32).skip(1) {
            tile[0] = 0x12;
        }
        let a = (b'A' - b' ') as usize * 32;
        tiles[a + 1] = 0x30;
        let look = password_letters(&tiles, 0xfff).unwrap();
        let first_row = |c| look.letters.iter().find(|(letter, _)| *letter == c).unwrap().1[0];
        assert_eq!((first_row('a'), first_row('A'), first_row('0')), (0xe0, 0xe0, 0xc0));
        assert!(password_letters(&tiles, 0).is_none());
        tiles[a..a + 32].fill(0);
        assert!(password_letters(&tiles, 0xfff).is_none());
    }
}
