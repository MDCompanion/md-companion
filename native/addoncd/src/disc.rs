// SPDX-License-Identifier: GPL-3.0-only
//! Disc images, read one sector at a time: a CUE sheet with its BIN, ISO or WAV files, or a BIN or ISO by itself.

use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::{Arc, Mutex};

/// A sector as it is on the disc: 12 bytes to find its start, 4 of header, the data, and its check codes.
pub const SECTOR: usize = 2352;
pub const MOST_SHEET: u64 = 1 << 20;
/// Sectors in a second and in a minute, and those before the first: the disc's own times begin two seconds earlier.
pub const SECOND: i32 = 75;
pub const MINUTE: i32 = 60 * SECOND;
pub const LEAD: i32 = 2 * SECOND;
/// More tracks than this no disc has; and no image is longer than its times can say, 99 minutes.
const MOST_TRACKS: usize = 99;
const MOST_SECTORS: i32 = 100 * MINUTE;
const SYNC: [u8; 12] = [0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0];

pub trait Source: Read + Seek + Send {}
impl<T: Read + Seek + Send> Source for T {}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Audio,
    /// The number is the mode in the header of its sectors, 1 or 2.
    Data(u8),
}

#[derive(Clone, Copy, Debug)]
pub struct Track {
    pub number: u8,
    pub kind: Kind,
    /// Its first sector, and the first of the gap that leads to it.
    pub start: i32,
    pub gap: i32,
    /// The sectors that the file holds, gap included: from which on, how many, where, and the size of each.
    stored: i32,
    count: i32,
    file: usize,
    at: u64,
    size: usize,
}

/// A clone reads the same files.
#[derive(Clone)]
pub struct Disc {
    files: Vec<Arc<Mutex<Box<dyn Source>>>>,
    tracks: Vec<Track>,
    /// The first sector after the last track.
    pub end: i32,
}

/// A track as the CUE sheet has it: the kind and size of its sectors, its gap that is in no file, and where in the file
/// its gap and its start are.
struct Entry {
    number: u8,
    kind: Kind,
    size: usize,
    pregap: Option<i32>,
    postgap: Option<i32>,
    index0: Option<i32>,
    index1: Option<i32>,
}

struct Part {
    source: Box<dyn Source>,
    at: u64,
    length: u64,
    entries: Vec<Entry>,
}

fn wrong(what: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, what.into())
}

/// "mm:ss:ff" in sectors.
fn time(text: &str) -> io::Result<i32> {
    let mut parts = text.split(':');
    let mut field = |limit| {
        let value = parts.next()?;
        if value.len() > 2 || !value.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        value.parse::<i32>().ok().filter(|&n| n < limit)
    };
    match (field(100), field(60), field(SECOND), parts.next()) {
        (Some(m), Some(s), Some(f), None) => Ok(m * MINUTE + s * SECOND + f),
        _ => Err(wrong("not a time in minutes, seconds and frames")),
    }
}

fn track_name(text: &str) -> io::Result<String> {
    let name = text.strip_prefix('"').and_then(|s| s.strip_suffix('"')).unwrap_or(text);
    let name = name.replace('\\', "/");
    // Some sheets kept the full path from the computer that made them. Only use the
    // file name beside this sheet, after checking every component for traversal.
    let absolute = match name.as_bytes() {
        [drive, b':', b'/', ..] if drive.is_ascii_alphabetic() => Some(&name[3..]),
        _ => name.strip_prefix('/'),
    };
    let path = absolute.unwrap_or_else(|| name.trim_start_matches("./"));
    if name.len() > 600 || path.contains(['"', ':']) || path.chars().any(char::is_control)
        || path.split('/').any(|part| part.is_empty() || part.ends_with(['.', ' ']))
    {
        return Err(wrong("invalid track name in the CUE sheet"));
    }
    let file = absolute.and_then(|p| p.rsplit('/').next()).unwrap_or(path);
    Ok(file.to_owned())
}

