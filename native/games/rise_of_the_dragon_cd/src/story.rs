// SPDX-License-Identifier: GPL-3.0-only
//! What the game remembers of the case, read from its own block in work RAM. The block is what the game saves, so
//! after a load it says what was true then.

use shared::Bytes;

/// The block that the game saves: things, then flags ($3724 from the program's base).
const STORY: i32 = 0xec24;
const STORY_BYTES: usize = 0x220;
/// 32 rooms of a name and eight things each: what lies where the player put it.
const LEFT: i32 = 0xeee6;
const LEFT_ROOMS: i32 = 32;
const ROOM: i32 = 0xf21a;
/// The room that the last door led out of, and the one to return to after a planned scene.
const CAME_FROM: i32 = 0xf226;
const BACK: i32 = 0xf22e;
/// The pointer's state; the top bit says that it holds a thing, which `HELD` names.
const POINTER: i32 = 0xf1fa;
const HELD: i32 = 0xeca8;
/// Not 0 while the clock stands still: a room is loading, somebody speaks.
const STOPPED: i32 = 0xec22;
/// Not 0 while the inventory is open, and until the next room is up.
const INVENTORY: i32 = 0xeb9e;
/// Not 0 while the pointer is hidden, as it is in the menus for saving and loading.
const HIDDEN: i32 = 0xf1fc;
/// `$FFFF` when a room is to be opened anew.
const REOPEN: i32 = 0xeec4;

pub const THINGS: [&str; 27] = [
    "Pistol", "", "Assault rifle", "Coat", "Clothes", "Bulletproof vest", "Your ID card", "Chen Lu's ID card", "Snake's ID card",
    "Photo of Chandra", "Cabinet keys", "Wire tester", "Explosive", "Candy bar", "Claim ticket", "First-aid kit", "Protection spray",
    "Drug patch", "Tape", "Armoury pass", "Parchment", "Stone", "Old book", "Fortune cookie", "Screwdrivers", "Loose wires", "Roses",
];
pub const WORN: [usize; 3] = [4, 3, 5];
pub const WEAPONS: [usize; 3] = [0, 2, 16];
const CARD: usize = 6;

/// In the order of the game's own numbers for its stations.
pub const PLACES: [&str; 8] =
    ["Your place", "City Hall", "Pleasure Dome", "Qwong's house", "The reservoir", "Deng Hwang's", "Karyn's place", "Chen Lu's place"];
pub const CITY_HALL: usize = 1;

const ROOMS: &[(&str, usize, &str)] = &[
    ("BBEDROOM", 0, "Bedroom"),
    ("BCABINET", 0, "Cabinet"),
    ("BBATH", 0, "Bathroom"),
    ("BVIDPHON", 0, "Videophone"),
    ("BELEVATR", 0, "Entrance"),
    ("BHALL", 0, "Hallway"),
    ("BROOF", 0, "Roof"),
    ("CESTAB", 1, "Outside"),
    ("SIDEWALK", 1, "Street"),
    ("LOBBY", 1, "Lobby"),
    ("RECORD", 1, "Bureau of Records"),
    ("MAYOR", 1, "Mayor's chambers"),
    ("POLICE", 1, "Police desk"),
    ("WAPON", 1, "Armoury"),
    ("WH", 1, "Warehouse yard"),
    ("ALLEY", 1, "Alley"),
    ("CHAINA", 1, "Old man's room"),
    ("BEFORWH", 1, "Warehouse"),
    ("AFTERWH", 1, "Warehouse"),
    ("MTZWNDW", 1, "Warehouse"),
    ("ELPANEL", 1, "Warehouse"),
    ("PDOME", 2, "Entrance"),
    ("PDOME1", 2, "Entrance"),
    ("PDOME2", 2, "Entrance"),
    ("PDOME3", 2, "Entrance"),
    ("PDOME4", 2, "Entrance"),
    ("PDOME5", 2, "Entrance"),
    ("PDGUARD", 2, "Guard"),
    ("PDCARDS", 2, "Card table"),
    ("MAINSTG", 2, "Stage"),
    ("BAR", 2, "Bar"),
    ("BOOTHJK", 2, "The Jake's booth"),
    ("QWONG", 3, "Outside"),
    ("DRAIN_A", 3, "Sewer"),
    ("JTELE", 3, "Sewer"),
    ("BATLRV", 4, "Reservoir"),
    ("DHGUARD", 5, "Main gate"),
    ("DHROOF", 5, "Roof"),
    ("RECEPT", 5, "Reception"),
    ("SEQROOM", 5, "Security room"),
    ("SEQPANEL", 5, "Security room"),
    ("JANIT", 5, "Janitor's closet"),
    ("DHHALL", 5, "Hallway"),
    ("DHHOLD", 5, "Holding room"),
    ("COLLR", 5, "Holding room"),
    ("TEMPLE", 5, "Temple"),
    ("KARYN", 6, "Karyn's place"),
    ("MWSNK", 7, "On the way in"),
    ("CHEN_DR", 7, "Door"),
    ("CHEN_RM", 7, "Living room"),
    ("CHEN_BT", 7, "Bathroom"),
    ("CHEN_BD", 7, "Bedroom"),
    ("CHEN_SE", 7, "Bedroom"),
    ("CHEN_VD", 7, "Videophone"),
];

