// SPDX-License-Identifier: GPL-3.0-only
//! Writes the default controls of every game as JSON, from the same tables and functions as the program, then names
//! each game and Tweak that breaks the rules of the shoulders and R3, and ends with code 1 if one does.
//!
//! `cargo run --locked -p mdcompanion --example controls`
//!
//! The buttons are those of a Retroid Pocket Duo. The program numbers buttons by position, as an Xbox pad names them
//! (`host/src/pad.rs`), so the Duo is taken to report as one. Its other setting swaps A with B and X with Y.

use mdprogram::keys::{Keymap, Places, ACTIONS};
use mdprogram::settings::Device;
use serde_json::{json, Map, Value};
use shared::facts::{Game, Table};
use shared::Module;

/// What is printed on the Duo (Y left, X top, A right, B below), and the program's number for that place.
const DUO: [(&str, &str); 12] = [
    ("A", "1"), ("B", "0"), ("X", "3"), ("Y", "2"), ("L1", "4"), ("R1", "5"), ("L2", "6"), ("R2", "7"),
    ("L3", "10"), ("R3", "11"), ("Select", "8"), ("Start", "9"),
];

type Own = Table<&'static str, &'static [&'static str]>;

/// The default layout, with the game's places and then a Tweak's, as `Play::own_places` and `Desk::read_buttons` do.
fn layout(tables: &[Own], one_screen: bool) -> Keymap {
    let rows = tables.iter().flat_map(|table| table.0);
    let own: Places = rows.map(|(action, codes)| (action.to_string(), codes.iter().map(|code| code.to_string()).collect())).collect();
    Keymap::pad_on(Device { handheld: true, touch_first: true, a_right: false, second_display: !one_screen }, &own)
}

/// All that a button does.
fn on<'a>(map: &'a Keymap, code: &'a str) -> impl Iterator<Item = &'static str> + 'a {
    ACTIONS.into_iter().map(|(action, _)| action).filter(move |action| map.codes(action).any(|c| c == code))
}

fn named(game: &Game, action: &'static str) -> Value {
    match game.button_names.get(action) {
        Some(does) => json!({ "action": action, "does": does.trim_start_matches('+') }),
        None => json!({ "action": action }),
    }
}

fn button(game: &Game, map: &Keymap, code: &str) -> Value {
    let all: Vec<_> = on(map, code).collect();
    match all[..] {
        [] => Value::Null,
        [one] => named(game, one),
        _ => all.iter().map(|&action| named(game, action)).collect(),
    }
}

/// What a layout does against the rules.
fn broken(map: &Keymap) -> Vec<String> {
    let mut out = Vec::new();
    for (action, name, code) in [("rewind", "L1", "4"), ("fast", "R1", "5")] {
        if !map.codes(action).eq([code]) {
            out.push(format!("{action} is not on {name} alone"));
        }
    }
    if on(map, "11").any(|action| action != "companion") {
        out.push(format!("R3 has {}", on(map, "11").collect::<Vec<_>>().join(" and ")));
    }
    let mut codes: Vec<&str> = ACTIONS.iter().flat_map(|(action, _)| map.codes(action)).collect();
    codes.sort_unstable();
    codes.dedup();
    for code in codes {
        let all: Vec<_> = on(map, code).collect();
        if all.len() > 1 {
            let button = DUO.iter().find(|(_, c)| *c == code).map_or(code, |(printed, _)| *printed);
            out.push(format!("{button} does {}", all.join(" and ")));
        }
    }
    out
}

