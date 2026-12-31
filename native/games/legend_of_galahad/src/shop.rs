// SPDX-License-Identifier: GPL-3.0-only
//! The shop can skip items the player cannot afford. Show all twelve with prices and coin shortfalls.

use crate::memory::{in_shop, known_layout, ARMOUR, A_PART, BOMBS, COINS, DIFFICULTY, NEW_LIFE, ON_SHOW, SWORD, THING, THINGS};
use mdpages::ui::thousands;
use shared::comparetable::{CompareCell, CompareRow, CompareTable};
use shared::Bytes;

/// The prices, a word for each thing in the shop's order: six swords, five armours, the rune bomb.
pub const PRICES: i32 = 0xb762;
pub const FIRST_ARMOUR: i32 = 6;
pub const BOMB: i32 = 11;
/// What a blow takes on hard; on easy and normal it is twice that ($286C).
pub static BLOW: &[i32] = &[1, 2, 2, 2, 3, 4, 4];
pub const LION: i32 = 6;
/// Each sword by name, and what it does besides the blow. The table has room for these few words and no more.
pub static SWORDS: &[[&'static str; 2]] = &[
    ["Training sword", ""],
    ["Short sword", "The blow alone"],
    ["Long sword, 1 dagger", "Throws 1 dagger, 1 damage"],
    ["Long sword, 2 daggers", "Throws 2, 1 damage each"],
    ["Force Blade", "Sends a wave, 1 a touch"],
    ["Tempest Blade", "Hold: spins, hits all round"],
    ["Lion Blade", "Hold: 15 to all, 1 bomb"],
];
pub static ARMOURS: &[&'static str] = &[
    "No armour",
    "Light armour",
    "Combat armour",
    "Field armour",
    "Battle armour",
    "Mage armour",
];
/// By a thing's kind: where a blow is counted. Only things that lose health there can be felled by one.
pub const HURT: i32 = 0x274da;
pub const TAKES_HEALTH: i32 = 0x3028002c;
pub const CHEST: i32 = 0x20;
pub const GONE: i32 = 0x2328;

/// The health of every enemy still on the level, both parts of it.
fn enemies(rom: &[u8], ram: &[u8]) -> Vec<i32> {
    (0..2 * A_PART)
        .filter_map(|i| {
            let at = THINGS + i * THING;
            let (x, kind, health) = (ram.u16(at), ram.u16(at + 0x28), ram.u16(at + 0x2c));
            if x == 0 || x == GONE || kind == 0 || kind == CHEST || health == 0 || health > 0x7fff {
                return None;
            }
            let routine = rom.address(HURT + (kind - 1) * 6 + 2);
            [0, 10].iter().any(|skip| rom.u32(routine + skip) == TAKES_HEALTH as u32).then_some(health)
        })
        .collect()
}

fn cell(now: impl Into<String>, after: impl Into<String>, dir: i32) -> CompareCell {
    CompareCell { now: now.into(), after: after.into(), dir, plain: None }
}

fn same(value: impl ToString) -> CompareCell {
    cell("", value.to_string(), 0)
}

fn change(now: i32, after: i32) -> CompareCell {
    if now == after { same(after) } else { cell(now.to_string(), after.to_string(), (after - now).signum()) }
}

/// A price that cannot be paid, in the colour of a loss.
fn dear(words: String) -> CompareCell {
    CompareCell { plain: Some(true), ..cell("", words, -1) }
}

fn left(price: i32, held: i32) -> CompareCell {
    if price > held { dear(format!("{} short", thousands(price - held))) } else { same(thousands(held - price)) }
}

#[derive(Clone)]
pub struct Shop {
    pub swords: CompareTable,
    pub armour: CompareTable,
    pub bomb: CompareTable,
    /// Which of the three holds the thing on show.
    pub on: &'static str,
}
say::fields!(Shop { swords, armour, bomb, on });

/// The three tables; none outside the shop.
pub fn shop_of(rom: &[u8], ram: &[u8]) -> Option<Shop> {
    if !known_layout(rom) || !in_shop(rom, ram) {
        return None;
    }
    let held = ram.u16(COINS);
    let shown = ram.u8(ON_SHOW);
    let price = |thing: i32| rom.u16(PRICES + thing * 2);
    let on = if shown < FIRST_ARMOUR { "swords" } else if shown < BOMB { "armour" } else { "bomb" };
    // The line of a table that the words round it speak of.
    let picked = |first: i32, count: i32| if shown >= first && shown < first + count { shown - first } else { -1 };
    // The price, the purse, and whether the shop will refuse.
    let paying = |thing: i32| {
        let price = price(thing);
        let purse = if price > held {
            format!("{} short", thousands(price - held))
        } else {
            format!("{} left of {}", thousands(held - price), thousands(held))
        };
        (format!("{} coins", thousands(price)), purse, price > held)
    };
    let idle = (String::new(), format!("You have {} coins", thousands(held)), false);

    // Swords.
    let sword = ram.u32(SWORD) as usize;
    let equipped = SWORDS.get(sword)?[0];
    let sword = sword as i32;
    let blow = |level: i32| BLOW[level as usize] * if ram.u16(DIFFICULTY) < 2 { 2 } else { 1 };
    let foes = enemies(rom, ram);
    let felled = |level: i32| foes.iter().filter(|&&health| health <= blow(level)).count() as i32;
    let bombs = ram.u16(BOMBS);
    let sword_rows = (0..).zip(&SWORDS[1..]).map(|(i, &[label, what])| {
        let coins = price(i);
        let carried = i + 1 == sword;
        let mut cells = vec![if !carried && coins > held { dear(thousands(coins)) } else { same(thousands(coins)) }];
        cells.push(change(blow(sword), blow(i + 1)));
        if !foes.is_empty() {
            cells.push(change(felled(sword), felled(i + 1)));
        }
        cells.push(if carried { same("Carried") } else { left(coins, held) });
        CompareRow { label: label.into(), what: Some(what.into()), cells, on: Some(picked(0, 6) == i) }
    });
    let s = picked(0, 6);
    let (p, purse, short) = if s < 0 || s + 1 == sword { idle.clone() } else { paying(s) };
    let (verdict, tone) = sword_answer(s + 1, sword, blow, bombs);
    let mut heads = vec!["Price".to_string(), "A blow".to_string()];
    if !foes.is_empty() {
        heads.push("1 blow kills".to_string());
    }
    heads.push("Coins left".to_string());
    let swords = CompareTable {
        title: if s < 0 { "Swords" } else { SWORDS[s as usize + 1][0] }.into(),
        sub: if foes.is_empty() {
            format!("You carry: {equipped}")
        } else {
            format!("Enemies left on this level: {}", foes.len())
        },
        price: p,
        purse,
        short,
        layout: "many",
        heads,
        rows: sword_rows.collect(),
        verdict,
        tone,
        notes: Vec::new(),
    };

    // Armour.
    let worn = ram.u16(ARMOUR).min(5);
    let again = ram.u16(NEW_LIFE).min(5);
    let a = picked(FIRST_ARMOUR, 5);
    let armour_rows = (0..).zip(&ARMOURS[1..]).map(|(i, &label)| {
        // The shop does not sell the armour that is worn whole.
        let coins = if i + 1 == worn { same("Worn") } else { left(price(FIRST_ARMOUR + i), held) };
        let cells = vec![same(thousands(price(FIRST_ARMOUR + i))), change(worn + 1, i + 2), change(again + 1, i + 2), coins];
        CompareRow { label: label.into(), what: None, cells, on: Some(a == i) }
    });
    let (p, purse, short) = if a < 0 || a + 1 == worn { idle } else { paying(FIRST_ARMOUR + a) };
    let (verdict, tone) = armour_answer(a + 1, worn, again);
    let armour = CompareTable {
        title: if a < 0 { "Armour" } else { ARMOURS[a as usize + 1] }.into(),
        sub: format!("Now {} of 6 hit points", worn + 1),
        price: p,
        purse,
        short,
        layout: "many",
        heads: ["Price", "Hit points", "Next life", "Coins left"].map(String::from).into(),
        rows: armour_rows.collect(),
        verdict,
        tone,
        notes: Vec::new(),
    };

    let lion = sword == LION;
    let row = |label: &str, what: Option<&str>, cell: CompareCell| CompareRow {
        label: label.into(),
        what: what.map(String::from),
        cells: vec![cell],
        on: None,
    };
    let lightning = if lion { cell(bombs.to_string(), (bombs + 1).to_string(), 1) } else { cell("0", "0", 0) };
    let (p, purse, short) = paying(BOMB);
    let bomb = CompareTable {
        title: "Rune bomb".into(),
        sub: format!("Equipped · {equipped}"),
        price: p,
        purse,
        short,
        layout: "one",
        heads: ["Now", "After"].map(String::from).into(),
        rows: vec![
            row("Rune bombs", None, cell(bombs.to_string(), (bombs + 1).to_string(), 1)),
            row("Lightning", Some("1 bomb per bolt"), lightning),
            row("Coins", None, CompareCell { now: thousands(held), ..left(price(BOMB), held) }),
        ],
        verdict: if lion {
            "A charged bolt deals 15 damage to each enemy in view."
        } else {
            "Only the Lion Blade can use rune bombs."
        }
        .into(),
        tone: if lion { 1 } else { -1 },
        notes: Vec::new(),
    };
    Some(Shop { swords, armour, bomb, on })
}

fn sword_answer(to: i32, from: i32, blow: impl Fn(i32) -> i32, bombs: i32) -> (String, i32) {
    let name = SWORDS[from as usize][0];
    if to == 0 {
        return (format!("Your {name}: a blow takes {}.", blow(from)), 0);
    }
    if to == from {
        return ("You carry this sword.".into(), 0);
    }
    let cost = if to < LION { String::new() } else { format!(" Lightning takes a bomb: you have {bombs}.") };
    let (now, after) = (blow(from), blow(to));
    if after < now {
        (format!("Weaker: a blow takes {after}, not {now} as with yours."), -1)
    } else if after > now {
        (format!("A blow takes {after}, not {now}.{cost}"), 1)
    } else if to > from {
        (format!("The same blow as yours, and more besides.{cost}"), 1)
    } else {
        ("The same blow as yours, and less besides.".into(), -1)
    }
}

fn armour_answer(to: i32, now: i32, again: i32) -> (String, i32) {
    let (new, old, comes) = (to + 1, now + 1, again + 1);
    if to == 0 {
        ("What you buy also comes back whole after each life you lose.".into(), 0)
    } else if to == now {
        ("You wear this much already.".into(), 0)
    } else if to < now {
        (format!("You would lose by it: {new} hit points, not {old}."), -1)
    } else if to < again {
        (format!("More now, but each new life would start with {new} hit points, not {comes}."), -1)
    } else if to > again {
        (format!("{new} hit points instead of {old}, now and in each new life."), 1)
    } else {
        (format!("Mended: {new} hit points instead of {old}."), 0)
    }
}
