// SPDX-License-Identifier: GPL-3.0-only
//! The two shops: what the part or the car pointed at changes in the race, now and after, against what the computer's
//! cars get there.

use crate::figures::{car_table, figures, rivals, Car, Figures};
use crate::memory::*;
use shared::comparetable::{CompareCell, CompareRow, CompareTable};
use shared::Bytes;

const PARTS: usize = 4;
/// Each level of each part by name, as the shop writes them.
const PART_NAMES: [[&str; 4]; PARTS] = [
    ["Cobra Mark VII", "War Hammer", "Super Charger", "Atlas Power Boss"],
    ["Defender", "Rhino Skin", "Saber Tooth", "Atlas Powerplate"],
    ["Track Masters", "Road Warriors", "Super Mudwhumpers", "Atlas Power Claws"],
    ["Grasshoppers", "Hydrosprings", "Hydro Twinpacks", "Atlas Power Lifts"],
];
const KIND: [&str; PARTS] = ["engine", "armour", "tyres", "shocks"];
/// The figures in the table's order.
const LABELS: [&str; 6] = ["Top speed", "Acceleration", "Cornering", "Grip", "Jumping", "Armour"];

fn listed(f: &Figures) -> [i32; 6] {
    [f.top, f.acceleration, f.cornering, f.grip, f.jumping, f.armour]
}

pub fn dollars(n: i64) -> String {
    let digits = n.unsigned_abs().to_string();
    let mut out = String::from(if n < 0 { "$-" } else { "$" });
    for (i, digit) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(digit);
    }
    out
}
pub fn ordinal(n: i32) -> String {
    let end = match n {
        1 => "st",
        2 => "nd",
        3 => "rd",
        _ => "th",
    };
    format!("{n}{end}")
}

fn percent(now: i32, after: i32) -> i32 {
    ((f64::from(after) / f64::from(now.max(1)) - 1.0) * 100.0 + 0.5).floor() as i32
}
fn cell(now: i32, after: i32) -> CompareCell {
    CompareCell { now: now.to_string(), after: after.to_string(), dir: (after - now).signum(), plain: None }
}
fn same(value: i32) -> CompareCell {
    CompareCell { after: value.to_string(), ..CompareCell::default() }
}
/// The rivals' figure: they follow the player's own, so buying can move it.
fn against(now: i32, after: i32) -> CompareCell {
    if now == after {
        same(after)
    } else {
        CompareCell { now: now.to_string(), ..same(after) }
    }
}
fn heads(rivals: bool) -> Vec<String> {
    ["You", "Rivals"].iter().take(1 + usize::from(rivals)).map(|&h| h.into()).collect()
}
fn hits(armour: i32, damage: i32) -> i32 {
    (armour + damage - 1) / damage
}

/// The price, what is left of the money, and whether it is not enough.
fn paying(table: &mut CompareTable, price: i64, held: Option<i64>) {
    let Some(held) = held else { return };
    let rest = held - price;
    table.price = dollars(price);
    table.purse = if rest < 0 { format!("{} short", dollars(-rest)) } else { format!("{} left of {}", dollars(rest), dollars(held)) };
    table.short = rest < 0;
}

struct Facts<'a> {
    rom: &'a [u8],
    ram: &'a [u8],
    cars: i32,
    buyer: i32,
    car: Car,
    held: Option<i64>,
}

/// The figures of a car this player would drive, and the rivals' beside it with their charges (none in Vs. mode, where
/// nobody else drives).
struct Racing {
    mine: Figures,
    theirs: Option<(Figures, i32)>,
}

impl Facts<'_> {
    fn race(&self, car: Car) -> Racing {
        let season = season_of(self.ram);
        let all: Vec<(i32, Car)> = (0..players(self.ram))
            .map(|p| (p, if p == self.buyer { car } else { car_of(self.ram, p) }))
            .filter(|(_, c)| c.kind < CARS.len() as i32)
            .collect();
        let lines: Vec<Figures> =
            all.iter().map(|&(p, c)| figures(self.rom, self.cars, c, self.ram.u8(HERO + p), season.planet)).collect();
        let mine = all.iter().position(|&(p, _)| p == self.buyer).unwrap_or(0);
        let armour = all.iter().map(|(_, c)| c.armour).min().unwrap_or(0);
        Racing {
            mine: lines.get(mine).copied().unwrap_or_default(),
            theirs: (self.ram.u8(VERSUS) == 0).then(|| rivals(self.rom, self.cars, season, &lines, armour)),
        }
    }

    fn holding(&self) -> String {
        self.held.map(|held| format!("You have {}", dollars(held))).unwrap_or_default()
    }
}

