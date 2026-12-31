// SPDX-License-Identifier: GPL-3.0-only
//! The saves of one game: the cartridge's SRAM or EEPROM, twelve state slots, three rotating autosaves, the Exit state, and the
//! companion's records of each playthrough. The console's part of a state is opaque here.

use crate::keeper::Keeper;
use crate::proof::{self, SHARED};
use crate::rom::copy_mark;
use crate::shared_folder;
use crate::store::{beside, plays_shared, Brought, Kept, Proof, Trouble, SAME_MOMENT_MS};
use mdstate::{Kind, Refusal};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

pub const SLOTS: u8 = 12;
pub const AUTOS: u8 = 3;
/// Minimum play time since the last autosave before opening the menu or leaving the app triggers another.
const LEAST_PLAY_MS: u64 = 5000;
const RETRY_MS: u64 = 5000;
/// Shortest time between two "Autosaved" notes.
const NOTE_MS: u64 = 60_000;

pub const NOT_SAVED: &str = "Could not save the state. Check free space, then try again.";
/// A file of a newer version is in the way. It is never replaced.
const NEWER_IN_SLOT: &str = "Not saved. A newer version used this slot. Choose another slot or update the app.";
const NEWER_IN_WAY: &str = "Save incomplete. A newer version created these files. Update the app.";
const STILL_SAVING: &str = "Still saving. Try again shortly.";
const NOT_READ: &str = "Could not read the saved state. Check storage and try again.";
const MADE_BY_NEWER: &str = "A newer version saved this state. Update the app to load it.";
/// The state was read, but the console rejects it.
pub const NOT_TAKEN: &str = "Incompatible save state. File unchanged.";
pub const OTHER_COPY_TAG: &str = "Other version";
/// Title, text, yes and no of the question before another version's state is loaded.
pub const OTHER_COPY_ASK: [&str; 4] = [
    "Load this save state?",
    "Different game version. Loading this state is likely to break the game.",
    "Load anyway",
    "Don't load",
];
pub const OTHER_DISC: &str = "This state belongs to another disc or BIOS.";
/// At the start of a disc whose latest state needs a BIOS that is not there.
pub const OTHER_BIOS: &str =
    "This disc's newest state needs the BIOS it was made with. Put that BIOS back before you play on: new autosaves and a new Exit state can replace the old ones.";
pub const OTHER_COPY_LOADED: &str = "Autosave is off until you save a state.";
pub const OTHER_COPY_PAUSED: &str = "Autosave paused for another version's save. Save a state to resume.";
pub const OTHER_COPY_EXIT: &str =
    "Skipped another version's exit state. Find it in All states until you exit.";
pub const EXIT_IS_OLD: &str =
    "Skipped an older exit state. Find it in All states until you exit.";
/// When the cartridge's save cannot be read. Nothing is written until the player chooses.
pub const UNREADABLE: &str = "Can't read this game's save. File unchanged.";
pub const DAMAGED: &str = "Can't read this damaged save. File unchanged.";
/// The save here has another size than this copy's memory, as another version's has.
const OTHER_SIZE: &str = "The in-game save here doesn't fit this copy of the game, which starts without one. File unchanged.";

/// The line for a state that could not be read.
pub fn not_read(why: &Trouble) -> &'static str {
    if matches!(why, Trouble::Newer) { MADE_BY_NEWER } else { NOT_READ }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Place {
    Slot(u8),
    Auto(u8),
    Exit,
}

impl Place {
    pub fn name(self) -> String {
        match self {
            Place::Slot(n) => format!("state{n}.bin"),
            Place::Auto(n) => format!("auto{n}.bin"),
            Place::Exit => "exit.bin".into(),
        }
    }

    /// The file name under which older versions store the picture.
    pub fn picture(self) -> String {
        match self {
            Place::Slot(n) => format!("thumb{n}.png"),
            Place::Auto(n) => format!("autothumb{n}.png"),
            Place::Exit => "exitthumb.png".into(),
        }
    }

    pub fn all() -> impl Iterator<Item = Place> {
        (0..SLOTS).map(Place::Slot).chain((0..AUTOS).map(Place::Auto)).chain([Place::Exit])
    }
}

/// A saved state and the data that belongs to it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Moment {
    /// The console's parts as the engine wrote them, in the format of `mdstate`.
    pub console: Vec<u8>,
    /// Mark of the copy of the game (`rom::copy_mark`). For a state of an older version without one: "@address:word" of its
    /// last instruction, or "".
    pub copy: String,
    /// Playthrough id.
    pub tag: String,
    /// What the game's pages keep with this state, such as the land seen.
    pub view: String,
    /// PNG, or empty.
    pub picture: Vec<u8>,
}

