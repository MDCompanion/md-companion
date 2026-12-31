// SPDX-License-Identifier: GPL-3.0-only
//! Saves and other files, stored by key ("save/<game>/battery.bin"). A failed write never loses the last good copy.
//!
//! A key has two files, `<key>.kept1` and `<key>.kept2`. A write goes to a temporary file, is flushed to the device, and
//! then replaces the older of the two, so the newer one is untouched until the write is complete. Each file ends in a
//! checksum of its contents and holds a number that grows with every write of the same game. That number, not the
//! clock, decides which file is newer.
//!
//! The plain file `<key>` belongs to older versions of the app. This program only reads it, except in `bring`, which
//! creates it from data that an older version stored elsewhere. Each numbered file records the size and checksum the
//! plain file had when the numbered one was written. If the plain file has changed since, an older version wrote it
//! later, so it is the newest save.

use crate::disk::{safe, Disk};
use crate::proof;
use std::collections::{BTreeSet, HashMap};
use std::fmt;
use std::io;

const MAGIC: &[u8; 4] = b"MDCK";
const VERSION: u16 = 1;
/// Magic, version, number, time, then the plain file's size and checksum.
const HEAD: usize = 4 + 2 + 8 + 8 + 4 + 4;
const TAIL: usize = 4;
const ENDS: [&str; 2] = [".kept1", ".kept2"];
const DAMAGED: &str = ".damaged";
/// Suffix of a save that something else replaced. Not loaded as a save, only kept as a copy.
const BEFORE: &str = ".before";
const UNFINISHED: &str = ".tmp";

/// Checks whether the game would accept these bytes. The app can be paused in the middle of the game's own save.
pub type Proof = fn(&[u8]) -> bool;

/// Saves whose times are this close count as made at the same moment.
pub(crate) const SAME_MOMENT_MS: u64 = 5000;

/// The largest value that can be stored, far above any real save.
pub const MOST: usize = 64 << 20;

#[derive(Clone, Debug, PartialEq)]
pub struct Kept {
    pub bytes: Vec<u8>,
    /// Milliseconds since 1970, for display.
    pub time: u64,
    /// Grows with each write of the same game; `None` for a plain file.
    pub number: Option<u64>,
    /// Another file of this key is damaged and may have held a newer save.
    pub earlier: bool,
}

#[derive(Debug)]
pub enum Trouble {
    /// The read may succeed later, so nothing may be written over it.
    Unreadable(io::Error),
    /// Written by a later version of the program.
    Newer,
    /// Files exist but none is intact.
    Damaged,
    /// The write failed. The existing saves are unchanged.
    Unwritten(io::Error),
    /// The game is blocked until an unfinished import is undone (`Store::held`).
    Held,
    /// Not a failure: a newer write of the same key replaced this one in the queue.
    Replaced,
}

impl fmt::Display for Trouble {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Trouble::Unreadable(e) => write!(f, "could not be read ({e})"),
            Trouble::Newer => f.write_str("was made by a newer version of the app"),
            Trouble::Damaged => f.write_str("is damaged"),
            Trouble::Unwritten(e) => write!(f, "could not be written ({e})"),
            Trouble::Held => f.write_str("waits until an unfinished import is put back"),
            Trouble::Replaced => f.write_str("gave way to a newer one"),
        }
    }
}

struct Record {
    number: u64,
    time: u64,
    plain: (u32, u32),
    bytes: Vec<u8>,
}

enum Opened {
    None,
    Whole(Record),
    Damaged,
}

/// Whether the game with memory of `size` bytes is played with the save under the shared name, where `own` is the one under
/// the name of that size: the later of the two. A save from another device got its number when it came here, so the times
/// decide, and the numbers only where the times are close or one of them cannot be right.
pub(crate) fn plays_shared(shared: Option<&Kept>, own: Option<&Kept>, size: usize) -> bool {
    let Some(shared) = shared.filter(|kept| kept.bytes.len() == size) else { return false };
    let Some(own) = own else { return true };
    let latest = crate::disk::now() + SAME_MOMENT_MS;
    let told = [shared, own].iter().all(|kept| kept.time > 0 && kept.time <= latest);
    if told && shared.time.abs_diff(own.time) > SAME_MOMENT_MS { shared.time > own.time } else { shared.number > own.number }
}