/// Where the samples of a WAV file are, and how many bytes. Only sound as it is on a disc is accepted.
fn wave(source: &mut dyn Source, end: u64) -> io::Result<(u64, u64)> {
    let mut head = [0; 12];
    source.seek(SeekFrom::Start(0))?;
    source.read_exact(&mut head)?;
    if !head.starts_with(b"RIFF") || !head.ends_with(b"WAVE") {
        return Err(wrong("not a WAV file"));
    }
    let (mut at, mut right) = (12, false);
    for _ in 0..1024 {
        if at >= 1 << 20 {
            break;
        }
        let mut chunk = [0; 8];
        source.seek(SeekFrom::Start(at))?;
        source.read_exact(&mut chunk)?;
        let length = u32::from_le_bytes([chunk[4], chunk[5], chunk[6], chunk[7]]) as u64;
        at += 8;
        if at + length > end && &chunk[..4] != b"data" {
            return Err(wrong("the WAV file is cut short"));
        }
        match &chunk[..4] {
            b"fmt " if length < 16 => return Err(wrong("the WAV format is cut short")),
            b"fmt " => {
                let mut form = [0; 16];
                source.read_exact(&mut form)?;
                // Plain samples (or the longer form of the same), two channels, 44,100 a second, 16 bits.
                right = matches!(form[..2], [1, 0] | [0xfe, 0xff])
                    && form[2..8] == [2, 0, 0x44, 0xac, 0, 0]
                    && form[14..] == [16, 0];
            }
            // Streamed WAVs often leave the sample length at 0xffffffff.
            b"data" if right => return Ok((at, length.min(end.saturating_sub(at)))),
            b"data" => return Err(wrong("a WAV file must have 16 bits, two channels and 44100 Hz")),
            _ => {}
        }
        at += length + (length & 1);
    }
    Err(wrong("the WAV header is too long"))
}

/// The track that the sheet is describing.
fn current(parts: &mut [Part]) -> Option<&mut Entry> {
    parts.last_mut()?.entries.last_mut()
}

impl Disc {
    /// Opens a .cue, .bin or .iso file.
    pub fn open(path: &Path) -> io::Result<Disc> {
        if path.extension().is_some_and(|ending| ending.eq_ignore_ascii_case("cue")) {
            let mut sheet = Vec::new();
            File::open(path)?.take(MOST_SHEET + 1).read_to_end(&mut sheet)?;
            let folder = path.parent().unwrap_or(Path::new("")).join(".").canonicalize()?;
            return Disc::from_cue(&String::from_utf8_lossy(&sheet), |name| {
                let track = folder.join(name).canonicalize()?;
                if !track.starts_with(&folder) || !track.is_file() {
                    return Err(wrong("expected a track file in the CUE folder"));
                }
                Ok(Box::new(File::open(track)?))
            });
        }
        Disc::from_image(Box::new(File::open(path)?))
    }

    /// One data track: sectors of 2,352 bytes when the file begins like one, otherwise of 2,048.
    pub fn from_image(mut source: Box<dyn Source>) -> io::Result<Disc> {
        let mut head = [0; 16];
        source.seek(SeekFrom::Start(0))?;
        source.read_exact(&mut head)?;
        let whole = head.starts_with(&SYNC);
        let (size, mode) = if whole { (SECTOR, head[15]) } else { (2048, 1) };
        let kind = Kind::Data(mode);
        let entry = Entry { number: 1, kind, size, pregap: None, postgap: None, index0: None, index1: Some(0) };
        let length = source.seek(SeekFrom::End(0))?;
        Disc::lay_out(vec![Part { source, at: 0, length, entries: vec![entry] }])
    }