/// Names of the parts that are not the console's.
const TAG: &str = "tag";
const VIEW: &str = "view";
const PICTURE: &str = "picture";

impl Moment {
    /// One file, so that a state and its picture stay together. `program` is the program's version.
    pub fn pack(&self, program: &str) -> Vec<u8> {
        let mut own = Vec::with_capacity(self.picture.len() + 200);
        for (name, kind, bytes) in
            [(TAG, Kind::Text, self.tag.as_bytes()), (VIEW, Kind::Text, self.view.as_bytes()), (PICTURE, Kind::U8, &self.picture)]
        {
            if !bytes.is_empty() {
                mdstate::put_bytes(&mut own, name, kind, false, bytes);
            }
        }
        mdstate::file(&self.copy, program, &[&own, &self.console])
    }

    /// `None` if the bytes are not a state in this format.
    pub fn unpack(bytes: &[u8]) -> Option<Moment> {
        let file = mdstate::read(bytes).ok()?;
        let text = |name| mdstate::text(file.body, name).unwrap_or_default();
        let mut moment = Moment { copy: file.copy.into(), tag: text(TAG), view: text(VIEW), ..Default::default() };
        let mut at = 0;
        while let Some((part, next)) = mdstate::part(file.body, at) {
            match part.name {
                b"tag" | b"view" => {}
                b"picture" => moment.picture = part.values.to_vec(),
                _ => moment.console.extend(&file.body[at..next]),
            }
            at = next;
        }
        Some(moment)
    }
}

/// Reads a state file of an older version of the app; `None` if it is not one or is damaged.
pub type Older = fn(&[u8]) -> Option<Moment>;

/// A saved state as the lists show it.
#[derive(Clone, Debug)]
pub struct Shown {
    pub place: Place,
    pub time: u64,
    number: Option<u64>,
    /// From another copy of the game than the one being played.
    pub other: bool,
    pub picture: Vec<u8>,
}

/// What the saves need to know of the game being played.
pub struct Playing {
    pub id: String,
    /// The plain ROM image and its `rom::copy_mark`.
    pub rom: Arc<Vec<u8>>,
    pub copy: String,
    /// It is a disc: its states go on in the middle of what they read from it, so only the same disc and BIOS will do.
    pub disc: bool,
    /// The game's own check of its save, where known.
    pub proof: Option<Proof>,
    /// True if a Tweak could have written this word at this address.
    pub tweaked: Box<dyn Fn(u32, u16) -> bool + Send>,
    pub older: Older,
    /// The program's version, stored in each state.
    pub program: String,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Reason {
    Timer,
    Menu,
    /// The app is going to the background and the system may end it.
    Hidden,
}

/// The state of play when an autosave is considered.
#[derive(Clone, Copy)]
pub struct Now {
    /// Milliseconds of a monotonic clock.
    pub ms: u64,
    pub at_title: bool,
    pub rewinding: bool,
    /// The 68000 has stopped, or the game has gone on without a part of its disc.
    pub stopped: bool,
}

enum Asked {
    Slot {
        slot: u8,
        /// The player was told that it failed.
        told: bool,
        /// No other state was loaded since.
        current: bool,
    },
    Auto { to: Place, play_ms: u64, note: bool },
    Exit,
}

#[derive(Debug, PartialEq)]
pub enum Read {
    Ready(Box<Moment>),
    /// Of another copy of the game: ask `OTHER_COPY_ASK` before loading it.
    Ask(Box<Moment>),
    /// There is no state, or none for this disc; the line to show.
    Nothing(String),
}

/// A message for the player.
#[derive(Debug, PartialEq)]
pub enum Say {
    Line(String),
    /// A minor note, hidden when the player wants only problems shown.
    News(String),
    /// A write failed and will be retried.
    NotSaved,
}

/// Notes and other records of a game's pages, under names the game chooses.
pub struct Notebook {
    keeper: Arc<Keeper>,
    folder: String,
    without_saving: bool,
}

impl Notebook {
    pub fn note(&self, name: &str) -> Result<Option<Vec<u8>>, Trouble> {
        Ok(self.keeper.get(&format!("{}/{name}", self.folder), None)?.map(|k| k.bytes))
    }