/// A line for each figure: the player's now and after, and the rivals'.
fn figure_table(table: &mut CompareTable, now: Option<&Racing>, after: &Racing) {
    let mine = listed(&after.mine);
    table.rows = (0..6)
        .map(|i| {
            let was = now.map(|n| listed(&n.mine)[i]).filter(|&was| was != mine[i]);
            let mut cells = vec![was.map_or_else(|| same(mine[i]), |was| cell(was, mine[i]))];
            if let Some((theirs, _)) = &after.theirs {
                let was = now.unwrap_or(after).theirs.as_ref().map_or(listed(theirs)[i], |(t, _)| listed(t)[i]);
                cells.push(against(was, listed(theirs)[i]));
            }
            CompareRow { label: LABELS[i].into(), what: None, cells, on: None }
        })
        .collect();
    // What changes stands first.
    table.rows.sort_by_key(|row| row.cells[0].now.is_empty());
    table.layout = "many";
    table.heads = heads(after.theirs.is_some());
}

/// What the change means, in one sentence.
fn meaning(part: usize, now: &Figures, after: &Figures) -> String {
    match part {
        0 => format!(
            "Top speed up {}%, acceleration up {}%.",
            percent(now.top, after.top),
            percent(now.acceleration, after.acceleration)
        ),
        2 => {
            let step = if after.cornering > now.cornering { "big" } else { "small" };
            let more = percent(now.grip * now.cornering, after.grip * after.cornering);
            format!("A slide stops {more}% sooner: a {step} step.")
        }
        3 => "Harder landings without a bounce. A bounce costs a quarter of your speed.".into(),
        _ => format!(
            "You blow up at the {} mine or plasma hit, not the {}.",
            ordinal(hits(after.armour, 2)),
            ordinal(hits(now.armour, 2))
        ),
    }
}

fn part_view(f: &Facts, part: usize) -> CompareTable {
    let level = [f.car.engine, f.car.armour, f.car.tyres, f.car.shocks][part];
    let names = PART_NAMES[part];
    let now = f.race(f.car);
    let mut table = CompareTable::default();
    if level >= 3 {
        table.title = names[3].into();
        table.sub = format!("The best {} there {}", KIND[part], if part >= 2 { "are" } else { "is" });
        table.purse = f.holding();
        figure_table(&mut table, None, &now);
        table.verdict = "Nothing left to buy here.".into();
        return table;
    }
    let mut car = f.car;
    *[&mut car.engine, &mut car.armour, &mut car.tyres, &mut car.shocks][part] = level + 1;
    let after = f.race(car);
    table.title = names[level as usize + 1].into();
    table.sub = format!("Now: {}", names[level as usize]);
    paying(&mut table, part_price(f.rom, part as i32, level), f.held);
    figure_table(&mut table, Some(&now), &after);
    table.verdict = meaning(part, &now.mine, &after.mine);
    table.tone = 1;
    table
}

fn weapon_view(f: &Facts, weapon: &Weapon) -> CompareTable {
    let have = bought(f.ram, weapon, f.buyer);
    let full = have >= MOST_CHARGES;
    let each = weapon.each;
    let Racing { mine, theirs } = f.race(f.car);
    let row = |label: String, cells| CompareRow { label, what: None, cells, on: None };
    let mut first = vec![if full { same(have * each) } else { cell(have * each, (have + 1) * each) }];
    first.extend(theirs.map(|(_, charges)| same(charges * each)));
    let mut rows = vec![row(format!("{} a lap", weapon.verb), first)];
    if weapon.damage != 0 {
        // What the same weapon does to either side.
        let mut armour = vec![same(mine.armour)];
        armour.extend(theirs.map(|(t, _)| same(t.armour)));
        rows.push(row("Armour".into(), armour));
        let mut takes = vec![same(weapon.damage)];
        takes.extend(theirs.map(|_| CompareCell::default()));
        rows.push(row("One hit takes".into(), takes));
    }
    let verdict = match theirs {
        _ if full => "You have the most it can hold.".into(),
        Some((t, _)) if weapon.damage != 0 => format!("{} hits blow up a rival.", hits(t.armour, weapon.damage)),
        None if weapon.damage != 0 => format!("One hit takes {} off the armour.", weapon.damage),
        _ if each > 1 => format!("One more charge every lap, {each} slicks."),
        _ => "One more charge every lap.".into(),
    };
    let mut table = CompareTable {
        title: weapon.name.into(),
        sub: "Charges come back every lap".into(),
        layout: "many",
        heads: heads(theirs.is_some()),
        rows,
        verdict,
        tone: i32::from(!full),
        ..CompareTable::default()
    };
    if full {
        table.purse = f.holding();
    } else {
        paying(&mut table, weapon_price(f.rom, weapon), f.held);
    }
    table
}

/// The way out is pointed at: the car as it stands.
fn car_view(f: &Facts) -> CompareTable {
    let arms: Vec<String> = weapons_of(f.rom, f.car.kind)
        .into_iter()
        .map(|w| format!("{} {}", w.short, bought(f.ram, w, f.buyer) * w.each))
        .collect();
    let mut table = CompareTable {
        title: CARS[f.car.kind as usize].into(),
        sub: "Your car in the next race".into(),
        purse: f.holding(),
        verdict: arms.join(", "),
        ..CompareTable::default()
    };
    figure_table(&mut table, None, &f.race(f.car));
    table
}

