// SPDX-License-Identifier: GPL-3.0-only
//! Writes the list of games from the dependencies in `Cargo.toml`: every one whose path is the folder of its name
//! beside this one, except `shared`. It writes a second list, of those whose folder has `src/added.rs`; the rest
//! stand in `not_reviewed.txt`, which can only get shorter. Optional games are listed only with the feature `mars`.

use std::{env, fs, path::Path};

fn main() {
    println!("cargo:rerun-if-changed=Cargo.toml");
    println!("cargo:rerun-if-changed=not_reviewed.txt");
    let text = fs::read_to_string("Cargo.toml").expect("this crate's Cargo.toml");
    let waiting = fs::read_to_string("not_reviewed.txt").expect("this crate's not_reviewed.txt");
    let mut waiting: Vec<&str> = waiting.lines().map(str::trim).filter(|line| !line.is_empty()).collect();
    let mars = env::var_os("CARGO_FEATURE_MARS").is_some();
    let (mut list, mut added) = (String::new(), String::new());
    for (name, from) in text.lines().filter_map(|line| line.split_once('=')) {
        let name = name.trim();
        if name != "shared" && from.contains(&format!("\"../{name}\"")) {
            let built = mars || !from.contains("optional = true");
            if built {
                list += &format!("&::{name}::MODULE,\n");
            }
            // The whole folder, so that a new `added.rs` is noticed too.
            println!("cargo:rerun-if-changed=../{name}/src");
            let says = Path::new(&format!("../{name}/src/added.rs")).exists();
            let waits = waiting.iter().position(|&other| other == name);
            match (says, waits) {
                (true, None) if built => added += &format!("(&::{name}::MODULE, &::{name}::added::ADDED),\n"),
                (true, None) => {}
                (false, Some(at)) => {
                    waiting.remove(at);
                }
                (true, Some(_)) => panic!("{name} has src/added.rs: take its line out of not_reviewed.txt"),
                (false, None) => panic!("{name} has no src/added.rs: a new game says what it adds"),
            }
        }
    }
    assert!(waiting.is_empty(), "not_reviewed.txt names what is no game: {waiting:?}");
    let out = env::var("OUT_DIR").expect("Cargo names it");
    for (file, list) in [("games.rs", list), ("added.rs", added)] {
        fs::write(Path::new(&out).join(file), format!("&[\n{list}]\n")).expect("the list of games");
    }
}