    pub fn keep_note(&self, name: &str, bytes: Vec<u8>) {
        if !self.without_saving {
            self.keeper.keep(&format!("{}/{name}", self.folder), bytes, None);
        }
    }
}

/// True if a state with this `Moment::copy` comes from another copy of the game than `rom` with this `mark`. A state that
/// does not say counts as from this one. `tweaked` as in `Playing`.
pub fn other_copy(copy: &str, mark: &str, rom: &[u8], tweaked: &dyn Fn(u32, u16) -> bool) -> bool {
    let Some(last) = copy.strip_prefix('@') else { return !copy.is_empty() && copy != mark };
    let Some((at, word)) = last.split_once(':') else { return false };
    let (Ok(at), Ok(word)) = (at.parse::<u32>(), word.parse::<u16>()) else { return false };
    let here = rom.get(at as usize..at as usize + 2);
    here.is_some_and(|w| u16::from_be_bytes([w[0], w[1]]) != word) && !tweaked(at, word)
}

/// `Playing::copy` for a disc: the disc's mark, then the one of its BIOS.
pub fn disc_copy(disc: &str, bios: &[u8]) -> String {
    format!("{disc}-{}", copy_mark(bios))
}

/// What the states of this disc name as `disc_copy`, the latest state first. `id` is the game's, `disc` the disc's mark.
/// The times decide: a state from another device got its number only when it came here.
pub fn disc_copies(keeper: &Keeper, id: &str, disc: &str) -> Vec<String> {
    let latest = crate::disk::now() + SAME_MOMENT_MS;
    let look = |place: Place| {
        let kept = keeper.get(&format!("save/{id}/{}", place.name()), None).ok()??;
        let copy = mdstate::read(&kept.bytes).ok()?.copy;
        copy.strip_prefix(disc)?.starts_with('-').then(|| ((kept.time <= latest, kept.time, kept.number), copy.to_string()))
    };
    let mut found: Vec<_> = Place::all().filter_map(look).collect();
    found.sort_by(|a, b| b.0.cmp(&a.0));
    found.into_iter().map(|(_, copy)| copy).collect()
}

pub struct Saves {
    keeper: Arc<Keeper>,
    game: Playing,
    shown: Vec<Shown>,
    asked: HashMap<u64, Asked>,
    /// The state replaced by the last load, and whether it was from another copy.
    before_load: Option<(Moment, bool)>,
    /// The slot last saved over, and the number of that save.
    overwrote: Option<(u8, u64)>,
    last: Option<Undo>,
    /// Set while a state of another copy is played: the cartridge's save when it was loaded.
    foreign: Option<Option<Vec<u8>>>,
    battery: Option<Vec<u8>>,
    /// The name of the cartridge's save, and the size of its memory once that is known (`cartridge_of`).
    own: String,
    size: Option<usize>,
    /// There is no save for this memory, only one of another size.
    other_size: bool,
    /// Nothing is written: the cartridge's save cannot be read, or the player chose to play without saving.
    without_saving: bool,
    play_ms: u64,
    touched: bool,
    retry_at: u64,
    noted_at: Option<u64>,
    /// Autosaves that cannot be read and so must not be overwritten.
    barred: Vec<Place>,
    /// The player was told `NEWER_IN_WAY`.
    told_newer: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Undo {
    Load,
    Save,
}

/// True if `a` was saved after `b`. Compares numbers where both have one. Times are used only for files of older
/// versions, and a time in the future comes from a wrong clock.
fn after(a: (Option<u64>, u64), b: (Option<u64>, u64), now: u64) -> bool {
    let future = |time: u64| time > now + SAME_MOMENT_MS;
    match (a.0, b.0) {
        (Some(a), Some(b)) => a > b,
        (Some(_), None) if future(b.1) => true,
        _ => a.1 > b.1 + SAME_MOMENT_MS && !future(a.1),
    }
}

/// Sorted by number. Files of older versions have none and are placed by their time, those from the future last: the
/// clock was set back since.
fn newest_first(shown: Vec<&Shown>) -> Vec<&Shown> {
    let latest = crate::disk::now() + SAME_MOMENT_MS;
    let (mut ours, mut old): (Vec<_>, Vec<_>) = shown.into_iter().partition(|s| s.number.is_some());
    ours.sort_by_key(|s| s.number);
    old.sort_by_key(|s| (s.time <= latest, s.time));
    let mut out = Vec::new();
    loop {
        let old_first = match (ours.last(), old.last()) {
            (Some(ours), Some(old)) => old.time > ours.time && old.time <= latest,
            (None, None) => return out,
            (ours, _) => ours.is_none(),
        };
        out.extend(if old_first { old.pop() } else { ours.pop() });
    }
}

impl Saves {
    pub fn new(keeper: Arc<Keeper>, game: Playing) -> Saves {
        Saves {
            keeper,
            game,
            shown: Vec::new(),
            asked: HashMap::new(),
            before_load: None,
            overwrote: None,
            last: None,
            foreign: None,
            battery: None,
            own: SHARED.into(),
            size: None,
            other_size: false,
            without_saving: false,
            play_ms: 0,
            touched: false,
            retry_at: 0,
            noted_at: None,
            barred: Vec::new(),
            told_newer: false,
        }
    }