/// The first eight are the first visits to `PLACES`; those and the ones from `CLOSED` on have no flag in the game, so
/// only the kept times know them. New ones go at the end: the kept times are in this order.
pub const EVENTS: usize = 36;
pub const CLOSED: usize = 33;
pub const CARD_SEEN: usize = 34;
pub const BEGUN: usize = 35;
pub const TRACE: usize = 14;
const DATE: usize = 19;
pub const HOVERCAR: usize = 30;

/// (word of the block, its bits, the value they must have or 0 for any, whether the game sets it before the player is
/// told, the rooms whose scripts set it, what was learned).
const FLAGS: [(i32, i32, i32, bool, &[&str], &str); CLOSED - 8] = [
    (0x14e, 1, 0, false, &["BVIDPHON"], "The mayor's message: find out how his daughter Chandra died. A photo came with it."),
    (0x14e, 2, 0, false, &["BVIDPHON"], "Heard the second message on the videophone."),
    (0x14e, 4, 0, false, &["BVIDPHON"], "Heard the third message on the videophone."),
    (0x132, 0xffff, 0, false, &["BOOTHJK"], "The Jake gave you Chen Lu's address."),
    (0x13e, 0xffff, 0, true, &["CHEN_RM"], "Reached Chen Lu, but he died."),
    (0x158, 0xffff, 0, false, &["RECORD"], "Karyn gave you the keys to your cabinet."),
    (0x134, 0xffff, 0, true, &["KAISEKI"], "Karyn traced Chen Lu's ID card to Qwong's house."),
    (0x14c, 2, 0, false, &["RECORD"], "Gave Karyn the drug patch to have it tested."),
    (0x144, 0xffff, 0, true, &["RECORD"], "Karyn told you the result of the test and gave you a tape."),
    (0x136, 0xffff, 0, false, &["CHAINA"], "Spoke with the old man in the alley. The reservoir is on the map."),
    (0x21a, 8, 0, true, &["JTELE"], "Tapped the line under Qwong's house."),
    (0x156, 1, 0, false, &["RECORD"], "Agreed to a date with Karyn."),
    (0x156, 6, 2, true, &["KDATE"], "Kept the date with Karyn."),
    (0x156, 6, 4, true, &["KDATE", "CDYDATE"], "The date with Karyn did not happen."),
    (0x138, 0xffff, 0, false, &["BVIDPHON"], "Heard the fourth message on the videophone. Deng Hwang's is on the map."),
    (0x13c, 0xffff, 0, true, &["BRKMTZ", "AFTERWH"], "Blew up the panel at the warehouse."),
    (0x0b8, 0xffff, 0, false, &["MAYOR"], "Spoke with the mayor."),
    (0x0b8, 0xffff, 2, true, &["MAYOR"], "Played the tape to the mayor."),
    (0x130, 0xffff, 0, false, &["KIDNAP"], "Karyn was taken."),
    (0x14e, 0x10, 0, false, &["BVIDPHON"], "Heard the fifth message on the videophone."),
    (0x14e, 0x20, 0, false, &["BVIDPHON"], "Heard the sixth message on the videophone."),
    (0x14e, 0x40, 0, false, &["BVIDPHON"], "Heard the seventh message on the videophone."),
    (0x06c, 0xffff, 0, true, &["BATLRV", "BROOF", "CESTAB", "DHROOF", "PDOME5", "QWONG"], "You have a hovercar."),
    (0x1b2, 8, 0, true, &["WH"], "Beat the Snake and took his ID card."),
    (0x1ca, 0xffff, 0, false, &["RECORD"], "Karyn traced the name Deng Hwang."),
];

