// SPDX-License-Identifier: GPL-3.0-only
//! Reads ZIP and 7z archives from memory: lists their files and extracts single ones, completely or not at all.
//! Nothing is unpacked to disk.

use sevenz_rust2::EntryDecision;
use std::borrow::Cow;
use std::collections::HashSet;
use std::io::{Cursor, Read};

/// The largest file extracted from an archive.
const MOST_FILE: u64 = 64 << 20;
/// The most data unpacked to reach one file: in a solid 7z the files before it in its block are unpacked too.
const MOST_WORK: u64 = 256 << 20;

#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
    pub name: String,
    pub size: u64,
    pub crc: u32,
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Zip,
    SevenZip,
}

fn kind(bytes: &[u8]) -> Option<Kind> {
    match bytes {
        [b'P', b'K', 3, 4, ..] | [b'P', b'K', 5, 6, ..] => Some(Kind::Zip),
        [b'7', b'z', 0xbc, 0xaf, 0x27, 0x1c, ..] => Some(Kind::SevenZip),
        _ => None,
    }
}

pub fn is_archive(bytes: &[u8]) -> bool {
    kind(bytes).is_some()
}

/// The files in an archive, without its folders; of several with one name only the first, which is the one `read_each`
/// reads. An error is a message for the player.
pub fn list(bytes: &[u8]) -> Result<Vec<Entry>, String> {
    let mut files: Vec<Entry> = match kind(bytes) {
        Some(Kind::Zip) => Ok(zip_entries(bytes)?.into_iter().map(|e| e.entry).collect()),
        Some(Kind::SevenZip) => {
            let archive = sevenz_rust2::Archive::read_with_memory_limit(&mut Cursor::new(bytes), &no_password(), limit_kib()).map_err(seven_error)?;
            let files = archive.files.iter().filter(|f| !f.is_directory() && f.has_stream());
            Ok(files.map(|f| Entry { name: f.name().replace('\\', "/"), size: f.size(), crc: f.crc as u32 }).collect())
        }
        None => Err(String::from("This is not a ZIP or 7z file.")),
    }?;
    let mut names = HashSet::new();
    files.retain(|file| names.insert(file.name.clone()));
    Ok(files)
}

/// Extracts one file and verifies its checksum.
pub fn read(bytes: &[u8], name: &str) -> Result<Vec<u8>, String> {
    let mut out = Err(format!("{name} is not in the archive."));
    if let Some(entry) = list(bytes)?.into_iter().find(|e| e.name == name) {
        read_each(bytes, &[entry], &mut |_, data| out = data);
    }
    out
}

/// Hands the contents of each of these files to `found`, in any order. Reads the archive only once, because in a 7z
/// every file before the last of them has to be unpacked. Of several files with one name only the first is read.
pub fn read_each(bytes: &[u8], wanted: &[Entry], found: &mut dyn FnMut(&Entry, Result<Vec<u8>, String>)) {
    let mut found = |entry: &Entry, data: Result<Vec<u8>, String>| {
        let whole = data.as_ref().is_ok_and(|data| data.len() as u64 == entry.size && crc32fast::hash(data) == entry.crc);
        found(entry, if whole || data.is_err() { data } else { Err(format!("{} is damaged in the archive.", entry.name)) });
    };
    if kind(bytes) == Some(Kind::SevenZip) {
        return seven_read(bytes, wanted, &mut found);
    }
    let files = zip_entries(bytes);
    for entry in wanted {
        let file = files.as_ref().map_err(String::clone).and_then(|files| files.iter().find(|f| f.entry.name == entry.name).ok_or(DAMAGED.into()));
        found(entry, file.and_then(|file| zip_read(bytes, file)));
    }
}

fn too_large(name: &str) -> String {
    format!("{name} is too large to be a Mega Drive game.")
}

fn no_password() -> sevenz_rust2::Password {
    sevenz_rust2::Password::empty()
}

fn limit_kib() -> usize {
    (MOST_WORK >> 10) as usize
}