    fn key(&self, name: &str) -> String {
        format!("save/{}/{name}", self.game.id)
    }

    /// The cartridge's save, for memory of `size` bytes. A save under the shared name that can be another edition's whole one is
    /// left alone, and this edition keeps its own beside it (`other_size`). One of a size that no edition can have is
    /// returned as it is: ask the player. After an error as well: nothing of the game is written until this is called again
    /// and succeeds.
    pub fn cartridge_of(&mut self, size: usize) -> Result<Option<Kept>, Trouble> {
        self.size = Some(size);
        self.cartridge()
    }

    /// The line for a game that starts without a save beside one of another size.
    pub fn other_size(&self) -> Option<&'static str> {
        self.other_size.then_some(OTHER_SIZE)
    }

    /// The key of the cartridge's save that is in use.
    pub fn cartridge_key(&self) -> String {
        self.key(&self.own)
    }

    /// Reads the cartridge's save and sets `own` to the name it has, also when it cannot be read.
    fn find(&mut self) -> Result<Option<Kept>, Trouble> {
        let (shared, proof) = (self.key(SHARED), self.game.proof);
        self.other_size = false;
        if let Some(size) = self.size {
            self.own = proof::sized(size);
            let own = self.cartridge_key();
            let in_own = self.keeper.get(&own, proof)?;
            let in_shared = self.keeper.get(&shared, proof);
            if in_own.is_some() {
                let in_shared = in_shared.ok().flatten();
                if plays_shared(in_shared.as_ref(), in_own.as_ref(), size) {
                    self.own = SHARED.into();
                    return Ok(in_shared);
                }
                return Ok(in_own);
            }
            // Half of a longer save can have such a size too. Nothing tells the two apart, so it stays in any case.
            let is_others = |kept: &Kept| kept.bytes.len() != size && proof::can_be_whole(&shared, kept.bytes.len());
            if matches!(&in_shared, Ok(Some(kept)) if is_others(kept)) {
                let mut store = self.keeper.store();
                // A sync of an earlier version may have laid the other's save over this one. The next would replace it.
                let covered = store.of_length(&shared, size)?;
                if let Some(kept) = &covered {
                    let _ = store.bring(&own, &kept.bytes, Some(kept.time));
                }
                // A cartridge without save memory misses nothing.
                self.other_size = covered.is_none() && size > 0;
                return Ok(covered);
            }
        }
        self.own = SHARED.into();
        self.keeper.get(&shared, proof)
    }

    /// The same for memory of the size told last, or of any size.
    pub fn cartridge(&mut self) -> Result<Option<Kept>, Trouble> {
        self.without_saving = true;
        let kept = self.find()?;
        self.without_saving = false;
        self.battery = kept.as_ref().map(|k| k.bytes.clone());
        Ok(kept)
    }

    /// Stops all writing for this game until `cartridge` is called again.
    pub fn play_without_saving(&mut self) {
        self.without_saving = true;
    }

    /// Puts a damaged save aside at the player's request, so that the game starts without one. `size` is that of the
    /// cartridge's memory: a save of another size counts as damaged, unless it can be another edition's.
    pub fn put_cartridge_aside(&mut self, size: usize) -> Result<Option<Kept>, Trouble> {
        // Finds out which of the files it is.
        let _ = self.cartridge_of(size);
        let key = self.cartridge_key();
        // What is played now does not follow the save in the shared folder, whichever name that has there.
        shared_folder::forget(&self.keeper, &key)?;
        shared_folder::forget(&self.keeper, &self.key(&proof::sized(size)))?;
        self.keeper.store().put_aside(&key, |bytes| bytes.len() == size)?;
        self.cartridge()
    }

    /// Stores the cartridge's memory. Call it after the game has written to it, before a load or a rewind replaces it, and on
    /// leaving.
    pub fn keep_cartridge(&mut self, memory: &[u8]) {
        // Memory filled with one value was never written by the game, or is a fault.
        let blank = memory.windows(2).all(|w| w[0] == w[1]);
        if self.without_saving || blank || self.battery.as_deref() == Some(memory) {
            return;
        }
        self.battery = Some(memory.to_vec());
        self.keeper.keep(&self.cartridge_key(), memory.to_vec(), self.game.proof);
    }

    /// The explored map that goes with the cartridge's own saves, as older versions kept it.
    pub fn seen_with_cartridge(&self) -> Result<Option<String>, Trouble> {
        Ok(self.keeper.get(&self.key("view-cartridge.json"), None)?.map(|k| String::from_utf8_lossy(&k.bytes).into_owned()))
    }

