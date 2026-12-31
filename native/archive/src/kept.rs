// SPDX-License-Identifier: GPL-3.0-only
//! The files the app keeps, by their keys: `save/<game>/state3.bin`, `companion/<game>/...`,
//! `log/...`. The keys are the same in IndexedDB, in a saves folder and in a backup.

use crate::state::{self, State};
use crate::{damaged, Refusal, Result};

/// The player's own files. The store's other prefixes (`rom/`, `game/`, `meta/`) concern this device alone.
pub const PARTS: [&str; 3] = ["save/", "companion/", "log/"];

/// Far larger than any kept file.
pub const LARGEST: u64 = 64 << 20;

#[derive(Clone, Debug, PartialEq)]
pub struct Kept {
    pub key: String,
    /// When it was written, in milliseconds since 1970, where that is known.
    pub saved_at: Option<u64>,
    pub bytes: Vec<u8>,
}

/// Whether a key names a player's file and is safe as a path: under one of `PARTS`, with no path traversal.
pub fn is_players(key: &str) -> bool {
    PARTS.iter().any(|part| key.starts_with(part))
        && key.encode_utf16().count() <= 240
        && !key.contains(['\\', ':', '\0'])
        && !key.contains("..")
        // Names the store gives to its own files.
        && ![".kept1", ".kept2", ".before", ".damaged", ".tmp", ".partial"].iter().any(|end| key.ends_with(end))
        && key.split('/').all(|part| !part.is_empty() && part != ".")
}

/// The game a key belongs to; none for a log.
pub fn game(key: &str) -> Option<&str> {
    let mut parts = key.split('/');
    match parts.next() {
        Some("save" | "companion") => parts.next(),
        _ => None,
    }
}

/// Whether the key names a saved state: a slot, an autosave or the one made on leaving.
pub fn names_state(key: &str) -> bool {
    let Some(name) = key.strip_prefix("save/").and_then(|rest| rest.rsplit('/').next()?.strip_suffix(".bin")) else {
        return false;
    };
    let numbered = |start| name.strip_prefix(start).is_some_and(|n: &str| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()));
    name == "exit" || numbered("state") || numbered("auto")
}

/// Refuses a save that is certainly damaged. A battery save has no format of its own, so only an empty one is refused, and
/// one whose name (`battery-<size>.bin`) says another size.
/// A state of another version passes: a backup may hold one.
pub fn check(key: &str, bytes: &[u8]) -> Result<()> {
    if !key.starts_with("save/") || !key.ends_with(".bin") {
        return Ok(());
    }
    if bytes.is_empty() {
        return damaged(format!("{key} is empty"));
    }
    let size = key.rsplit('/').next().and_then(|name| name.strip_prefix("battery-")?.strip_suffix(".bin"));
    let is_number = |size: &str| !size.is_empty() && size.bytes().all(|b| b.is_ascii_digit());
    if size.is_some_and(|size| is_number(size) && size != bytes.len().to_string()) {
        return damaged(format!("{key} has {} bytes", bytes.len()));
    }
    if names_state(key) && state::is_state(bytes) {
        match State::read(bytes) {
            Ok(_) | Err(Refusal::OtherVersion(..)) => {}
            Err(why) => return damaged(format!("{key}: {why}")),
        }
    }
    Ok(())
}

/// A JavaScript time in milliseconds; `None` when it cannot be one.
pub(crate) fn time(number: Option<f64>) -> Option<u64> {
    number.filter(|at| (1.0..9e15).contains(at)).map(|at| at.round() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names() {
        for good in ["save/sonic/state0.bin", "companion/a/log/x/events/000001", "log/day"] {
            assert!(is_players(good), "{good}");
        }
        for bad in ["rom/a", "save/", "save//a", "save/../a", "save/a/.", "save/a\\b", "save/c:/a", "/save/a", "save/a\0"] {
            assert!(!is_players(bad), "{bad}");
        }
        assert!(!is_players(&format!("save/{}", "a".repeat(240))));
        assert_eq!(game("companion/dune/map"), Some("dune"));
        assert_eq!(game("log/day"), None);
        for state in ["save/a/state11.bin", "save/a/auto2.bin", "save/a/exit.bin"] {
            assert!(names_state(state), "{state}");
        }
        for other in ["save/a/battery.bin", "save/a/state1.png", "save/a/state.bin", "companion/a/state1.bin"] {
            assert!(!names_state(other), "{other}");
        }
    }

    #[test]
    fn checks_states_by_name() {
        use crate::state::tests::{made, BODY, HEADER};
        let state = made(2, HEADER, BODY);
        assert!(check("save/a/state1.bin", &state).is_ok());
        assert!(check("save/a/state1.bin", &state[..state.len() - 1]).is_err());
        assert!(check("save/a/state1.bin", &made(9, "", b"")).is_ok());
        assert!(check("save/a/battery.bin", &[]).is_err());
        assert!(check("save/a/battery.bin", b"SFRS").is_ok());
        assert!(check("save/a/battery-4.bin", b"SFRS").is_ok());
        for other in ["save/a/battery-8.bin", "save/a/battery-04.bin", "save/a/earlier/battery-8.bin"] {
            assert!(check(other, b"SFRS").is_err(), "{other}");
        }
    }
}