/// Length and checksum, used to compare contents.
pub fn mark(bytes: &[u8]) -> (u32, u32) {
    (bytes.len() as u32, crc32fast::hash(bytes))
}

fn pack(number: u64, time: u64, plain: (u32, u32), bytes: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(HEAD + bytes.len() + TAIL);
    out.extend(MAGIC);
    out.extend(VERSION.to_le_bytes());
    out.extend(number.to_le_bytes());
    out.extend(time.to_le_bytes());
    out.extend(plain.0.to_le_bytes());
    out.extend(plain.1.to_le_bytes());
    out.extend(bytes);
    out.extend(crc32fast::hash(&out).to_le_bytes());
    out
}

fn unpack(mut all: Vec<u8>) -> Result<Opened, Trouble> {
    // Every version ends in this checksum, so a file of a newer version can be told from a damaged one.
    let Some(end) = all.len().checked_sub(TAIL).filter(|&end| end >= HEAD) else { return Ok(Opened::Damaged) };
    if all[..4] != *MAGIC || all[end..] != crc32fast::hash(&all[..end]).to_le_bytes() {
        return Ok(Opened::Damaged);
    }
    if all[4..6] != VERSION.to_le_bytes() {
        return Err(Trouble::Newer);
    }
    let long = |at: usize| u64::from_le_bytes(all[at..at + 8].try_into().unwrap());
    let word = |at: usize| u32::from_le_bytes(all[at..at + 4].try_into().unwrap());
    let (number, time, plain) = (long(6), long(14), (word(22), word(26)));
    if number == u64::MAX {
        // No save could come after it.
        return Ok(Opened::Damaged);
    }
    all.truncate(end);
    all.drain(..HEAD);
    Ok(Opened::Whole(Record { number, time, plain, bytes: all }))
}

/// The two numbered files of a key and its plain file.
struct Pair {
    ours: [Opened; 2],
    plain: Option<(Vec<u8>, u64)>,
}

#[derive(Clone, Copy, PartialEq)]
enum Which {
    Ours(usize),
    Plain,
}

impl Pair {
    fn number(&self, i: usize) -> Option<u64> {
        match &self.ours[i] {
            Opened::Whole(r) => Some(r.number),
            _ => None,
        }
    }

    fn plain_mark(&self) -> (u32, u32) {
        self.plain.as_ref().map_or((0, 0), |(bytes, _)| mark(bytes))
    }

    /// The newest copy that passes `proof`, or the newest of all if none does.
    fn best(&self, proof: Option<Proof>) -> Option<Which> {
        let mut order: Vec<usize> = (0..2).filter(|&i| self.number(i).is_some()).collect();
        order.sort_by_key(|&i| std::cmp::Reverse(self.number(i)));
        let mut order: Vec<Which> = order.into_iter().map(Which::Ours).collect();
        if let Some((bytes, _)) = &self.plain {
            // The plain file is newer than any numbered file that recorded other contents for it.
            let now = mark(bytes);
            let since = order.iter().take_while(|&&which| self.record(which).is_some_and(|r| r.plain == now)).count();
            order.insert(since, Which::Plain);
        }
        let accepted = |which: &Which| proof.is_none_or(|proof| proof(self.bytes(*which)));
        order.iter().copied().find(accepted).or(order.first().copied())
    }

    fn record(&self, which: Which) -> Option<&Record> {
        match which {
            Which::Ours(i) => match &self.ours[i] {
                Opened::Whole(r) => Some(r),
                _ => None,
            },
            Which::Plain => None,
        }
    }

    fn bytes(&self, which: Which) -> &[u8] {
        match which {
            Which::Plain => self.plain.as_ref().map_or(&[], |(bytes, _)| bytes),
            _ => self.record(which).map_or(&[], |r| &r.bytes),
        }
    }