    /// Storage for the records of the game's pages.
    pub fn notebook(&self) -> Notebook {
        let folder = format!("companion/{}", self.game.id);
        Notebook { keeper: self.keeper.clone(), folder, without_saving: self.without_saving }
    }

    fn open(&self, kept: &Kept) -> Result<Moment, Trouble> {
        let moment = Moment::unpack(&kept.bytes).or_else(|| (self.game.older)(&kept.bytes));
        moment.ok_or_else(|| match mdstate::read(&kept.bytes) {
            Err(Refusal::Newer) => Trouble::Newer,
            _ => Trouble::Damaged,
        })
    }

    fn is_other(&self, copy: &str) -> bool {
        if self.game.disc {
            return copy != self.game.copy;
        }
        other_copy(copy, &self.game.copy, &self.game.rom, &self.game.tweaked)
    }

    /// Reads which states exist. Damaged or unreadable ones are left out of the lists and stay on disk.
    pub fn refresh(&mut self) {
        self.shown = Place::all().filter_map(|place| self.look(place)).collect();
    }

    /// Moves saves that wait under `store::beside` into free slots, each once. They come from an older version, a shared
    /// folder or an undone import. The cartridge's save becomes a state of a freshly started game with that save in it:
    /// `begin` makes its console part, or returns `None` if the save does not fit. Returns a line for the player if any
    /// were moved, or if a cartridge's save found no slot. Saves without a free slot keep waiting. Call `refresh` afterwards.
    pub fn place_earlier(&self, begin: impl Fn(&[u8]) -> Option<Vec<u8>>) -> Option<String> {
        if self.without_saving {
            return None;
        }
        let mut store = self.keeper.store();
        let mut waits = Vec::new();
        // The other name can hold a save for this memory too, for example one from another device. It is the earlier one and
        // not played, so it is offered.
        let other = if self.own == SHARED { self.size.map(proof::sized) } else { Some(SHARED.to_string()) };
        if let Some(other) = other.map(|name| self.key(&name)) {
            if let Ok(Some(kept)) = store.get(&other) {
                if Some(kept.bytes.len()) == self.size && self.battery.as_ref() != Some(&kept.bytes) {
                    let laid = store.bring(&beside(&self.cartridge_key()), &kept.bytes, Some(kept.time));
                    if !matches!(laid, Ok(Brought::Laid | Brought::Same)) {
                        waits.push(other);
                    }
                }
            }
        }
        let mut said = Vec::new();
        let own = [Some(SHARED.into()), self.size.map(proof::sized)].into_iter().flatten().map(|name| (name, None));
        for (name, place) in own.chain(Place::all().map(|place| (place.name(), Some(place)))) {
            let from = beside(&self.key(&name));
            let Ok(Some(kept)) = store.get(&from) else { continue };
            let (what, bytes) = match place {
                None => {
                    let Some(console) = begin(&kept.bytes) else { continue };
                    let moment = Moment { console, copy: self.game.copy.clone(), ..Default::default() };
                    ("the game's own save".into(), moment.pack(&self.game.program))
                }
                Some(Place::Slot(n)) => (format!("slot {n}"), kept.bytes),
                Some(Place::Auto(_)) => ("an autosave".into(), kept.bytes),
                Some(Place::Exit) => ("the Exit state".into(), kept.bytes),
            };
            // From the last slot down, because the player's next save most likely goes to one of the first.
            let mut free = (0..SLOTS).rev().map(Place::Slot);
            let laid = |to: &Place| matches!(store.bring(&self.key(&to.name()), &bytes, Some(kept.time)), Ok(Brought::Laid | Brought::Same));
            let Some(to) = free.find(laid) else {
                if place.is_none() {
                    waits.push(from);
                }
                continue;
            };
            if let Some(picture) = place.map(|place| beside(&self.key(&place.picture()))) {
                if let Ok(Some(kept)) = store.get(&picture) {
                    let _ = store.bring(&self.key(&to.picture()), &kept.bytes, Some(kept.time));
                    let _ = store.put_by(&picture);
                }
            }
            // If this fails, `bring` finds the same contents in the slot the next time.
            let _ = store.put_by(&from);
            let Place::Slot(n) = to else { continue };
            said.push(format!("{what} in slot {n}"));
        }
        let mut lines = Vec::new();
        if !said.is_empty() {
            lines.push(format!("Earlier saves: {}.", said.join(", ")));
        }
        if !waits.is_empty() {
            let places = waits.join(" and ");
            lines.push(format!("An earlier in-game save has no slot yet. It is kept, and an export of your saves holds it as {places}."));
        }
        (!lines.is_empty()).then(|| lines.join(" "))
    }

