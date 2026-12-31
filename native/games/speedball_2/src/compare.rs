// SPDX-License-Identifier: GPL-3.0-only
//! The two choices that cost money, before and after: ten points of training in the gym, for a man, a line of three or
//! all twelve; and a man on the market beside the one he would replace.

use crate::facts::*;
use crate::rules::*;
use shared::comparetable::{CompareCell, CompareRow, CompareTable};
use shared::Bytes;

#[derive(Clone)]
pub struct Compare {
    /// "gym" or "market".
    pub kind: &'static str,
    pub table: CompareTable,
}

impl say::Say for Compare {
    fn say(&self, at: &str, out: &mut String) {
        let t = &self.table;
        let fields: Vec<(String, &dyn say::Say)> = vec![
            ("kind".into(), &self.kind),
            ("title".into(), &t.title),
            ("sub".into(), &t.sub),
            ("price".into(), &t.price),
            ("purse".into(), &t.purse),
            ("short".into(), &t.short),
            ("layout".into(), &t.layout),
            ("heads".into(), &t.heads),
            ("rows".into(), &t.rows),
            ("verdict".into(), &t.verdict),
            ("tone".into(), &t.tone),
            ("notes".into(), &t.notes),
        ];
        say::named(fields, at, out);
    }
}

pub fn credits(n: i32) -> String {
    let digits = n.unsigned_abs().to_string();
    let mut out = String::from(if n < 0 { "-" } else { "" });
    for (i, digit) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(digit);
    }
    out
}

fn cell(now: String, after: String, dir: i32) -> CompareCell {
    CompareCell { now, after, dir, plain: None }
}
fn row(label: &str, cells: Vec<CompareCell>) -> CompareRow {
    CompareRow { label: label.into(), what: None, cells, on: None }
}
fn figure(label: &str, now: i32, after: i32) -> CompareRow {
    row(label, vec![cell(now.to_string(), after.to_string(), (after - now).signum())])
}

/// The figures a club's nine on the pitch have between them, for the sums against them.
pub fn foe_figures(groups: &[Vec<i32>]) -> Vec<i32> {
    (0..8).map(|i| mean(groups.iter().take(3).map(|g| g[i]))).collect()
}
/// The same for the player's own nine.
pub fn squad_figures(squad: &[Man]) -> Vec<i32> {
    (0..8).map(|i| mean(squad.iter().take(9).map(|m| m.figures[i]))).collect()
}

/// The routine behind the gym's ALL button: ten points of all eight figures.
const ALL_ROUTINE: i32 = 0x62fe;
// The US ALL sequence at $2AD7C buys Speed first. The table still shows Aggression first.
const ALL_ORDER: [usize; 8] = [3, 6, 5, 4, 7, 1, 2, 0];

pub fn gym_compare(ram: &[u8], rom: &[u8]) -> Option<Compare> {
    let table = ram.address(GYM_SQUAD);
    if (table != SQUAD_ROM && table != RIVAL_SQUAD_ROM) || rom.get(0x183..0x18e)? != b"T-69026 -00" {
        return None;
    }
    let squad = read_squad(ram, rom, table)?;
    let button = ram.address(KEY);
    let all = button > 0 && button as usize + 12 <= rom.len() && rom.address(button + 8) == ALL_ROUTINE;
    let selected = ram.u32(BUTTON);
    let chosen = (0..8).find(|&i| rom.u32(BUTTONS_ROM + i * 4) == selected).map(|i| i as usize);
    let order = if all {
        for (i, &f) in ALL_ORDER.iter().enumerate() {
            if rom.u32(0x2ad7c + i as i32 * 4) != rom.u32(BUTTONS_ROM + f as i32 * 4) {
                return None;
            }
        }
        &ALL_ORDER[..]
    } else {
        chosen.as_slice()
    };
    gym_preview(ram, squad, prices(rom), order, read_money(ram).bank)
}