fn seven_error(error: sevenz_rust2::Error) -> String {
    use sevenz_rust2::Error::*;
    match error {
        PasswordRequired | MaybeBadPassword(_) => "This 7z file is locked with a password.".into(),
        UnsupportedCompressionMethod(_) | Unsupported(_) | ExternalUnsupported => "Unsupported 7z format. Repack as LZMA or ZIP.".into(),
        MaxMemLimited { .. } => "This 7z file is too large to unpack.".into(),
        _ => "This 7z file is damaged.".into(),
    }
}

fn seven_read(bytes: &[u8], wanted: &[Entry], found: &mut dyn FnMut(&Entry, Result<Vec<u8>, String>)) {
    let (mut left, large): (Vec<&Entry>, Vec<&Entry>) = wanted.iter().partition(|entry| entry.size <= MOST_FILE);
    large.into_iter().for_each(|entry| found(entry, Err(too_large(&entry.name))));
    let mut archive = Cursor::new(bytes);
    let mut work = 0_u64;
    let done = sevenz_rust2::ArchiveReader::new_with_memory_limit(&mut archive, no_password(), limit_kib()).and_then(|mut reader| {
        reader.for_each_entries_with_decision(|file, data| {
            work = work.saturating_add(file.size());
            if left.is_empty() || work > MOST_WORK {
                return Ok(EntryDecision::Stop);
            }
            let name = file.name().replace('\\', "/");
            if let Some(entry) = left.iter().copied().find(|entry| entry.name == name && file.has_stream()) {
                let mut bytes = Vec::with_capacity(entry.size as usize);
                data.take(entry.size + 1).read_to_end(&mut bytes)?;
                found(entry, Ok(bytes));
                left.retain(|entry| entry.name != name);
                if left.is_empty() {
                    return Ok(EntryDecision::Stop);
                }
            }
            std::io::copy(&mut data.take(file.size().saturating_add(1)), &mut std::io::sink())?;
            Ok(EntryDecision::Continue)
        })
    });
    let why = match done {
        _ if work > MOST_WORK => "This 7z file is too large to unpack.".into(),
        Err(error) => seven_error(error),
        Ok(()) => "This 7z file is damaged.".into(),
    };
    left.into_iter().for_each(|entry| found(entry, Err(why.clone())));
}

pub(crate) struct ZipEntry {
    pub entry: Entry,
    pub method: u16,
    pub locked: bool,
    pub packed: u64,
    pub at: u64,
}

pub(crate) fn number(bytes: &[u8], at: usize, size: usize) -> Option<u64> {
    let bytes = bytes.get(at..at.checked_add(size)?)?;
    Some(bytes.iter().rev().fold(0, |n, &b| n << 8 | b as u64))
}

/// Files in the ZIP of a disc.
const MOST_IN_DISC: u64 = 50_000;

pub(crate) const DAMAGED: &str = "This ZIP file is damaged or was not copied completely.";

fn zip_entries(bytes: &[u8]) -> Result<Vec<ZipEntry>, String> {
    let part = |at: u64, size: u64| bytes.get(at as usize..at.checked_add(size)? as usize).map(Cow::Borrowed);
    directory(bytes.len() as u64, part, u64::MAX).ok_or_else(|| DAMAGED.to_string())
}

/// The files of a disc's ZIP, which may be larger than what is read whole.
pub(crate) fn central_directory<'a>(length: u64, part: impl Fn(u64, u64) -> Option<Cow<'a, [u8]>>) -> Option<Vec<ZipEntry>> {
    directory(length, part, MOST_IN_DISC)
}

