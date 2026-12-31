// SPDX-License-Identifier: GPL-3.0-only
//! What can be told of a cartridge's save without the game: from its name, its size and, for single games, its contents. A
//! game clears a save that fails its check, so memory copied in the middle of a write must not count as the best save.
//!
//! Editions of a game share a folder and, where their memory has the same size, the save in it (`SHARED`). An edition whose
//! memory has another size than that save keeps its own beside it (`sized`).

use crate::store::Proof;

/// The cartridge's save as every version of the app names it.
pub const SHARED: &str = "battery.bin";
/// The smallest memory of a cartridge is a serial EEPROM, and a header can declare 64 KB at most.
const SIZES: std::ops::RangeInclusive<usize> = 128..=65536;

/// The name of the save of an edition with memory of another size than the save under `SHARED` has.
pub fn sized(size: usize) -> String {
    format!("battery-{size}.bin")
}

/// The size in a name that `sized` made, also at the end of a key.
pub fn size_in(key: &str) -> Option<usize> {
    let name = key.rsplit('/').next()?;
    let size = name.strip_prefix("battery-")?.strip_suffix(".bin")?.parse().ok()?;
    (sized(size) == name).then_some(size)
}

/// True for a cartridge's save under either name, also for one that waits (`store::beside`).
pub fn is_cartridge(key: &str) -> bool {
    key.starts_with("save/") && (key.rsplit('/').next() == Some(SHARED) || size_in(key).is_some())
}

/// Whether a save of this length can be a whole one. Memory chips hold a power of two, so any other length under the shared
/// name was most likely cut short.
pub fn can_be_whole(key: &str, length: usize) -> bool {
    size_in(key).map_or(SIZES.contains(&length) && length.is_power_of_two(), |size| size == length)
}

pub fn of(game: &str) -> Option<Proof> {
    match game {
        "phantasy-star-4" => Some(phantasy_star_4),
        _ => None,
    }
}

/// The same, by the key of the cartridge's save.
pub fn of_key(key: &str) -> Option<Proof> {
    of(key.strip_prefix("save/")?.rsplit_once('/').filter(|_| is_cartridge(key))?.0)
}

/// A header text, and a sum of the bytes for each of the three slots. A slot of zeros is empty.
fn phantasy_star_4(save: &[u8]) -> bool {
    const SLOT: usize = 0xa00;
    save.len() == 0x2000
        && save[2..].starts_with(b"PHANTASY STAR 4")
        && (0..3).all(|slot| {
            let bytes = &save[0x100 + slot * SLOT..][..SLOT];
            let sum = bytes.iter().fold(0u16, |sum, &b| sum.wrapping_add(b as u16));
            let kept = u16::from_be_bytes([save[0x14 + slot * 2], save[0x15 + slot * 2]]);
            sum == 0 || sum == kept
        })
}