fn gym_preview(ram: &[u8], squad: Vec<Man>, price: [i32; 8], order: &[usize], purse: i32) -> Option<Compare> {
    let all = order.len() == 8;
    let chosen = *order.first()?;
    let kind = ram.u16(WHO_KIND);
    let who = ram.u16(WHO) as usize;
    if kind > 2 || (kind == 0 && who > 11) || (kind == 1 && who > 3) {
        return None;
    }
    let men: Vec<usize> = match kind {
        0 => vec![who],
        1 => (who * 3..who * 3 + 3).collect(),
        _ => (0..squad.len()).collect(),
    };
    let required = price[chosen] * men.len() as i32;
    // The game trains the men one by one and works the limit out again for each. It asks for the money of all of
    // them first, and takes it only for those who gain.
    let mut after = squad.clone();
    let (mut cost, mut held, mut attempted) = (0, 0, 0);
    for &f in order {
        if !matches!(price[f], 5 | 10 | 15) {
            return None;
        }
        if price[f] * men.len() as i32 > purse - cost {
            break;
        }
        attempted += 1;
        for &i in &men {
            let limit = gym_limit(&after, ram);
            if after[i].figures[f] < limit_of(&squad[i], f, limit) {
                after[i].figures[f] += STEP;
                cost += price[f];
            } else {
                held += 1;
            }
        }
    }
    let value = |list: &[Man], f: usize| mean(men.iter().map(|&i| list[i].figures[f]));
    let short = attempted < order.len();
    let mut rows = Vec::new();
    if all {
        rows.extend(FIGURES.iter().enumerate().map(|(f, label)| figure(label, value(&squad, f), value(&after, f))));
    } else if kind == 2 {
        for (g, name) in GROUPS.iter().enumerate() {
            let line = |list: &[Man]| mean(list.iter().skip(g * 3).take(3).map(|m| m.figures[chosen]));
            rows.push(figure(name, line(&squad), line(&after)));
        }
    } else {
        for &i in &men {
            let label = if kind != 0 { squad[i].name.as_str() } else { FIGURES[chosen] };
            rows.push(figure(label, squad[i].figures[chosen], after[i].figures[chosen]));
        }
    }
    let rival = read_rival(ram);
    if let (false, Some(rival)) = (all, &rival) {
        let foe = foe_figures(&rival.groups);
        let keeper = kind == 0 && who == 0;
        let before = effects(chosen, value(&squad, chosen), &foe, keeper);
        for (b, a) in before.into_iter().zip(effects(chosen, value(&after, chosen), &foe, keeper)) {
            let way = if a.size > b.size { 1 } else if a.size < b.size { -1 } else { 0 };
            rows.push(row(b.label, vec![cell(b.value, a.value, way * b.better)]));
        }
    }
    let name = match kind {
        0 => squad[who].name.clone(),
        1 => GROUPS[who].into(),
        _ => "Team".into(),
    };
    let one = men.len() == 1 && !all;
    let full = held == men.len() * order.len();
    let limit = gym_limit(&squad, ram);
    let top = if one { limit_of(&squad[men[0]], chosen, limit) } else { limit };
    // A cap reduces both the gain and the debit, so the rate is the same for any group size.
    let sub = if !all && cost > 0 {
        let points = match price[chosen] {
            5 => "20",
            10 => "10",
            15 => "6 2/3",
            _ => return None,
        };
        format!("{points} pts per 10 spent")
    } else if kind == 0 {
        PLACES[who].into()
    } else {
        format!("{} men", men.len())
    };
    let star = "A man from the market trains only back to the figures he came with.";
    let verdict = if short && attempted != 0 {
        format!("{} left. Stops before {}.", credits(purse - cost), FIGURES[order[attempted]])
    } else if short {
        format!("{} short for {}.", credits(required - purse), FIGURES[chosen])
    } else if full {
        let why = if one { format!("he is at his limit, {top}") } else { "all at their limit".into() };
        format!("No more to gain here: {why}.")
    } else {
        let rest = if all && held != 0 {
            format!("{held} of {} ratings capped.", men.len() * order.len())
        } else if all {
            "Every figure up ten.".into()
        } else if one {
            format!("{}. Limit {top}.", PLACES[who])
        } else {
            format!("+{STEP} for {} of {}.", men.len() - held, men.len())
        };
        format!("{} left. {rest}", credits(purse - cost))
    };
    let mut notes = Vec::new();
    if !all {
        let against = match &rival {
            Some(rival) if [ATT, DEF, POW, STA].contains(&chosen) => format!(" Here against {}.", rival.name),
            _ => String::new(),
        };
        notes.push(format!("{}{against}", MEANINGS[chosen]));
    }
    notes.push(if all && short && held != 0 {
        format!("{held} of {} capped. Need {} to start.", attempted * men.len(), credits(required))
    } else if men.len() == 1 && squad[men[0]].own.is_some() {
        star.into()
    } else if !one && (short || held != 0) {
        format!("Need {} to start. Only gains cost money.", credits(required))
    } else {
        format!("Team limit now {limit}.")
    });
    let table = CompareTable {
        title: if all { format!("{name}: all eight") } else { format!("{name}: {}", FIGURES[chosen]) },
        sub,
        price: if attempted == 0 { format!("Need {}", credits(required)) } else { format!("Costs {}", credits(cost)) },
        purse: format!("Bank {}", credits(purse)),
        short,
        layout: "one",
        heads: if rows.is_empty() { Vec::new() } else { vec!["Now".into(), "After".into()] },
        rows,
        verdict,
        tone: if short || full { -1 } else { 1 },
        notes,
    };
    Some(Compare { kind: "gym", table })
}