/// Whether the game itself remembers event `i`.
pub fn flagged(i: usize) -> bool {
    (8..CLOSED).contains(&i)
}

/// The game clears what it says of the date for the next one.
pub fn clears(i: usize) -> bool {
    (DATE..DATE + 3).contains(&i)
}

/// The game sets the mark while the scene that tells of it is still to come, or its scripts leave that open.
pub fn early(i: usize) -> bool {
    i == CLOSED || flagged(i) && FLAGS[i - 8].3
}

pub fn rooms_of(i: usize) -> &'static [&'static str] {
    FLAGS[i - 8].4
}

pub fn words(i: usize) -> String {
    if i < 8 { format!("First visit: {}.", PLACES[i]) } else { FLAGS[i - 8].5.into() }
}

/// Things that Karyn can look at, each with the bit for having done so.
const EVIDENCE: [(usize, i32); 6] = [(7, 1), (17, 2), (20, 4), (21, 8), (22, 0x10), (23, 0x20)];

/// Packed decimal, as the game writes its numbers.
fn decimal(packed: i32) -> i32 {
    (0..4).rev().fold(0, |n, i| n * 10 + (packed >> (4 * i) & 15))
}

/// Minutes since midnight of a packed time.
pub fn minutes(time: u32) -> i32 {
    let t = decimal((time & 0xffff) as i32);
    t / 100 * 60 + t % 100
}

pub struct Story<'a> {
    ram: &'a [u8],
    /// Date and time as the game packs them, so that a later one is the greater number.
    pub clock: u32,
}