    fn damaged(&self) -> bool {
        self.ours.iter().any(|o| matches!(o, Opened::Damaged))
    }

    fn take(self, which: Which) -> Kept {
        let earlier = self.damaged();
        let Pair { ours: [first, second], plain } = self;
        match (which, first, second) {
            (Which::Ours(0), Opened::Whole(r), _) | (Which::Ours(1), _, Opened::Whole(r)) => {
                Kept { bytes: r.bytes, time: r.time, number: Some(r.number), earlier }
            }
            _ => {
                let (bytes, time) = plain.unwrap_or_default();
                Kept { bytes, time, number: None, earlier }
            }
        }
    }
}

/// Result of `Store::bring`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Brought {
    Laid,
    /// The same contents are already here, or there was nothing to store.
    Same,
    /// Other contents are here and count as newer.
    Taken,
}

/// The key for a save that lost its place to a newer one, stored under the same game.
pub fn beside(key: &str) -> String {
    let (folder, name) = key.rsplit_once('/').unwrap_or(("", key));
    format!("{folder}/earlier/{name}")
}

fn open_in(disk: &dyn Disk, key: &str) -> Result<Pair, Trouble> {
    if !safe(key) {
        return Err(Trouble::Unreadable(io::ErrorKind::InvalidInput.into()));
    }
    let read = |end: &str| disk.read(&format!("{key}{end}")).map_err(Trouble::Unreadable);
    let ours = |end: &str| read(end)?.map_or(Ok(Opened::None), |f| unpack(f.bytes));
    let plain = read("")?.map(|f| (f.bytes, f.time));
    Ok(Pair { ours: [ours(ENDS[0])?, ours(ENDS[1])?], plain })
}

/// Reads a key from a folder with this program's layout, as `Store::get_proved` does.
pub fn read_in(disk: &dyn Disk, key: &str, proof: Option<Proof>) -> Result<Option<Kept>, Trouble> {
    let mut pair = open_in(disk, key)?;
    // Older versions write whole files. An empty one means the device was full.
    let empty = pair.plain.take_if(|(bytes, _)| bytes.is_empty()).is_some();
    match pair.best(proof.or_else(|| proof::of_key(key))) {
        Some(which) => Ok(Some(pair.take(which))),
        None if pair.damaged() || empty => Err(Trouble::Damaged),
        None => Ok(None),
    }
}

pub struct Store {
    saves: Box<dyn Disk>,
    /// Files that belong to this device only. Players sync `saves` between devices, so files that would undo another
    /// device's saves must not be in it.
    own: Box<dyn Disk>,
    /// The highest number in each `group`, once all its files were read.
    numbers: HashMap<String, u64>,
    /// Games that may not be read or written because an interrupted import is not undone yet: a save made now could be lost
    /// when it is. "" means all games. Only `carry::recover` changes this.
    pub(crate) held: BTreeSet<String>,
    now: fn() -> u64,
}

/// True for keys stored in `own`: an import in progress, the settings, the library, the shared folder's record.
fn of_device(key: &str) -> bool {
    key.starts_with("import/") || [crate::settings::FILE, crate::library::FILE, crate::shared_folder::SEEN, crate::carry::BROUGHT].contains(&key)
}

/// The game's part of a key.
pub(crate) fn game(key: &str) -> &str {
    key.split('/').nth(1).unwrap_or(key)
}

/// The part of a key that shares one number sequence: all files of a game, so that a state and the cartridge's save can
/// be compared by number.
fn group(key: &str) -> &str {
    let mut slashes = key.match_indices('/').map(|(at, _)| at);
    slashes.next();
    slashes.next().map_or(key, |at| &key[..at])
}

impl Store {
    pub fn new(saves: Box<dyn Disk>, own: Box<dyn Disk>) -> Store {
        Store { saves, own, numbers: HashMap::new(), held: BTreeSet::new(), now: crate::disk::now }
    }

    /// Replaces the clock, for tests.
    pub fn with_clock(mut self, now: fn() -> u64) -> Store {
        self.now = now;
        self
    }

    pub(crate) fn clock(&self) -> u64 {
        (self.now)()
    }