    fn look(&self, place: Place) -> Option<Shown> {
        let kept = self.keeper.get(&self.key(&place.name()), None).ok()??;
        Some(self.show(place, &kept))
    }

    fn show(&self, place: Place, kept: &Kept) -> Shown {
        let moment = self.open(kept).ok();
        let mut picture = moment.as_ref().map(|m| m.picture.clone()).unwrap_or_default();
        if picture.is_empty() {
            picture = self.keeper.get(&self.key(&place.picture()), None).ok().flatten().map(|k| k.bytes).unwrap_or_default();
        }
        let other = moment.is_some_and(|m| self.is_other(&m.copy));
        Shown { place, time: kept.time, number: kept.number, other, picture }
    }

    pub fn shown(&self, place: Place) -> Option<&Shown> {
        self.shown.iter().find(|s| s.place == place)
    }

    /// The slots to show: the used ones and one empty one, which is the current slot if that is empty.
    pub fn gallery(&self, current: u8) -> Vec<u8> {
        let saved = |n: &u8| self.shown(Place::Slot(*n)).is_some();
        let mut out: Vec<u8> = (0..SLOTS).filter(saved).collect();
        let empty = if current < SLOTS && !saved(&current) { Some(current) } else { (0..SLOTS).find(|n| !saved(n)) };
        out.extend(empty);
        out
    }

    pub fn newest_slot(&self) -> Option<u8> {
        let slots = newest_first(self.shown.iter().filter(|s| matches!(s.place, Place::Slot(_))).collect());
        slots.first().and_then(|s| if let Place::Slot(n) = s.place { Some(n) } else { None })
    }

    /// The autosaves, newest first.
    pub fn autos(&self) -> Vec<&Shown> {
        newest_first(self.shown.iter().filter(|s| matches!(s.place, Place::Auto(_))).collect())
    }

    /// Saves to a slot; `news` reports the result. `make` runs on another thread, because the picture takes time.
    pub fn save(&mut self, slot: u8, make: impl FnOnce() -> Moment + Send + 'static) {
        if slot < SLOTS && !self.without_saving {
            let ticket = self.keep_state(Place::Slot(slot), make);
            self.asked.insert(ticket, Asked::Slot { slot, told: false, current: true });
        }
    }

    fn keep_state(&self, place: Place, make: impl FnOnce() -> Moment + Send + 'static) -> u64 {
        let (copy, program) = (self.game.copy.clone(), self.game.program.clone());
        self.keeper.keep_made(&self.key(&place.name()), move || Moment { copy, ..make() }.pack(&program), None)
    }

    pub fn read(&self, place: Place) -> Result<Read, Trouble> {
        let Some(kept) = self.keeper.get(&self.key(&place.name()), None)? else {
            return Ok(Read::Nothing(match place {
                Place::Slot(n) => format!("Slot {n} is empty"),
                Place::Auto(_) => "Autosave no longer available.".into(),
                Place::Exit => String::new(),
            }));
        };
        let moment = Box::new(self.open(&kept)?);
        Ok(match self.is_other(&moment.copy) {
            true if self.game.disc => Read::Nothing(OTHER_DISC.into()),
            true => Read::Ask(moment),
            false => Read::Ready(moment),
        })
    }

    /// Call after the console has loaded a state. `before` is the state it replaced. Returns the line to show.
    pub fn loaded(&mut self, place: Place, moment: &Moment, before: Moment) -> String {
        let other = self.is_other(&moment.copy);
        self.before_load = Some((before, self.foreign.is_some()));
        self.last = Some(Undo::Load);
        self.set_foreign(other, self.foreign.is_some());
        self.begin();
        let said = match place {
            Place::Slot(n) => format!("Loaded slot {n}"),
            Place::Auto(_) => "Loaded the autosave".into(),
            Place::Exit => "Loaded the Exit state".into(),
        };
        if other { format!("{said}. {OTHER_COPY_LOADED}") } else { said }
    }

    fn set_foreign(&mut self, other: bool, already: bool) {
        if other && !already {
            // The other copy may write a cartridge save that this one cannot use.
            if let Some(battery) = &self.battery {
                let key = self.cartridge_key();
                let mut store = self.keeper.store();
                // `place_earlier` offers it at the next start, unless an earlier one still waits there.
                if !matches!(store.bring(&beside(&key), battery, None), Ok(Brought::Laid | Brought::Same)) {
                    let _ = store.copy_aside(&key, battery);
                }
            }
        }
        for asked in self.asked.values_mut() {
            if let Asked::Slot { current, .. } = asked {
                *current = false;
            }
        }
        self.foreign = other.then(|| self.battery.clone());
    }