impl<'a> Story<'a> {
    /// None while no case is running: the game sets a mark in the block as the first room opens. The title may still
    /// have the mark of the case before.
    pub fn read(ram: &'a [u8]) -> Option<Story<'a>> {
        let story = Story { ram, clock: ram.u32(STORY + 0x80) as u32 };
        let (day, time) = (story.at(0x80), story.at(0x82));
        let digits = [day, time].iter().all(|n| (0..4).all(|i| n >> (4 * i) & 15 <= 9));
        let valid = digits && (101..=1231).contains(&decimal(day)) && decimal(time) < 2400 && decimal(time) % 100 < 60;
        let runs = ram.len() == 0x10000 && story.at(0x18a) == 0xaaaa && valid;
        (runs && !matches!(story.room_name(), "START" | "THEEND" | "ERROR")).then_some(story)
    }

    fn at(&self, word: i32) -> i32 {
        self.ram.u16(STORY + word)
    }

    /// Everything read here, to see whether anything changed.
    pub fn raw(&self) -> [&'a [u8]; 5] {
        let part = |at: i32, n: usize| &self.ram[at as usize..at as usize + n];
        [part(STORY, STORY_BYTES), part(LEFT, 24 * LEFT_ROOMS as usize), part(ROOM, 8), part(POINTER, 2), part(HELD, 2)]
    }

    pub fn happened(&self) -> [bool; EVENTS] {
        std::array::from_fn(|i| {
            flagged(i) && {
                let (word, bits, value, ..) = FLAGS[i - 8];
                let now = self.at(word) & bits;
                if value == 0 { now != 0 } else { now == value }
            }
        })
    }

    /// A case that has only just begun: the nearest station alone is four minutes away, so he has been nowhere yet.
    pub fn fresh(&self) -> bool {
        self.clock < 0x0731_1205 && !self.happened().contains(&true)
    }

    fn count(&self, thing: usize) -> i32 {
        self.at(4 * thing as i32)
    }

    /// Worn, or ready in his hand. The game counts it with what he carries.
    pub fn is_on(&self, thing: usize) -> bool {
        (WORN.contains(&thing) || WEAPONS.contains(&thing)) && self.count(thing) > 0 && self.at(4 * thing as i32 + 2) == 1
    }

    /// How many are carried besides one that is worn or ready.
    pub fn carried(&self, thing: usize) -> i32 {
        if THINGS[thing].is_empty() { 0 } else { (self.count(thing) - i32::from(self.is_on(thing))).clamp(0, 99) }
    }

    /// What the pointer holds: taken, but not put away or on yet.
    pub fn held(&self) -> Option<usize> {
        let thing = self.ram.u16(HELD) as usize;
        (self.ram.u16(POINTER) & 0x8000 != 0 && THINGS.get(thing).is_some_and(|t| !t.is_empty())).then_some(thing)
    }

    pub fn has_card(&self) -> bool {
        self.count(CARD) > 0 || self.held() == Some(CARD)
    }

    /// The slots at home that hold Blade's own card.
    pub fn card_slot(&self) -> Option<&'static str> {
        if self.at(0x21c) & 0x6003 == 0 {
            Some("videophone at home")
        } else {
            (self.at(0x212) & 3 != 0).then_some("slot at your entrance")
        }
    }