    /// True while an interrupted import still has to be undone.
    pub fn holds(&self) -> bool {
        !self.held.is_empty()
    }

    /// The games blocked by it; "" means all games.
    pub fn held(&self) -> impl Iterator<Item = &str> {
        self.held.iter().map(String::as_str)
    }

    fn free(&self, key: &str) -> Result<(), Trouble> {
        let held = !self.held.is_empty() && !of_device(key) && (self.held.contains("") || self.held.contains(game(key)));
        if held { Err(Trouble::Held) } else { Ok(()) }
    }

    fn disk(&self, key: &str) -> &dyn Disk {
        if of_device(key) { &*self.own } else { &*self.saves }
    }

    fn open(&self, key: &str) -> Result<Pair, Trouble> {
        self.free(key)?;
        open_in(self.disk(key), key)
    }

    pub fn get(&self, key: &str) -> Result<Option<Kept>, Trouble> {
        self.get_proved(key, None)
    }

    /// The newest copy the game would accept, or the newest of all if there is none. `None` only when the key has no file.
    /// Without a `proof` the one of the key's game is used, so that a half-written save is never exported or kept in place
    /// of a whole one.
    pub fn get_proved(&self, key: &str, proof: Option<Proof>) -> Result<Option<Kept>, Trouble> {
        self.free(key)?;
        read_in(self.disk(key), key, proof)
    }

    /// The newest copy of this length, for a key whose newest copy has another length.
    pub fn of_length(&self, key: &str, length: usize) -> Result<Option<Kept>, Trouble> {
        let pair = self.open(key)?;
        let fits = |i: &usize| matches!(&pair.ours[*i], Opened::Whole(r) if r.bytes.len() == length);
        let newest = (0..2).filter(fits).max_by_key(|&i| pair.number(i)).map(Which::Ours);
        let plain = (pair.bytes(Which::Plain).len() == length && length > 0).then_some(Which::Plain);
        Ok(newest.or(plain).map(|which| pair.take(which)))
    }

    /// Where a cartridge's save of this length that comes from elsewhere belongs, by the rule of `Saves::cartridge_of`: never
    /// over one of another length, and where both names hold one of this length, the one that is played. Any other key is
    /// returned as it is.
    pub fn place_of(&self, key: &str, length: usize) -> Result<String, Trouble> {
        let Some((folder, _)) = key.rsplit_once('/').filter(|_| proof::is_cartridge(key)) else { return Ok(key.into()) };
        let here = |key: &str| match self.get(key) {
            Err(Trouble::Damaged) => Ok(None),
            kept => kept,
        };
        let (own, shared) = (format!("{folder}/{}", proof::sized(length)), format!("{folder}/{}", proof::SHARED));
        Ok(match (here(&own)?, here(&shared)?) {
            (None, None) => key.into(),
            (in_own, in_shared) if plays_shared(in_shared.as_ref(), in_own.as_ref(), length) => shared,
            _ => own,
        })
    }

    pub fn set(&mut self, key: &str, bytes: &[u8]) -> Result<u64, Trouble> {
        self.set_proved(key, bytes, None, None)
    }

