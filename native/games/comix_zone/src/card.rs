// SPDX-License-Identifier: GPL-3.0-only
//! What the pages say of the hero now: which pad the game is reading, how its Control screen has dealt out the buttons,
//! what the three item slots hold, the moves and what takes health.

use crate::memory::*;
use shared::pages::BUTTONS;
use shared::Bytes;

/// What the game's Control screen calls the Custom button's five choices.
const CUSTOM: [&str; 5] = ["Block", "Shoulder smash", "Scissor kick", "Shaolin kick", "Macho yell"];
/// The six ways the Control screen deals Attack (0), Jump (1) and the third job (2) to A, B and C, in its own order.
const DEALS: [[u8; 3]; 6] = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

/// What takes health, as measured (a full bar is 1279); below zero, what gives it.
pub const COSTS: [(&str, i32); 8] = [
    ("A punch or kick on a solid thing", 8),
    ("An uppercut on a solid thing", 16),
    ("A shoulder charge or Custom move that lands", 32),
    ("A burning drum's flame", 96),
    ("Folding a paper plane", 180),
    ("Your paper plane flying back into you", 256),
    ("Standing in your dynamite's blast", 512),
    ("Iced tea", -639),
];

#[derive(Default)]
pub struct Button {
    pub button: &'static str,
    pub does: &'static str,
}

#[derive(Default)]
pub struct Item {
    /// "X", or "C, then A" on a three-button pad.
    pub r#use: String,
    pub name: &'static str,
    pub note: &'static str,
}

#[derive(Default)]
pub struct Card {
    /// False before a page is in play.
    pub playing: bool,
    pub pad: &'static str,
    /// The console button that attacks, as dealt now.
    pub attack: &'static str,
    pub buttons: Vec<Button>,
    pub items: Vec<Item>,
    pub health: i32,
    pub full: i32,
    pub continues: i32,
}

say::fields!(Button { button, does });
say::fields!(Item { r#use, name, note });
say::fields!(Card { playing, pad, attack, buttons, items, health, full, continues });

fn item(kind: i32) -> (&'static str, &'static str) {
    match kind {
        0 => ("Empty", ""),
        0x000b => ("Rat", ""),
        0x3002 => ("Dynamite", "Its blast hurts you too if you stand by it."),
        0x3003 => ("Super-hero fist", "One blow that strikes all around you."),
        0x3004 => ("Iced tea", "Gives back half a bar."),
        0x3005 => ("Knife", ""),
        0x3006 => ("Grenade", "Thrown ahead; it bursts where it lands."),
        0x3007 => ("Mystery item", ""),
        _ => ("Item", ""),
    }
}

/// Where this release keeps the Control choices: from the serial's last digits and the region letters.
fn control(rom: &[u8]) -> Option<i32> {
    let serial = rom.get(0x183..0x18e)?;
    if serial.starts_with(b"G-4132") || serial.starts_with(b"MK-1569 -50") {
        Some(CONTROL_ABROAD)
    } else {
        serial.starts_with(b"MK-1569 -00").then_some(CONTROL_US)
    }
}

pub fn card(rom: &[u8], ram: &[u8]) -> Card {
    let six = ram.u8(PAD) & 0x80 != 0;
    let chosen = |offset| control(rom).map_or(0, |at| ram.u8(at + offset) as usize);
    let deal = DEALS.get(chosen(0)).unwrap_or(&DEALS[0]);
    let custom = CUSTOM.get(chosen(1)).unwrap_or(&CUSTOM[0]);
    let third = if six { custom } else { "Choose an item" };
    const NAMES: [&str; 3] = ["A", "B", "C"];
    let button_of = |job| NAMES[deal.iter().position(|&j| j == job).unwrap_or(0)];
    let attack = button_of(0);
    let buttons = NAMES.iter().zip(deal).map(|(&button, &job)| Button { button, does: ["Attack", "Jump", third][job as usize] });
    let items = item_slots(ram).into_iter().zip(["X", "Y", "Z"]).map(|(kind, own)| {
        let (name, note) = item(kind);
        let r#use = if six { own.to_string() } else { format!("{}, then {attack}", button_of(2)) };
        Item { r#use, name, note }
    });
    Card {
        playing: hero(ram).is_some(),
        pad: if six { "six" } else { "three" },
        attack,
        buttons: buttons.collect(),
        items: items.collect(),
        health: ram.s16(HEALTH).max(0),
        full: FULL_HEALTH,
        continues: i32::from(ram.u8(CONTINUES) as u8 as i8).max(0),
    }
}

pub struct Move {
    pub press: String,
    pub does: &'static str,
    pub cost: i32,
    /// When the cost is taken.
    pub when: &'static str,
    /// Whether it costs health each time it lands on something solid.
    pub on_solid: bool,
}

/// What to press, such as "C, then A", with the player's `names` of the console's buttons.
pub fn pressed(line: &str, names: &[String; 8]) -> String {
    let word = |word: &str| {
        let bare = word.trim_end_matches(',');
        BUTTONS.iter().position(|own| *own == bare).map_or(word.to_string(), |n| format!("{}{}", names[n], &word[bare.len()..]))
    };
    line.split(' ').map(word).collect::<Vec<_>>().join(" ")
}

/// The moves, written with the button that attacks now.
pub fn moves(attack: &str, six: bool) -> Vec<Move> {
    let hit = |press: String, does| Move { press, does, cost: 0, when: "", on_solid: true };
    let other = |press: String, does, cost, when| Move { press, does, cost, when, on_solid: false };
    let mut moves = vec![
        hit(attack.to_string(), "Punch"),
        hit(format!("Down + forward + {attack}"), "Low kick, up close"),
        hit(format!("Forward + {attack}"), "High kick"),
        hit(format!("Up + {attack}"), "Uppercut"),
        hit(format!("Down + {attack}"), "Crouching hit"),
        other(format!("Forward + {attack} at a drum"), "Shoulder charge", 32, "on a hit"),
        other(format!("Hold {attack}"), "Paper plane", 180, "to fold it"),
        other("Down, on an item".to_string(), "Pick it up", 0, ""),
    ];
    if six {
        moves.push(other("X, Y, Z".to_string(), "Use an item", 0, ""));
    }
    moves
}

/// A cost as a share of a full bar: "0.6%", "14%", "half a bar".
pub fn share(cost: i32) -> String {
    let percent = f64::from(cost.abs()) / f64::from(FULL_HEALTH) * 100.0;
    if (percent - 50.0).abs() < 0.5 {
        "half a bar".to_string()
    } else if percent < 10.0 {
        format!("{percent:.1}%")
    } else {
        format!("{percent:.0}%")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_to_press_has_the_players_names() {
        let names = ["Y", "B", "A", "Start", "L2", "X", "R2", "Unassigned"].map(String::from);
        let said = ["X, Y, Z", "C, then A", "Forward + A at a drum", "Down, on an item"].map(|line| pressed(line, &names));
        assert_eq!(said, ["L2, X, R2", "A, then Y", "Forward + Y at a drum", "Down, on an item"]);
    }

    #[test]
    fn costs_are_said_as_shares_of_a_bar() {
        assert_eq!([share(8), share(180), share(-639)], ["0.6%", "14%", "half a bar"]);
    }
}