/// The race asks for the car's number before it lets oil turn it ($EACA).
fn oil(kind: i32) -> &'static str {
    if kind > 1 {
        "Oil makes it slip."
    } else {
        "Oil does not make it slip."
    }
}

/// A replacement in the US shop resets parts to stock and each weapon to one charge ($5024).
fn fitted_upgrades(f: &Facts, weapons: &[&Weapon]) -> Option<(String, i32)> {
    if f.cars != 0xe150 || f.held.is_none() || weapons.len() != 3 {
        return None;
    }
    if f.ram.u16(DEMO) != 0 || f.ram.u8(PLAYERS) != 1 || f.ram.u8(BUYER) != 0 {
        return None;
    }
    let mut items = Vec::new();
    for (names, level) in PART_NAMES.iter().zip(part_levels(f.ram, f.buyer)) {
        if level > 0 {
            items.push((*names.get(level as usize)?).to_owned());
        }
    }
    let mut extra = 0;
    for weapon in weapons {
        let count = bought(f.ram, weapon, f.buyer);
        match count {
            1 => {}
            2 => items.push(format!("1 extra {} charge", weapon.short)),
            n @ 3..=MOST_CHARGES => items.push(format!("{} extra {} charges", n - 1, weapon.short)),
            _ => return None,
        }
        extra += count - 1;
    }
    (!items.is_empty()).then(|| (format!("Your {} has {}.", CARS[f.car.kind as usize], items.join(", ")), extra))
}

fn new_car_view(f: &Facts) -> Option<CompareTable> {
    let (shown, price) = car_on_show(f.rom, f.ram)?;
    let mine = f.car.kind;
    let first = mine >= CARS.len() as i32 || mine == NO_CAR;
    let own = !first && shown == mine && f.ram.u8(PAINT) == f.ram.u8(COLOUR + f.buyer);
    let now = (!first).then(|| f.race(f.car));
    let after = f.race(if own { f.car } else { Car { kind: shown, engine: 0, armour: 0, tyres: 0, shocks: 0 } });
    let arms: Vec<&str> = weapons_of(f.rom, shown).into_iter().map(|w| w.short).collect();
    let mut table = CompareTable { title: CARS[shown as usize].into(), sub: arms.join(", "), ..CompareTable::default() };
    // The cost includes earlier levels, but only the current part is still fitted.
    let levels = [f.car.engine, f.car.armour, f.car.tyres, f.car.shocks];
    let mut lost = 0;
    let mut extra = 0;
    if !first && !own && f.ram.u8(VERSUS) == 0 {
        lost += (0..PARTS).flat_map(|i| (0..levels[i]).map(move |level| (i as i32, level))).map(|(i, l)| part_price(f.rom, i, l)).sum::<i64>();
        let weapons = weapons_of(f.rom, mine);
        lost += weapons.iter().map(|w| i64::from(bought(f.ram, w, f.buyer) - 1) * weapon_price(f.rom, w)).sum::<i64>();
        if lost > 0 {
            if let Some((note, charges)) = fitted_upgrades(f, &weapons) {
                table.notes.push(note);
                extra = charges;
            }
        }
    }
    if own {
        table.purse = f.holding();
    } else {
        paying(&mut table, price, f.held);
    }
    figure_table(&mut table, now.as_ref().filter(|_| !own), &after);
    let lose = !own && lost > 0;
    table.verdict = if own {
        "This is the car you drive.".into()
    } else if extra > 0 {
        // Narrow tables can drop the fitted list, so keep the charge loss with the amount paid.
        let parts = if levels == [0; PARTS] { "" } else { "parts and " };
        let suffix = if extra == 1 { "" } else { "s" };
        format!("Lose {parts}{extra} extra charge{suffix}. Paid {}.", dollars(lost))
    } else if lost > 0 {
        format!("You lose all your upgrades. They cost {}.", dollars(lost))
    } else {
        oil(shown).into()
    };
    table.tone = if lose { -1 } else { 0 };
    if lose {
        table.notes.push(oil(shown).into());
    }
    Some(table)
}

/// The shop's table; none outside the shops.
pub fn shop_of(rom: &[u8], ram: &[u8]) -> Option<CompareTable> {
    let at = screen(ram);
    if (at != PARTS_SHOP && at != CAR_SHOP) || !known_layout(rom) {
        return None;
    }
    let cars = car_table(rom);
    if cars < 0 {
        return None;
    }
    let buyer = ram.u8(BUYER) & 1;
    let f = Facts { rom, ram, cars, buyer, car: car_of(ram, buyer), held: purse(ram) };
    if at == CAR_SHOP {
        return new_car_view(&f);
    }
    if f.car.kind >= CARS.len() as i32 {
        return None;
    }
    match part_pointed(rom, ram, f.car.kind).map(|part| part as usize) {
        None => Some(car_view(&f)),
        Some(part) if part < PARTS => Some(part_view(&f, part)),
        Some(part) => weapons_of(rom, f.car.kind).get(part - PARTS).map(|w| weapon_view(&f, w)),
    }
}
