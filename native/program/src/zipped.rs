// SPDX-License-Identifier: GPL-3.0-only
//! Files inside a ZIP that is far too large to unpack, such as a disc: each can be read from any place, without its being
//! unpacked to disk or held whole.
//!
//! Packed data can only be unpacked from its start. While that goes on, the unpacker is kept as it is at every megabyte, so
//! that it later begins at the nearest of these points.

use crate::packed::{central_directory, number, Entry, ZipEntry, DAMAGED};
use miniz_oxide::inflate::core::inflate_flags::TINFL_FLAG_HAS_MORE_INPUT;
use miniz_oxide::inflate::core::{decompress, DecompressorOxide};
use miniz_oxide::inflate::TINFLStatus;
use std::borrow::Cow;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

/// How far back packed data can refer. The unpacker writes round and round in so much.
const WINDOW: usize = 0x8000;
/// Bytes between two points, a multiple of the window.
const EVERY: u64 = 1 << 20;
/// Packed bytes read at a time.
const PIECE: u64 = 0x1_0000;
/// The largest table of contents accepted.
const MOST_TABLE: u64 = 32 << 20;
/// Enough for a complete 100-minute disc even with compression overhead.
const MOST_TRACK: u64 = 1 << 30;

fn damaged() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, DAMAGED)
}

fn part(file: &Mutex<File>, at: u64, size: u64) -> io::Result<Vec<u8>> {
    let mut file = file.lock().unwrap_or_else(|e| e.into_inner());
    file.seek(SeekFrom::Start(at))?;
    let mut bytes = vec![0; size as usize];
    file.read_exact(&mut bytes)?;
    Ok(bytes)
}

pub struct Zip {
    file: Arc<Mutex<File>>,
    length: u64,
    entries: Vec<ZipEntry>,
}

impl Zip {
    pub fn open(mut file: File) -> io::Result<Zip> {
        let length = file.seek(SeekFrom::End(0))?;
        let file = Mutex::new(file);
        let read = |at: u64, size: u64| {
            if size > MOST_TABLE || at.checked_add(size)? > length {
                return None;
            }
            part(&file, at, size).ok().map(Cow::Owned)
        };
        let entries = central_directory(length, read).ok_or_else(damaged)?;
        Ok(Zip { file: Arc::new(file), length, entries })
    }

    pub fn entries(&self) -> impl Iterator<Item = &Entry> {
        self.entries.iter().map(|e| &e.entry)
    }

    /// Prefer the spelling on the sheet. Some sheets came from a case-insensitive file system.
    pub fn file(&self, name: &str) -> io::Result<Member> {
        let exact = self.entries.iter().any(|e| e.entry.name == name);
        let mut matches = self.entries.iter().filter(|e| {
            if exact { e.entry.name == name } else { e.entry.name.eq_ignore_ascii_case(name) }
        });
        let entry = matches.next().ok_or(io::ErrorKind::NotFound)?;
        if matches.next().is_some() {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "more than one file matches this name in the ZIP"));
        }
        if entry.locked || ![0, 8].contains(&entry.method) {
            let why = if entry.locked { "it is locked with a password" } else { "it is packed in a way the app cannot read" };
            return Err(io::Error::new(io::ErrorKind::Unsupported, why));
        }
        if entry.entry.size > MOST_TRACK || entry.packed > MOST_TRACK {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "the file is larger than a disc"));
        }
        if entry.at > self.length.saturating_sub(30) || entry.method == 0 && entry.packed != entry.entry.size {
            return Err(damaged());
        }
        // The local header repeats the name and the extra field, whose lengths can differ from those in the table.
        let head = part(&self.file, entry.at, 30)?;
        if !head.starts_with(b"PK\x03\x04") || head[6] & 1 != 0 || number(&head, 8, 2) != Some(entry.method.into()) {
            return Err(damaged());
        }
        let start = entry.at + 30 + number(&head, 26, 2).unwrap_or(0) + number(&head, 28, 2).unwrap_or(0);
        if start + entry.packed > self.length {
            return Err(damaged());
        }
        let packed = Packed {
            file: self.file.clone(),
            start,
            length: entry.packed,
            size: entry.entry.size,
            stored: entry.method == 0,
            failed: AtomicBool::new(false),
            points: Mutex::default(),
        };
        Ok(Member::new(Arc::new(packed)))
    }
}

/// One packed file.
struct Packed {
    file: Arc<Mutex<File>>,
    start: u64,
    length: u64,
    size: u64,
    /// It is in the ZIP as it is.
    stored: bool,
    failed: AtomicBool,
    /// In order.
    points: Mutex<Vec<Arc<Point>>>,
}

/// The unpacker after so many bytes out, and in.
struct Point {
    out: u64,
    taken: u64,
    state: DecompressorOxide,
    window: Vec<u8>,
}

/// A file in the ZIP, read like any other.
pub struct Member {
    of: Arc<Packed>,
    at: u64,
    state: DecompressorOxide,
    window: Vec<u8>,
    /// Which bytes of the file the window holds, from its start on.
    from: u64,
    until: u64,
    /// Packed bytes that were read and not yet unpacked, and how many were read in all.
    waiting: Vec<u8>,
    used: usize,
    taken: u64,
}