    /// `open` gives the file that the sheet names.
    pub fn from_cue(sheet: &str, mut open: impl FnMut(&str) -> io::Result<Box<dyn Source>>) -> io::Result<Disc> {
        if sheet.len() as u64 > MOST_SHEET {
            return Err(wrong("the CUE sheet is too large"));
        }
        let mut parts: Vec<Part> = Vec::new();
        let mut tracks = 0;
        let mut remaining = MOST_SECTORS as u64 * SECTOR as u64;
        for line in sheet.trim_start_matches('\u{feff}').lines().map(str::trim) {
            let (word, rest) = line.split_once(char::is_whitespace).unwrap_or((line, ""));
            let rest = rest.trim();
            let lost = || wrong(format!("out of place in the CUE sheet: {word}"));
            match word.to_ascii_uppercase().as_str() {
                "FILE" => {
                    if parts.last().is_some_and(|p| p.entries.is_empty()) {
                        return Err(wrong("a file has no tracks"));
                    }
                    if tracks == MOST_TRACKS {
                        return Err(wrong("more than 99 tracks"));
                    }
                    let (name, form) = rest.rsplit_once(char::is_whitespace).ok_or_else(lost)?;
                    let name = track_name(name.trim())?;
                    let form = form.to_ascii_uppercase();
                    if !matches!(form.as_str(), "BINARY" | "WAVE") {
                        return Err(wrong(format!("{form} files are not supported: {name}")));
                    }
                    let mut source = open(&name)?;
                    // A packed WAV is unpacked to its end, including any tags after the samples.
                    let bytes = source.seek(SeekFrom::End(0))?;
                    remaining = remaining.checked_sub(bytes).ok_or_else(|| wrong("longer than a disc can be"))?;
                    let (at, length) = if form == "WAVE" { wave(&mut *source, bytes)? } else { (0, bytes) };
                    parts.push(Part { source, at, length, entries: Vec::new() });
                }
                "TRACK" => {
                    let (number, form) = rest.split_once(char::is_whitespace).ok_or_else(lost)?;
                    let (kind, size) = match form.trim().to_ascii_uppercase().as_str() {
                        "AUDIO" => (Kind::Audio, SECTOR),
                        "MODE1/2048" => (Kind::Data(1), 2048),
                        "MODE1/2352" => (Kind::Data(1), SECTOR),
                        "MODE2/2336" => (Kind::Data(2), 2336),
                        "MODE2/2352" => (Kind::Data(2), SECTOR),
                        form => return Err(wrong(format!("{form} tracks are not supported"))),
                    };
                    let number = number.parse::<u8>().map_err(|_| lost())?;
                    tracks += 1;
                    if tracks > MOST_TRACKS || number as usize != tracks {
                        return Err(wrong(format!("track {number} is out of order")));
                    }
                    let entry = Entry { number, kind, size, pregap: None, postgap: None, index0: None, index1: None };
                    parts.last_mut().ok_or_else(lost)?.entries.push(entry);
                }
                "INDEX" => {
                    let (number, at) = rest.split_once(char::is_whitespace).ok_or_else(lost)?;
                    let entry = current(&mut parts).ok_or_else(lost)?;
                    if entry.postgap.is_some() {
                        return Err(lost());
                    }
                    let at = time(at.trim())?;
                    match number.parse::<u8>() {
                        Ok(0) if entry.index0.is_none() && entry.index1.is_none() => entry.index0 = Some(at),
                        Ok(1) if entry.index1.is_none() => entry.index1 = Some(at),
                        Ok(2..=99) if entry.index1.is_some_and(|start| at >= start) => {}
                        _ => return Err(lost()),
                    }
                }
                "PREGAP" | "POSTGAP" => {
                    let entry = current(&mut parts).ok_or_else(lost)?;
                    if word.eq_ignore_ascii_case("PREGAP") && entry.pregap.is_none() && entry.index0.is_none() && entry.index1.is_none() {
                        entry.pregap = Some(time(rest)?);
                    } else if word.eq_ignore_ascii_case("POSTGAP") && entry.postgap.is_none() && entry.index1.is_some() {
                        entry.postgap = Some(time(rest)?);
                    } else {
                        return Err(lost());
                    }
                }
                _ => {}
            }
        }
        Disc::lay_out(parts)
    }