    fn name(&self, at: i32) -> &'a str {
        let name = &self.ram[at as usize..at as usize + 8];
        let end = name.iter().position(|&b| b == b'.' || b == 0).unwrap_or(8);
        std::str::from_utf8(&name[..end]).unwrap_or("")
    }

    pub fn room_name(&self) -> &'a str {
        self.name(ROOM)
    }

    pub fn came_from(&self) -> &'a str {
        self.name(CAME_FROM)
    }

    pub fn back(&self) -> &'a str {
        self.name(BACK)
    }

    /// What tells one step of the play from the next: the clock with the trip, and the three rooms.
    pub fn way(&self) -> Vec<u8> {
        [&self.ram[STORY as usize + 0x78..STORY as usize + 0x84], &self.ram[ROOM as usize..BACK as usize + 8]].concat()
    }

    pub fn inventory(&self) -> bool {
        self.ram.u16(INVENTORY) != 0
    }

    pub fn pointer_hidden(&self) -> bool {
        self.ram.u16(HIDDEN) != 0
    }

    pub fn reopens(&self) -> bool {
        self.ram.u16(REOPEN) == 0xffff
    }

    /// Minutes from `before` to now, today or on the next day.
    pub fn minutes_since(&self, before: u32) -> Option<i32> {
        let (day, then) = (self.clock >> 16, before >> 16);
        let next = if then == 0x0731 { 0x0801 } else { then + 1 };
        let night = if day == then { 0 } else if day == next { 1440 } else { return None };
        Some(minutes(self.clock) - minutes(before) + night)
    }

    /// The place and the room there; None in scenes between rooms.
    pub fn room(&self) -> Option<(usize, &'static str)> {
        find(self.room_name())
    }

    /// Things lying in rooms, with the room.
    pub fn left(&self, visible: impl Fn(usize) -> bool) -> Vec<(usize, String, Option<usize>)> {
        let mut found = Vec::new();
        for r in 0..LEFT_ROOMS {
            let at = LEFT + 24 * r;
            if self.ram.u16(at) & 0x8000 != 0 {
                continue;
            }
            // A room label must not give away a station before the map does.
            let known = find(self.name(at)).filter(|&(station, _)| visible(station));
            let room = known.map_or("another room".into(), |(place, room)| {
                if room == PLACES[place] { room.into() } else { format!("{}, {room}", PLACES[place]) }
            });
            for i in 0..8 {
                let thing = self.ram.u16(at + 8 + 2 * i) as usize;
                if THINGS.get(thing).is_some_and(|t| !t.is_empty()) {
                    found.push((thing, room.clone(), known.map(|(place, _)| place)));
                }
            }
        }
        found
    }

    pub fn on_map(&self) -> bool {
        self.room_name() == "EMAP"
    }

    pub fn station(&self) -> Option<usize> {
        Some(self.at(0x20a) as usize).filter(|&s| s < PLACES.len())
    }

    pub fn flying(&self) -> bool {
        self.at(0x06e) != 0
    }

    /// The minutes that the map has just set for the trip it begins.
    pub fn trip(&self) -> i32 {
        decimal(self.at(0x07a))
    }

    /// The map's own tests for what it offers.
    pub fn on_the_map(&self, place: usize) -> bool {
        match place {
            3 => self.at(0x134) != 0,
            4 => self.at(0x136) != 0,
            5 => self.at(0x138) != 0,
            7 => self.at(0x132) != 0,
            _ => true,
        }
    }

    pub fn hovercar(&self) -> Option<usize> {
        (self.at(0x06c) as usize).checked_sub(1).filter(|&p| p < 6)
    }

    /// He agreed to meet Karyn today, and that is not settled yet.
    pub fn date_today(&self) -> bool {
        self.at(0x156) & 7 == 1 && self.at(0x1c4) == self.at(0x80)
    }

    /// Minutes left on the collar that she wears in the holding room, as the game counts them there.
    pub fn collar(&self) -> Option<i32> {
        let wires = self.at(0x1a8);
        // Bit 3 comes with the end of the scene that tells of it.
        if wires & 0x208 != 0x208 || wires & 0x70 == 0x70 {
            return None;
        }
        let gone = (minutes(self.clock) - minutes(self.at(0x170) as u32)).rem_euclid(1440);
        (gone <= 27).then_some(27 - gone)
    }

    /// The clock runs and the pointer can be used, so the room is in the picture.
    pub fn in_control(&self) -> bool {
        self.ram.u16(STOPPED) == 0 && self.trip() == 0
    }

    /// What Karyn has been shown.
    pub fn shown_to_karyn(&self) -> Vec<&'static str> {
        EVIDENCE.iter().filter(|e| self.at(0x14c) & e.1 != 0).map(|e| THINGS[e.0]).collect()
    }

    /// What the player knows of and has not finished. `arrived`: the room has been in the picture.
    /// The last of each line: an appointment or message, which the player chooses apart from the rest.
    pub fn open(&self, arrived: bool) -> Vec<(Option<usize>, &'static str, bool)> {
        let mut open = Vec::new();
        if self.date_today() {
            open.push((Some(6), "You agreed to meet Karyn at her place tonight.", true));
        }
        let home = matches!(self.room_name(), "BBEDROOM" | "BVIDPHON");
        if home && arrived && self.at(0x21a) & !self.at(0x14e) & 0x7f != 0 {
            open.push((Some(0), "The light on the videophone is on: a message waits.", true));
        }
        if self.count(10) > 0 && self.at(4 * 10 + 2) != 2 {
            open.push((Some(0), "Your cabinet at home is still locked. You have its keys.", false));
        }
        if self.count(19) > 0 && self.at(4 * 2 + 2) == 0 {
            open.push((None, "The armoury pass is not used yet.", false));
        }
        if self.on_the_map(7) && self.at(0x13e) == 0 {
            open.push((Some(7), "You know Chen Lu's address.", false));
        }
        open
    }
}

fn find(name: &str) -> Option<(usize, &'static str)> {
    ROOMS.iter().find(|r| r.0 == name).map(|&(_, place, room)| (place, room))
}