fn profile(module: &Module, one_screen: bool, wrong: &mut Vec<String>) -> Value {
    let game = module.game;
    let map = layout(&[game.pad], one_screen);
    wrong.extend(broken(&map).into_iter().map(|why| format!("{}: {why}", game.id)));
    let buttons: Map<_, _> = DUO.iter().map(|(printed, code)| (printed.to_string(), button(game, &map, code))).collect();
    // Where the player chooses what the right stick does, it changes the tabs at first, as `Play::apply` has it.
    let chosen = game.settings.get("rightStick").copied();
    let stick: &'static [(&'static str, &'static str)] = if chosen == Some("tabs") { &[("left", "panelPrev"), ("right", "panelNext")] } else { game.right_stick.0 };
    let flicks: Map<_, _> = stick.iter().map(|(side, action)| (side.to_string(), named(game, action))).collect();
    let mut tweaks = Vec::new();
    for tweak in module.tweaks.iter().filter(|t| t.six_button || !t.pad.0.is_empty()) {
        let with = layout(&[game.pad, tweak.pad], one_screen);
        wrong.extend(broken(&with).into_iter().map(|why| format!("{}, Tweak {}: {why}", game.id, tweak.id)));
        let changed = DUO.into_iter().filter(|(_, code)| !on(&with, code).eq(on(&map, code)));
        let changed: Map<_, _> = changed.map(|(printed, code)| (printed.to_string(), button(game, &with, code))).collect();
        tweaks.push(json!({ "id": tweak.id, "label": tweak.label, "six_button": tweak.six_button, "buttons": changed }));
    }
    // No table declares what a game's own code does with the right stick.
    json!({ "six_button": game.six_button, "buttons": buttons, "right_stick": flicks, "own_right_stick": null, "right_stick_choice": chosen, "tweaks": tweaks })
}

fn system(module: &Module) -> &'static str {
    // The 32X games are the optional ones of `games/all`, each named as its id with `_` for `-`.
    let optional = include_str!("../../games/all/Cargo.toml").lines().filter(|line| line.contains("optional = true"));
    let mars = optional.filter_map(|line| line.split_once('=')).any(|(name, _)| name.trim().replace('_', "-") == module.game.id);
    if games::DISCS.iter().any(|(_, disc)| std::ptr::eq(*disc, module)) {
        "Sega CD"
    } else if mars {
        "32X"
    } else {
        "Mega Drive"
    }
}

/// The names of the copies. All of them have the same buttons: the tables are the game's, not a copy's.
fn editions(module: &Module) -> Vec<Value> {
    let of = |c: &shared::facts::Cartridge| {
        let files = c.files.iter().filter(|f| f.refused.is_none()).filter_map(|f| f.version);
        let mut versions: Vec<&str> = files.chain(c.builds.iter().map(|b| b.name)).collect();
        versions.sort_unstable();
        versions.dedup();
        json!({ "title": c.title, "versions": versions })
    };
    module.cartridges.iter().map(of).collect()
}

fn main() {
    let mut wrong = Vec::new();
    let mut all = Vec::new();
    for module in games::all() {
        let game = module.game;
        let two = profile(module, false, &mut wrong);
        let one = profile(module, true, &mut wrong);
        let profiles = if one == two { json!({ "one_and_two_screens": two }) } else { json!({ "one_screen": one, "two_screens": two }) };
        all.push(json!({
            "id": game.id,
            "title": game.title,
            "system": system(module),
            "level": games::listed(game.id).level,
            "pages": module.pages.is_some(),
            "editions": editions(module),
            "profiles": profiles,
        }));
    }
    println!("{}", serde_json::to_string_pretty(&all).expect("plain values"));
    // Both profiles find the same fault once.
    wrong.sort();
    wrong.dedup();
    wrong.iter().for_each(|line| eprintln!("{line}"));
    if !wrong.is_empty() {
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_moved_shoulder_r3_and_a_button_with_two_things_are_named() {
        assert!(broken(&layout(&[], false)).is_empty());
        let moved = layout(&[Table(&[("X", &["5"]), ("fast", &["11"])])], false);
        assert_eq!(broken(&moved), ["fast is not on R1 alone", "R3 has fast"]);
        let twice = layout(&[Table(&[("X", &["7"])])], false);
        assert_eq!(broken(&twice), ["R2 does X and panelNext"]);
    }
}