    /// True while autosaves and the Exit state are off because a state of another copy is being played.
    pub fn paused(&self) -> bool {
        self.foreign.is_some()
    }

    /// The state replaced by the last load, for Undo load state. Can be taken once.
    pub fn undo_load(&mut self) -> Result<Moment, &'static str> {
        let (moment, was_foreign) = self.before_load.take().ok_or("No load to undo")?;
        if let Some(Some(battery)) = self.foreign.take() {
            self.keep_cartridge(&battery);
        }
        self.set_foreign(was_foreign, true);
        self.begin();
        Ok(moment)
    }

    /// Undo save state: restores what the slot held.
    pub fn undo_save(&mut self) -> Result<&'static str, &'static str> {
        // A save that still waits to be written is the last one, whatever its slot.
        let waiting = self.asked.iter().filter_map(|(ticket, asked)| if let Asked::Slot { slot, .. } = asked { Some((*ticket, *slot)) } else { None });
        if let Some((_, slot)) = waiting.max() {
            if self.keeper.cancel(&self.key(&Place::Slot(slot).name())) != Some(true) {
                return Err(STILL_SAVING);
            }
            self.asked.retain(|_, asked| !matches!(asked, Asked::Slot { slot: of, .. } if *of == slot));
            self.refresh();
            return Ok("Save undone");
        }
        let (slot, number) = self.overwrote.take().ok_or("No save to undo")?;
        let key = self.key(&Place::Slot(slot).name());
        let done = self.keeper.store().take_back(&key, number);
        self.refresh();
        match done {
            Ok(true) => Ok("Save undone"),
            Ok(false) => Err("No save to undo"),
            Err(_) => {
                self.overwrote = Some((slot, number));
                Err(NOT_SAVED)
            }
        }
    }

    /// The undo to show where there is room for one: of the last action, else of the other kind.
    pub fn undo(&self) -> Option<Undo> {
        match (self.before_load.is_some(), self.overwrote.is_some()) {
            (true, true) => self.last,
            (true, false) => Some(Undo::Load),
            (false, true) => Some(Undo::Save),
            _ => None,
        }
    }

    /// Whether a load and whether a save can be undone.
    pub fn undos(&self) -> (bool, bool) {
        (self.before_load.is_some(), self.overwrote.is_some())
    }

    /// Restarts the count of play time, after a load, a rewind or an autosave.
    pub fn begin(&mut self) {
        self.play_ms = 0;
        self.touched = false;
    }

    /// Counts a played frame; `touched` if the player pressed or touched something for the game.
    pub fn played(&mut self, ms: u64, touched: bool) {
        self.play_ms += ms;
        self.touched |= touched;
    }

    /// Whether an autosave is due. Never on the title screen or without input since the last one: an attract mode would push
    /// out a good autosave.
    pub fn auto_due(&self, every_minutes: u64, reason: Reason, now: Now) -> bool {
        let play = if reason == Reason::Timer { every_minutes * 60_000 } else { LEAST_PLAY_MS };
        let writing = self.asked.values().any(|a| matches!(a, Asked::Auto { .. }));
        every_minutes > 0
            && self.touched
            && self.play_ms >= play
            && !(now.at_title || now.rewinding || now.stopped)
            && !(self.paused() || self.without_saving || writing)
            && (reason != Reason::Timer || now.ms >= self.retry_at)
    }

    /// Writes an autosave to a free place, or over the oldest of the three.
    pub fn autosave(&mut self, make: impl FnOnce() -> Moment + Send + 'static, reason: Reason, now: Now) {
        let mut free = (0..AUTOS).map(Place::Auto).filter(|p| !self.barred.contains(p) && self.shown(*p).is_none());
        let oldest = self.autos().iter().rev().map(|s| s.place).find(|p| !self.barred.contains(p));
        let to = free.next().or(oldest).unwrap_or(Place::Auto(0));
        let note = reason == Reason::Timer && self.noted_at.is_none_or(|at| now.ms - at > NOTE_MS);
        if note {
            self.noted_at = Some(now.ms);
        }
        let ticket = self.keep_state(to, make);
        self.asked.insert(ticket, Asked::Auto { to, play_ms: self.play_ms, note });
        self.begin();
    }

    pub fn exit_allowed(&self, now: Now) -> bool {
        !(self.paused() || self.without_saving || now.at_title || now.rewinding || now.stopped)
    }

    /// Saves the Exit state, for "Auto save state on exit". Call it last on leaving, so that its number is higher than those
    /// of the other saves.
    pub fn save_exit(&mut self, make: impl FnOnce() -> Moment + Send + 'static) {
        let ticket = self.keep_state(Place::Exit, make);
        self.asked.insert(ticket, Asked::Exit);
    }

