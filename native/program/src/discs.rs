// SPDX-License-Identifier: GPL-3.0-only
//! What the program knows of Sega CD discs and of the start-up program (BIOS) of that console, which the player supplies.

use crate::library::{title_of, Held};
use crate::rom::{self, checksum_valid, header_title, serial, sha1, Console, Copy};

/// The size of every BIOS.
pub const BIOS_SIZE: usize = 0x2_0000;
/// The part ahead of a disc's files, which says what it is and starts the game.
pub const HEAD: usize = 0x8000;

/// These run the games tried here, so they come first: Europe 1.00, US 1.10 and Japan 1.00.
const TRIED: [&str; 3] = [EUROPE, US, JAPAN];
const EUROPE: &str = "F891E0EA651E2232AF0C5C4CB46A0CAE2EE8F356";
const US: &str = "F4F315ADCEF9B8FEB0364C21AB7F0EAF5457F3ED";
const JAPAN: &str = "E4193C6AE44C3CEA002707D2A88F1FBCCED664DE";

/// Any BIOS, also one that does not work.
pub fn is_bios(rom: &[u8]) -> bool {
    rom.len() == BIOS_SIZE && serial(rom).starts_with("BR 0")
}

/// The console that a BIOS names, also one that does not work.
pub fn region(rom: &[u8]) -> Option<Console> {
    match rom.get(0x1f0)? {
        b'J' => Some(Console::Japan),
        b'U' => Some(Console::Overseas),
        b'E' => Some(Console::Europe),
        _ => None,
    }
}

/// The console that a whole BIOS belongs to, and whether it is one of those tried.
pub fn bios(rom: &[u8]) -> Option<(Console, bool)> {
    if !is_bios(rom) || !checksum_valid(rom) {
        return None;
    }
    Some((region(rom)?, TRIED.contains(&sha1(rom).as_str())))
}

/// The console a disc was made for. A BIOS refuses every disc whose first program is not the one of its own region.
fn console(head: &[u8]) -> Console {
    match crc32fast::hash(&head[0x200..0x300]) {
        0xf224_fdf9 => Console::Europe,
        0x29ba_b1d9 => Console::Overseas,
        0x72ee_aa59 => Console::Japan,
        _ => Console::choose(None, head, "auto"),
    }
}

/// Identifies a disc by its first `HEAD` bytes, or says why it cannot be played. `file` is the name of its CUE sheet or its
/// archive.
pub fn classify(head: &[u8], file: &str) -> Result<Copy, String> {
    if head.len() < HEAD || !head.starts_with(b"SEGADISCSYSTEM") {
        return Err("not a Sega CD game".into());
    }
    if head[0x100..].starts_with(b"SEGA 32X") {
        return Err("it needs a Sega CD and a 32X together, which the app does not have yet".into());
    }
    let console = console(head);
    // The discs of one game share its saves, and some different games have the same number.
    let named = [&head[0x150..0x180], &head[0x180..0x18e]].concat();
    let (named_so, said) = (title_of(file), header_title(head));
    Ok(Copy {
        id: format!("cd-{:08x}", crc32fast::hash(&named)),
        game: None,
        known: None,
        // The names in the headers are often cut short or only for the maker.
        title: if named_so.is_empty() { said } else { named_so },
        version: match console {
            Console::Overseas => "US",
            Console::Japan => "Japan",
            Console::Europe => "Europe",
        }
        .into(),
        note: "Sega CD".into(),
        extras: false,
        // The European ones run at 50 Hz.
        rank: if console == Console::Europe { 0.4 } else { 0.5 },
        console: Some(console),
    })
}

/// The disc as the library keeps it. `mark` tells it from every other one.
pub fn held(copy: Copy, mark: String) -> Held {
    Held { disc: true, ..Held::of(copy, mark, None) }
}

/// Tells a disc from every other: its first bytes, and where its tracks begin.
pub fn mark(head: &[u8], tracks: impl Iterator<Item = i32>) -> String {
    let mut all = head.to_vec();
    all.extend(tracks.flat_map(i32::to_le_bytes));
    rom::sha1(&all)
}