    /// Writes without ever replacing the best existing copy. `time` is given only for a save that comes from elsewhere.
    /// Returns the save's number.
    pub fn set_proved(&mut self, key: &str, bytes: &[u8], proof: Option<Proof>, time: Option<u64>) -> Result<u64, Trouble> {
        if bytes.len() > MOST {
            return Err(Trouble::Unwritten(io::ErrorKind::FileTooLarge.into()));
        }
        let pair = self.open(key)?;
        let to = match pair.best(proof.or_else(|| proof::of_key(key))) {
            Some(Which::Ours(i)) => 1 - i,
            // The missing or damaged one, else the older, so that the newer one stays beside the plain file.
            _ => usize::from(pair.number(0) > pair.number(1)),
        };
        let file = format!("{key}{}", ENDS[to]);
        // Another instance of the program may have written this key.
        let number = self.highest(group(key)).max(pair.number(0).unwrap_or(0)).max(pair.number(1).unwrap_or(0)).saturating_add(1);
        let plain = pair.plain_mark();
        let disk = self.disk(key);
        let aside = match &pair.ours[to] {
            Opened::Damaged => Some(DAMAGED),
            // Written before an older version changed the plain file.
            Opened::Whole(r) if r.plain != plain => Some(BEFORE),
            _ => None,
        };
        if let Some(end) = aside {
            disk.rename(&file, &format!("{file}{end}")).map_err(Trouble::Unwritten)?;
        }
        // The process id keeps two running instances from sharing a temporary file.
        let unfinished = format!("{key}.{}{UNFINISHED}", std::process::id());
        let written = disk.write(&unfinished, &pack(number, time.unwrap_or_else(self.now), plain, bytes)).and_then(|()| disk.rename(&unfinished, &file));
        if let Err(e) = written {
            // A partial file must not keep a full device full.
            let _ = disk.remove(&unfinished);
            return Err(Trouble::Unwritten(e));
        }
        if let Some(highest) = self.numbers.get_mut(group(key)) {
            *highest = number;
        }
        Ok(number)
    }

    /// Stores data that an older version kept elsewhere, as the plain file with that time. Does nothing if an intact copy
    /// exists, because that one is newer.
    pub fn bring(&mut self, key: &str, bytes: &[u8], time: Option<u64>) -> Result<Brought, Trouble> {
        let pair = match self.open(key) {
            Err(Trouble::Newer) => return Ok(Brought::Taken),
            pair => pair?,
        };
        // An empty file would be read as a damaged one.
        let whole = [Which::Plain, Which::Ours(0), Which::Ours(1)].map(|which| pair.bytes(which));
        if bytes.is_empty() || whole.contains(&bytes) {
            return Ok(Brought::Same);
        }
        if (0..2).any(|i| pair.number(i).is_some()) || !pair.bytes(Which::Plain).is_empty() {
            return Ok(Brought::Taken);
        }
        let unfinished = format!("{key}.{}{UNFINISHED}", std::process::id());
        let disk = self.disk(key);
        if disk.read(&format!("{key}{BEFORE}")).map_err(Trouble::Unreadable)?.is_some_and(|f| f.bytes == bytes) {
            return Ok(Brought::Same);
        }
        let written = disk.write_dated(&unfinished, bytes, time).and_then(|()| disk.rename(&unfinished, key));
        if written.is_err() {
            let _ = disk.remove(&unfinished);
        }
        written.map(|()| Brought::Laid).map_err(Trouble::Unwritten)
    }

    /// Renames a key's files so that they are no longer read, once the data from `bring` has been used. Data that came with
    /// a backup is in numbered files.
    pub fn put_by(&mut self, key: &str) -> Result<(), Trouble> {
        self.free(key)?;
        for end in ["", ENDS[0], ENDS[1]] {
            match self.disk(key).rename(&format!("{key}{end}"), &format!("{key}{end}{BEFORE}")) {
                Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                done => done.map_err(Trouble::Unwritten)?,
            }
        }
        Ok(())
    }

    /// Stores a second copy of the key's contents that normal writes do not replace.
    pub fn copy_aside(&mut self, key: &str, bytes: &[u8]) -> Result<(), Trouble> {
        self.free(key)?;
        let unfinished = format!("{key}.{}{UNFINISHED}", std::process::id());
        let disk = self.disk(key);
        let done = disk.write(&unfinished, bytes).and_then(|()| disk.rename(&unfinished, &format!("{key}{BEFORE}")));
        if done.is_err() {
            let _ = disk.remove(&unfinished);
        }
        done.map_err(Trouble::Unwritten)
    }

    /// `copy_aside`, unless there is such a copy already.
    pub fn copy_aside_once(&mut self, key: &str, bytes: &[u8]) -> Result<(), Trouble> {
        match self.disk(key).read(&format!("{key}{BEFORE}")) {
            Ok(Some(_)) => Ok(()),
            Ok(None) => self.copy_aside(key, bytes),
            Err(error) => Err(Trouble::Unreadable(error)),
        }
    }