    /// The Exit state for "Auto load state on start", or the line that says why it is not loaded.
    pub fn exit_at_start(&self, wall_clock: u64) -> Result<Option<Moment>, String> {
        let key = self.key("exit.bin");
        let exit = match self.keeper.get(&key, None) {
            Ok(Some(exit)) => exit,
            Ok(None) => return Ok(None),
            Err(why) => return Err(not_read(&why).into()),
        };
        let battery = self.keeper.get(&self.cartridge_key(), None).ok().flatten().map(|k| (k.number, k.time));
        let states = self.shown.iter().filter(|s| s.place != Place::Exit).map(|s| (s.number, s.time));
        if states.chain(battery).any(|other| after(other, (exit.number, exit.time), wall_clock)) {
            return Err(EXIT_IS_OLD.into());
        }
        match self.open(&exit) {
            Ok(moment) if self.is_other(&moment.copy) => Err(if self.game.disc { OTHER_DISC } else { OTHER_COPY_EXIT }.into()),
            Ok(moment) => Ok(Some(moment)),
            Err(why) => Err(not_read(&why).into()),
        }
    }

    /// The results of the writes since the last call, as messages for the player.
    pub fn news(&mut self, now_ms: u64) -> Vec<Say> {
        let mut out = Vec::new();
        for outcome in self.keeper.outcomes() {
            let asked = self.asked.remove(&outcome.ticket);
            let ours = asked.is_some();
            let place = Place::all().find(|p| outcome.key == self.key(&p.name()));
            let number = match outcome.done {
                Ok(number) => number,
                // The newer write reports its own result.
                Err(Trouble::Replaced) => continue,
                Err(trouble) => {
                    match asked {
                        Some(Asked::Slot { slot, told, current }) => {
                            let newer = matches!(trouble, Trouble::Newer);
                            if !told {
                                out.push(Say::Line(if newer { NEWER_IN_SLOT } else { NOT_SAVED }.into()));
                            }
                            if newer {
                                continue;
                            }
                            self.asked.insert(outcome.ticket, Asked::Slot { slot, told: true, current });
                        }
                        Some(Asked::Auto { to, play_ms, .. }) => {
                            if !matches!(trouble, Trouble::Unwritten(_)) {
                                self.barred.push(to);
                            }
                            self.retry_at = now_ms + RETRY_MS;
                            self.play_ms += play_ms;
                            self.touched = true;
                        }
                        Some(Asked::Exit) | None => {}
                    }
                    if place.is_some_and(|place| self.barred.contains(&place)) {
                        self.keeper.give_up(outcome.ticket);
                        // The next autosave comes soon and goes to another place.
                        if (0..AUTOS).any(|n| !self.barred.contains(&Place::Auto(n))) {
                            continue;
                        }
                    }
                    if matches!(trouble, Trouble::Newer) {
                        if !std::mem::replace(&mut self.told_newer, true) {
                            out.push(Say::Line(NEWER_IN_WAY.into()));
                        }
                        continue;
                    }
                    if !out.contains(&Say::NotSaved) {
                        out.push(Say::NotSaved);
                    }
                    continue;
                }
            };
            match asked {
                Some(Asked::Slot { slot, current, .. }) => {
                    let held = self.shown(Place::Slot(slot)).is_some();
                    self.overwrote = held.then_some((slot, number));
                    self.last = Some(Undo::Save);
                    if current {
                        // The player keeps this state, so autosaves resume.
                        self.foreign = None;
                    }
                    out.push(Say::Line(format!("Saved to slot {slot}")));
                }
                Some(Asked::Auto { note: true, .. }) => out.push(Say::News("Autosaved".into())),
                _ => {}
            }
            if let Some(place) = place {
                // A state written from here is not read back, because storage can be slow. Any other file may have changed since.
                let written = ours.then(|| Kept { bytes: outcome.bytes.to_vec(), time: crate::disk::now(), number: Some(number), earlier: false });
                let shown = written.map_or_else(|| self.look(place), |kept| Some(self.show(place, &kept)));
                self.shown.retain(|s| s.place != place);
                self.shown.extend(shown);
            }
        }
        out
    }

    /// True while a write requested here has no result yet.
    pub fn writing(&self) -> bool {
        !self.asked.is_empty()
    }

    /// Waits for all writes on leaving the game. False if something is not saved: ask the player before leaving.
    pub fn leave(&self) -> bool {
        self.keeper.flush(Duration::from_secs(10)) && !self.keeper.refused()
    }
}

/// The slot `step` places further, wrapping around.
pub fn step_slot(slot: u8, step: i32) -> u8 {
    (slot as i32 % SLOTS as i32 + step).rem_euclid(SLOTS as i32) as u8
}