impl Member {
    fn new(of: Arc<Packed>) -> Member {
        let state = DecompressorOxide::new();
        Member { of, at: 0, state, window: vec![0; WINDOW], from: 0, until: 0, waiting: Vec::new(), used: 0, taken: 0 }
    }

    /// Unpacks the rest once, from another thread, so that every place is near a point. Ends early when nobody else has
    /// the file any more.
    pub fn prepare(&self) -> impl FnOnce() + Send {
        let of = self.of.clone();
        move || {
            if of.stored || Arc::strong_count(&of) == 1 {
                return;
            }
            let mut other = Member::new(of);
            while other.until < other.of.size && Arc::strong_count(&other.of) > 1 && other.next().is_ok() {}
        }
    }

    /// Begins again at the last point ahead of `at`, or at the start.
    fn go_near(&mut self, at: u64) {
        let point = {
            let points = self.of.points.lock().unwrap_or_else(|e| e.into_inner());
            points[..points.partition_point(|p| p.out <= at)].last().cloned()
        };
        let ahead = point.as_ref().is_some_and(|p| p.out > self.until);
        if at >= self.from && !ahead {
            return;
        }
        match point {
            Some(point) => {
                self.state = point.state.clone();
                self.window.copy_from_slice(&point.window);
                (self.until, self.taken) = (point.out, point.taken);
            }
            None => {
                self.state = DecompressorOxide::new();
                (self.until, self.taken) = (0, 0);
            }
        }
        self.from = self.until;
        self.waiting.clear();
        self.used = 0;
    }

    /// Unpacks the next window.
    fn next(&mut self) -> io::Result<()> {
        if self.of.failed.load(Ordering::Relaxed) {
            return Err(damaged());
        }
        self.from = self.until;
        let mut full = 0;
        loop {
            if self.used == self.waiting.len() {
                let size = PIECE.min(self.of.length - self.taken);
                self.waiting = part(&self.of.file, self.of.start + self.taken, size).inspect_err(|_| {
                    // A storage fault can clear. Discard the partial window and force
                    // go_near to restore the nearest saved point on the next read.
                    (self.from, self.until) = (u64::MAX, 0);
                })?;
                (self.used, self.taken) = (0, self.taken + size);
            }
            let more = if self.taken < self.of.length { TINFL_FLAG_HAS_MORE_INPUT } else { 0 };
            let (status, used, wrote) = decompress(&mut self.state, &self.waiting[self.used..], &mut self.window, full, more);
            self.used += used;
            full += wrote;
            self.until += wrote as u64;
            match status {
                TINFLStatus::Done if self.until == self.of.size => break,
                TINFLStatus::HasMoreOutput | TINFLStatus::NeedsMoreInput if used + wrote > 0 && self.until <= self.of.size => {
                    if full == WINDOW && self.until < self.of.size {
                        break;
                    }
                }
                _ => {
                    // The stream itself is damaged. Neither reader can use this window.
                    self.of.failed.store(true, Ordering::Relaxed);
                    return Err(damaged());
                }
            }
        }
        if self.until.is_multiple_of(EVERY) && full == WINDOW {
            let mut points = self.of.points.lock().unwrap_or_else(|e| e.into_inner());
            if points.last().is_none_or(|p| p.out < self.until) {
                let taken = self.taken - (self.waiting.len() - self.used) as u64;
                points.push(Arc::new(Point { out: self.until, taken, state: self.state.clone(), window: self.window.clone() }));
            }
        }
        Ok(())
    }
}

impl Read for Member {
    fn read(&mut self, to: &mut [u8]) -> io::Result<usize> {
        let left = self.of.size.saturating_sub(self.at).min(to.len() as u64);
        if left == 0 {
            return Ok(0);
        }
        if self.of.stored {
            let left = left.min(PIECE);
            let bytes = part(&self.of.file, self.of.start + self.at, left)?;
            to[..bytes.len()].copy_from_slice(&bytes);
            self.at += left;
            return Ok(bytes.len());
        }
        if self.of.failed.load(Ordering::Relaxed) {
            return Err(damaged());
        }
        if !(self.from..self.until).contains(&self.at) {
            self.go_near(self.at);
            while self.at >= self.until {
                self.next()?;
            }
        }
        let count = left.min(self.until - self.at) as usize;
        let place = (self.at - self.from) as usize;
        to[..count].copy_from_slice(&self.window[place..place + count]);
        self.at += count as u64;
        Ok(count)
    }
}

impl Seek for Member {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        let at = match to {
            SeekFrom::Start(at) => Some(at),
            SeekFrom::End(by) => self.of.size.checked_add_signed(by),
            SeekFrom::Current(by) => self.at.checked_add_signed(by),
        };
        self.at = at.ok_or(io::ErrorKind::InvalidInput)?;
        Ok(self.at)
    }
}