#[test]
fn team_all_needs_speed_first_even_when_some_players_are_capped() {
    let mut ram = [0; WHO_KIND as usize + 2];
    ram[WHO_KIND as usize + 1] = 2;
    let mut squad = vec![Man { name: String::new(), figures: vec![100; 8], own: None }; 12];
    for man in &mut squad[..4] {
        man.figures[3] = 130;
    }
    let preview = |bank, order: &[usize]| {
        gym_preview(&ram, squad.clone(), [5, 10, 10, 15, 10, 10, 15, 15], order, bank).unwrap().table
    };
    let blocked = preview(120, &ALL_ORDER);
    assert_eq!(blocked.price, "Need 180");
    assert_eq!(blocked.verdict, "60 short for Speed.");
    assert!(blocked.rows.iter().all(|row| row.cells[0].dir == 0));

    let partial = preview(180, &ALL_ORDER);
    assert_eq!(partial.price, "Costs 120");
    assert_eq!(partial.verdict, "60 left. Stops before Stamina.");
    assert_eq!(partial.rows[0].label, "Aggression");
    assert_eq!(partial.rows[0].cells[0].dir, 0);
    assert_eq!(partial.rows[3].cells[0].dir, 1);
    assert_eq!(preview(180, &[3]).sub, "6 2/3 pts per 10 spent");
}

pub fn market_compare(ram: &[u8], rom: &[u8]) -> Option<Compare> {
    if ram.u16(WHO_KIND) != 3 || ram.u16(FOR_SALE) == 0 {
        return None;
    }
    let squad = read_squad(ram, rom, SQUAD_ROM)?;
    let market = read_market(ram, rom);
    let star = market.get(ram.u16(WHO) as usize).filter(|s| s.here)?;
    let line = GROUPS[..3].get(star.group as usize)?;
    let column = ram.u16(COLUMN);
    if column >= 3 || star.man.figures.iter().any(|&f| f < 100) {
        return None;
    }
    let slot = (ram.u16(ROW) * 3 + column) as usize;
    let mine = squad.get(slot)?;
    let price = prices(rom);
    let incoming = worth(&star.man, &price, ram);
    let outgoing = worth(mine, &price, ram);
    let cost = incoming - outgoing;
    let purse = read_money(ram).bank;
    let group = slot / 3;
    let fits = group == 3 || group as i32 == star.group;
    // The US transfer action values both records at $6472, checks the difference against the
    // bank and the slot against the player's line, then debits it at $6542 before replacing him.
    // Until the trade button and the committed slot agree with the preview, keep it an estimate.
    let key = ram.address(KEY);
    let selected = rom.get(0x183..0x18e)? == b"T-69026 -00"
        && ram.u16(TRADE_SLOT) as usize == slot
        && key > 0
        && key as usize + 12 <= rom.len()
        && rom.address(key + 8) == 0x64d8;
    let short = fits && cost >= 0 && cost > purse;
    let better = star.man.figures.iter().zip(&mine.figures).filter(|(a, b)| a > b).count();
    let (price, verdict) = if !fits {
        (String::new(), format!("{} cannot play here.", star.man.name))
    } else if cost < 0 {
        ("Cost unknown".into(), format!("{} is worth more. No balance estimate.", mine.name))
    } else {
        let label = if selected { "Fee" } else { "Est. cost" };
        let balance = match (selected, short) {
            (true, true) => format!("{} short.", credits(cost - purse)),
            (true, false) => format!("Bank after trade {}.", credits(purse - cost)),
            (false, true) => format!("About {} short.", credits(cost - purse)),
            (false, false) => format!("Projected balance {}.", credits(purse - cost)),
        };
        (format!("{label} {}", credits(cost)), balance)
    };
    let mut rows = vec![row("Worth", vec![cell(credits(outgoing), credits(incoming), 0)])];
    rows.extend((0..8).map(|i| figure(FIGURES[i], mine.figures[i], star.man.figures[i])));
    let table = CompareTable {
        title: PLACES[slot].into(),
        sub: format!("{line} or bench only"),
        price,
        purse: format!("Bank now {}", credits(purse)),
        short,
        layout: "one",
        heads: vec![format!("Out {}", mine.name), format!("In {}", star.man.name)],
        rows,
        verdict,
        tone: if !fits || short { -1 } else { 0 },
        notes: vec![
            format!("If you trade, {} leaves for good.", mine.name),
            format!("{better} of 8 ratings higher. {} cannot train beyond these ratings.", star.man.name),
        ],
    };
    Some(Compare { kind: "market", table })
}