/// The files of a ZIP of this length, `most` at most. `part` gives so many of its bytes from a place on.
fn directory<'a>(length: u64, part: impl Fn(u64, u64) -> Option<Cow<'a, [u8]>>, most: u64) -> Option<Vec<ZipEntry>> {
    // The end of central directory record. A comment of at most 65,535 bytes can follow it, and 20 bytes for ZIP64 can be
    // ahead of it.
    let from = length.saturating_sub(20 + 22 + 0xffff);
    let tail = part(from, length - from)?;
    let end = (0..=tail.len().checked_sub(22)?).rev().find(|&at| tail[at..].starts_with(b"PK\x05\x06"))?;
    let (mut count, mut size, mut at) = (number(&tail, end + 10, 2)?, number(&tail, end + 12, 4)?, number(&tail, end + 16, 4)?);
    if count == 0xffff || size == 0xffff_ffff || at == 0xffff_ffff {
        // ZIP64 has its own end record. The 20-byte locator before this one points to it.
        let locator = end.checked_sub(20)?;
        if tail[locator..].starts_with(b"PK\x06\x07") {
            let record = part(number(&tail, locator + 8, 8)?, 56)?;
            if !record.starts_with(b"PK\x06\x06") {
                return None;
            }
            (count, size, at) = (number(&record, 32, 8)?, number(&record, 40, 8)?, number(&record, 48, 8)?);
        }
    }
    if count > most {
        return None;
    }
    let table = part(at, size)?;
    let mut out = Vec::new();
    let mut at = 0;
    for _ in 0..count {
        if !table.get(at..)?.starts_with(b"PK\x01\x02") {
            return None;
        }
        let field = |offset: usize, size: usize| number(&table, at + offset, size);
        let (flags, method, crc) = (field(8, 2)?, field(10, 2)?, field(16, 4)?);
        let (mut packed, mut size, mut place) = (field(20, 4)?, field(24, 4)?, field(42, 4)?);
        let (name, extra, comment) = (field(28, 2)? as usize, field(30, 2)? as usize, field(32, 2)? as usize);
        let name_bytes = table.get(at + 46..at + 46 + name)?;
        let mut more = table.get(at + 46 + name..at + 46 + name + extra)?;
        while more.len() >= 4 {
            let (id, length) = (number(more, 0, 2)?, number(more, 2, 2)? as usize);
            let body = more.get(4..4 + length)?;
            if id == 1 {
                // ZIP64: only the values that did not fit are stored here, in this order.
                let mut next = 0;
                for value in [&mut size, &mut packed, &mut place] {
                    if *value == 0xffff_ffff {
                        *value = number(body, next, 8)?;
                        next += 8;
                    }
                }
            }
            more = &more[4 + length..];
        }
        at += 46 + name + extra + comment;
        let name = if flags & 0x800 != 0 { String::from_utf8_lossy(name_bytes).into_owned() } else { old_name(name_bytes) };
        let name = name.replace('\\', "/");
        if !name.ends_with('/') {
            let entry = Entry { name, size, crc: crc as u32 };
            out.push(ZipEntry { entry, method: method as u16, locked: flags & 1 != 0, packed, at: place });
        }
    }
    Some(out)
}

/// Decodes a file name that is not marked as UTF-8; the old encoding is code page 437.
fn old_name(bytes: &[u8]) -> String {
    if let Ok(text) = std::str::from_utf8(bytes) {
        return text.into();
    }
    const HIGH: &str = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u{a0}";
    let high: Vec<char> = HIGH.chars().collect();
    bytes.iter().map(|&b| if b < 128 { b as char } else { high[b as usize - 128] }).collect()
}

fn zip_read(bytes: &[u8], file: &ZipEntry) -> Result<Vec<u8>, String> {
    let name = &file.entry.name;
    if file.locked {
        return Err("This ZIP file is locked with a password.".into());
    }
    if file.entry.size > MOST_FILE {
        return Err(too_large(name));
    }
    let data = || {
        let head = bytes.get(file.at as usize..)?;
        if !head.starts_with(b"PK\x03\x04") {
            return None;
        }
        // The local header repeats the name and the extra field, whose lengths can differ from the central directory's.
        let from = 30 + number(head, 26, 2)? as usize + number(head, 28, 2)? as usize;
        head.get(from..from.checked_add(file.packed as usize)?)
    };
    let data = data().ok_or(DAMAGED)?;
    match file.method {
        0 => Ok(data.to_vec()),
        8 => miniz_oxide::inflate::decompress_to_vec_with_limit(data, file.entry.size as usize).map_err(|_| format!("{name} is damaged in the archive.")),
        _ => Err("Unsupported compression. Repack as a standard ZIP.".into()),
    }
}