    /// Puts the tracks one after another on the disc.
    fn lay_out(parts: Vec<Part>) -> io::Result<Disc> {
        let mut disc = Disc { files: Vec::new(), tracks: Vec::new(), end: 0 };
        for (file, part) in parts.into_iter().enumerate() {
            if part.entries.is_empty() {
                return Err(wrong("a file has no tracks"));
            }
            let (mut at, mut passed, mut size) = (part.at, 0, 0);
            let limit = part.at.saturating_add(part.length);
            for (n, entry) in part.entries.iter().enumerate() {
                let index1 = entry.index1.ok_or_else(|| wrong(format!("track {} has no INDEX 01", entry.number)))?;
                let first = entry.index0.unwrap_or(index1);
                if first < passed || index1 < first {
                    return Err(wrong(format!("track {} is out of order", entry.number)));
                }
                // What lies ahead of the first track of a file belongs to none.
                size = if n == 0 { entry.size } else { size };
                at += (first - passed) as u64 * size as u64;
                (passed, size) = (first, entry.size);
                let next = part.entries.get(n + 1).and_then(|next| next.index0.or(next.index1));
                let count = match next {
                    Some(next) => next - first,
                    None => {
                        let bytes = limit.saturating_sub(at);
                        // Ignore a partial sector at the end of the file.
                        i32::try_from(bytes / size as u64).map_err(|_| wrong("longer than a disc can be"))?
                    }
                };
                // Every disc has two seconds ahead of its first track, which are not counted.
                let gap = disc.end;
                let stored = gap + if disc.tracks.is_empty() { 0 } else { entry.pregap.unwrap_or(0) };
                let start = stored + index1 - first;
                if count > MOST_SECTORS {
                    return Err(wrong("longer than a disc can be"));
                }
                if count <= index1 - first || at + count as u64 * size as u64 > limit {
                    return Err(wrong(format!("the file of track {} is too short", entry.number)));
                }
                let Entry { number, kind, .. } = *entry;
                disc.tracks.push(Track { number, kind, start, gap, stored, count, file, at, size });
                disc.end = stored + count + entry.postgap.unwrap_or(0);
                if disc.end > MOST_SECTORS {
                    return Err(wrong("longer than a disc can be"));
                }
            }
            disc.files.push(Arc::new(Mutex::new(part.source)));
        }
        if disc.tracks.is_empty() {
            return Err(wrong("no tracks"));
        }
        Ok(disc)
    }

    pub fn tracks(&self) -> &[Track] {
        &self.tracks
    }

    /// The track at a sector, its gap included. The first one also has what is ahead of it.
    pub fn track_at(&self, sector: i32) -> &Track {
        self.tracks.iter().rev().find(|track| track.gap <= sector).unwrap_or(&self.tracks[0])
    }

    /// Reads a sector whole. Gaps that are in no file are silent, or empty.
    pub fn read(&mut self, sector: i32, to: &mut [u8; SECTOR]) -> io::Result<Kind> {
        let Track { kind, stored, count, file, at, size, .. } = *self.track_at(sector);
        to.fill(0);
        if let Kind::Data(mode) = kind {
            // The check codes stay empty: nothing here reads them.
            to[..12].copy_from_slice(&SYNC);
            to[12..15].copy_from_slice(&msf(sector.saturating_add(LEAD)));
            to[15] = mode;
        }
        if (stored..stored + count).contains(&sector) {
            let from = match size {
                SECTOR => 0,
                _ => 16,
            };
            let mut source = self.files[file].lock().unwrap_or_else(|e| e.into_inner());
            source.seek(SeekFrom::Start(at + (sector - stored) as u64 * size as u64))?;
            source.read_exact(&mut to[from..from + size])?;
        }
        Ok(kind)
    }
}

/// Two decimal digits in a byte.
pub fn bcd(n: u8) -> u8 {
    n / 10 % 10 << 4 | n % 10
}

/// Minutes, seconds and sectors of a time.
pub fn msf(sectors: i32) -> [u8; 3] {
    let sectors = sectors.max(0);
    [sectors / MINUTE, sectors / SECOND % 60, sectors % SECOND].map(|n| bcd(n as u8))
}