    /// Renames damaged files, and those whose contents do not pass `fits`, after the player was told, so that the key can be
    /// used again. One that can be the whole save of another edition stays where it is.
    pub fn put_aside(&mut self, key: &str, fits: impl Fn(&[u8]) -> bool) -> Result<(), Trouble> {
        let pair = self.open(key)?;
        let of_no_use = |bytes: &[u8]| !fits(bytes) && !(proof::is_cartridge(key) && proof::can_be_whole(key, bytes.len()));
        let useless = |ours: &Opened| match ours {
            Opened::None => false,
            Opened::Whole(r) => of_no_use(&r.bytes),
            Opened::Damaged => true,
        };
        let plain = pair.plain.as_ref().is_some_and(|(bytes, _)| bytes.is_empty() || of_no_use(bytes));
        let disk = self.disk(key);
        for (end, useless) in [(ENDS[0], useless(&pair.ours[0])), (ENDS[1], useless(&pair.ours[1])), ("", plain)] {
            if !useless {
                continue;
            }
            let file = format!("{key}{end}");
            // One put aside before stays too.
            let mut to = format!("{file}{DAMAGED}");
            for n in 2.. {
                if disk.read(&to).map_err(Trouble::Unreadable)?.is_none() {
                    break;
                }
                to = format!("{file}.{n}{DAMAGED}");
            }
            disk.rename(&file, &to).map_err(Trouble::Unwritten)?;
        }
        Ok(())
    }

    /// Undoes the write with this number, so that the save before it is the newest again. False if it is no longer the
    /// newest.
    pub fn take_back(&mut self, key: &str, number: u64) -> Result<bool, Trouble> {
        let pair = self.open(key)?;
        let Some(i) = (0..2).find(|&i| pair.number(i) == Some(number)) else { return Ok(false) };
        if pair.number(1 - i) > Some(number) {
            return Ok(false);
        }
        self.disk(key).remove(&format!("{key}{}", ENDS[i])).map_err(Trouble::Unwritten)?;
        Ok(true)
    }

    /// Deletes a key permanently. A player's save only at their request.
    pub fn delete(&mut self, key: &str) -> Result<(), Trouble> {
        self.free(key)?;
        for end in ["", ENDS[0], ENDS[1]] {
            self.disk(key).remove(&format!("{key}{end}")).map_err(Trouble::Unwritten)?;
        }
        Ok(())
    }

    /// Every key that starts with `prefix`, sorted. Skips temporary files and files that were put aside.
    pub fn keys(&self, prefix: &str) -> Result<Vec<String>, Trouble> {
        let folder = prefix.rfind('/').map_or("", |at| &prefix[..at]);
        let mut keys: Vec<String> = Vec::new();
        for path in self.disk(prefix).list(folder).map_err(Trouble::Unreadable)? {
            if path.ends_with(UNFINISHED) || path.ends_with(".partial") || path.ends_with(DAMAGED) || path.ends_with(BEFORE) {
                continue;
            }
            let key = ENDS.iter().find_map(|end| path.strip_suffix(end)).unwrap_or(&path);
            if key.starts_with(prefix) {
                keys.push(key.to_string());
            }
        }
        keys.sort();
        keys.dedup();
        Ok(keys)
    }

    /// The highest number in a group's files. Unreadable files are skipped, so that they do not block other saves. The result
    /// can then be too low, and is not cached.
    fn highest(&mut self, group: &str) -> u64 {
        if let Some(&number) = self.numbers.get(group) {
            return number;
        }
        let below = if group.contains('/') { format!("{group}/") } else { group.to_string() };
        let keys = self.keys(&below);
        let mut complete = keys.is_ok();
        let mut highest = 0;
        for key in keys.unwrap_or_default() {
            match self.open(&key) {
                Ok(pair) => highest = highest.max(pair.number(0).unwrap_or(0)).max(pair.number(1).unwrap_or(0)),
                Err(trouble) => complete &= matches!(trouble, Trouble::Newer),
            }
        }
        if complete {
            self.numbers.insert(group.to_string(), highest);
        }
        highest
    }
}
