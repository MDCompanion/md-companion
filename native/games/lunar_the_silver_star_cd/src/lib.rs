// SPDX-License-Identifier: GPL-3.0-only
//! Lunar: The Silver Star (Sega CD, US). Compare the party's reserves on the field.

pub mod added;
mod look;

use mdengine::renderer::Renderer;
use mdpages::ui::{Look, Page};
use mdpages::{Act, Bytes, Console, Entry, Game, Kept, Room, Style};
use shared::facts::{self, Table};
use shared::pages::{Follows, Pages, Squares, THEME};
use shared::{Module, View};
use std::collections::BTreeMap;

pub const DISC_MARK: &str = "FEFECA8CA5E6C2BF269067F1F9A23ADC63AFF71A";

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "cd-6725b5b7",
        title: "Lunar: The Silver Star",
        six_button: false,
        speed_steps: false,
        tall_table: false,
        button_names: Table(&[("A", "Talk, search or confirm"), ("B", "Cancel"), ("C", "Open the field menu")]),
        touch_names: Table(&[]),
        right_stick: Table(&[]),
        title_buttons: &[],
        buttons_help: Some("<b>Start</b> begins the game at the title screen. In the equipment menu, <b>C</b> changes to another character."),
        pad: Table(&[]),
        keys: Table(&[]),
        settings: Table(&[]),
        save: None,
        no_save: false,
        eeprom: None,
    },
    cartridges: &[],
    tweaks: &[],
    picture: || Box::new(Renderer::new()),
    view: || Box::new(Party::default()),
    pages: Some(&Pages {
        rows: &[THEME],
        squares: Squares { left: false, top: false },
        open: |with| {
            let look = with.disc.and_then(look::from_disc);
            with.show(Party { look, ..Party::default() })
        },
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

/// The spells that the field menu lets a member cast ($3EC4), with their names and costs: the number under which the game
/// keeps each, which finds its name in the first table that $FF8116 leads to and its cost in the third.
const FIELD_SPELLS: [(u8, &str, i32); 10] = [
    (18, "Healing", 2),
    (24, "Tranquility", 15),
    (37, "Power Litany", 4),
    (46, "Little Litany", 5),
    (48, "Charm Defense", 5),
    (50, "Rest Litany", 10),
    (52, "Healing Litany", 15),
    (53, "Althena Litany", 30),
    (63, "Psychotron", 10),
    (90, "Calm Litany", 9),
];

/// What the game's Status screen says of a member ($2E54), and which of `FIELD_SPELLS` they know.
#[derive(Default, PartialEq)]
struct Skills {
    level: u8,
    agility: u8,
    attacks: u8,
    moves: u8,
    experience: u32,
    /// A bit for each of `FIELD_SPELLS`, the lowest the first.
    knows: u16,
}

impl Skills {
    /// `at` is the member's record. Its last 24 bytes before the level are the known spells ($3DFE).
    fn read(ram: &[u8], at: usize) -> Self {
        let known = &ram[at + 0x18..at + 0x30];
        Skills {
            level: ram.u8(at + 0x31) as u8,
            agility: ram.u8(at + 0x0a) as u8,
            attacks: ram.u8(at + 0x0d) as u8,
            moves: ram.u8(at + 0x0c) as u8,
            experience: ram.u32(at + 0x32),
            knows: FIELD_SPELLS.iter().enumerate().map(|(n, spell)| u16::from(known.contains(&spell.0)) << n).sum(),
        }
    }
}

/// The game's table of things, which it keeps in the CD's Word RAM.
struct Things<'a> {
    names: &'a [u8],
    records: &'a [u8],
}

/// What the game knows of one thing ($16D2, $1964, $19B8).
#[derive(Clone, Copy)]
struct Thing {
    /// The place it is worn in; 0 for what cannot be worn. 2 is the weapon.
    place: i32,
    /// A thrown or shot weapon counts alone, without the member's own strength.
    alone: bool,
    /// A bit for each kind of member that cannot wear it.
    barred: i32,
    strength: i32,
}

const WEAPON: i32 = 2;

impl<'a> Things<'a> {
    /// None while the table is not where $FF8116 says, or is not this one.
    fn read(ram: &[u8], word: &'a [u8]) -> Option<Self> {
        let table = word.get(ram.address(0x8116).checked_sub(0x200000)?..)?.get(..0x1200)?;
        let whole = [8, 0x3ce, 0x9d6, 0xcae].iter().enumerate().all(|(n, &at)| table.u16(2 * n) == at);
        (whole && table.u16(0xcae) == 8).then(|| Things { names: &table[0x3ce..0x9d6], records: &table[0xcb0..] })
    }

    fn thing(&self, id: u8) -> Thing {
        let at = usize::from(id) * 8;
        Thing {
            place: if id == 0 { 0 } else { self.records.u8(at + 2) & 0x3e },
            alone: self.records.u8(at + 3) & 7 >= 2,
            barred: self.records.u16(at + 4),
            strength: self.records.u8(at + 7),
        }
    }

    /// "Long sword" for the game's "LONG SWORD".
    fn name(&self, id: u8) -> Option<String> {
        let name = self.names.split(|&b| b == 0).nth(id.into())?;
        let good = !name.is_empty() && name.iter().all(|&b| b == b' ' || b.is_ascii_graphic());
        good.then(|| name.iter().enumerate().map(|(n, b)| char::from(if n == 0 { *b } else { b.to_ascii_lowercase() })).collect())
    }
}

/// Attack and defence as the Status screen has them, and what in the party's bag would raise them.
#[derive(Default, PartialEq)]
struct Gear {
    attack: i32,
    defence: i32,
    better: Vec<String>,
}

/// `own` are the member's attack and defence without things, with what a spell adds or takes.
fn figures(worn: &[Thing], own: [i32; 2]) -> [i32; 2] {
    let attack = match worn.iter().find(|t| t.place & WEAPON != 0) {
        Some(weapon) if weapon.alone => weapon.strength,
        weapon => own[0] + weapon.map_or(0, |w| w.strength),
    };
    let rest = worn.iter().filter(|t| t.place != 0 && t.place & WEAPON == 0);
    [attack.max(0), (own[1] + rest.map(|t| t.strength).sum::<i32>()).max(0)]
}

/// What is worn with a new thing instead of all that it shares a place with: the big swords take the shield's place too.
/// $16D2 swaps only like for like, and $1A8C counts the first weapon alone, so the player may have to take one off.
fn with(worn: &[Thing], new: Thing) -> Vec<Thing> {
    worn.iter().copied().filter(|t| t.place & new.place == 0).chain([new]).collect()
}

/// What a member wears, and their attack and defence without it. `at` is their record.
fn dressed(ram: &[u8], things: &Things, at: usize, actor: usize) -> (Vec<Thing>, [i32; 2]) {
    let worn = ram[at + 0x10..at + 0x18].iter().map(|&id| things.thing(id)).collect();
    (worn, [0, 1].map(|n| ram.u8(at + 8 + n) + i32::from(ram[actor + 0x3b + n] as i8)))
}

fn can_wear(ram: &[u8], thing: Thing, actor: usize) -> bool {
    thing.place != 0 && thing.barred >> (ram[actor + 4] & 15) & 1 == 0
}

/// "attack 45 → 60, defence 30 → 25"; empty when neither changes.
fn changes(now: [i32; 2], then: [i32; 2]) -> String {
    let changed = [("attack", 0), ("defence", 1)].into_iter().filter(|&(_, n)| then[n] != now[n]);
    changed.map(|(what, n)| format!("{what} {} → {}", now[n], then[n])).collect::<Vec<_>>().join(", ")
}

impl Gear {
    fn read(ram: &[u8], things: &Things, at: usize, actor: usize) -> Self {
        let (worn, own) = dressed(ram, things, at, actor);
        let now = figures(&worn, own);
        let mut best: BTreeMap<i32, (i32, String)> = BTreeMap::new();
        for &id in &ram[0xe5c0..0xe5e0] {
            let thing = things.thing(id);
            if !can_wear(ram, thing, actor) {
                continue;
            }
            let then = figures(&with(&worn, thing), own);
            let n = usize::from(thing.place & WEAPON == 0);
            if then[n] > now[n] && best.get(&thing.place).is_none_or(|b| then[n] > b.0) {
                if let Some(name) = things.name(id) {
                    best.insert(thing.place, (then[n], format!("{name}: {}", changes(now, then))));
                }
            }
        }
        Gear { attack: now[0], defence: now[1], better: best.into_values().map(|(_, line)| line).collect() }
    }
}

#[derive(PartialEq)]
struct Member {
    skills: Skills,
    /// None while the game's table of things cannot be read.
    gear: Option<Gear>,
    name: [u8; 8],
    hp: i32,
    max_hp: i32,
    mp: i32,
    max_mp: i32,
    selected: bool,
}

impl Member {
    /// The names and costs of the field spells known; none for a member who is down.
    fn known_spells(&self) -> impl Iterator<Item = (&'static str, i32)> + '_ {
        let spells = FIELD_SPELLS.iter().enumerate().filter(move |(n, _)| self.hp > 0 && self.skills.knows >> n & 1 != 0);
        spells.map(|(_, &(_, name, cost))| (name, cost))
    }

    /// Those that the field menu would let them cast now, and how often in a row.
    fn field_spells(&self) -> Vec<String> {
        let ready = self.known_spells().filter(|spell| spell.1 <= self.mp);
        ready.map(|(name, cost)| format!("{name} {cost} MP ×{}", self.mp / cost)).collect()
    }

    /// Those that they have too little MP for, and how much is missing.
    fn short_spells(&self) -> Vec<String> {
        let short = self.known_spells().filter(|spell| spell.1 > self.mp);
        short.map(|(name, cost)| format!("{name} {} short", cost - self.mp)).collect()
    }

    fn spell_budget(&self, cost: u16, refill: i32) -> Option<(&'static str, String)> {
        if cost == 0 || self.hp == 0 || self.max_mp == 0 {
            return None;
        }
        let cost = i32::from(cost);
        if cost > self.max_mp {
            return Some(("missing", format!("Even at full MP: {} short", cost - self.max_mp)));
        }
        let casts = self.mp / cost;
        if refill > 0 {
            let gain = refill.min(self.max_mp - self.mp);
            let after = (self.mp + gain) / cost;
            let mut line = format!("Casts {casts} → {after}, +{gain} MP");
            if refill > gain {
                line.push_str(&format!(", {} over cap", refill - gain));
            }
            // The smallest refill for one more cast, only when it fits under the maximum.
            let next = (casts + 1) * cost;
            if next <= self.max_mp {
                let least = next - self.mp;
                if refill == least {
                    line.push_str(", the least for one more");
                } else {
                    line.push_str(&format!(", {least} MP is enough for one more"));
                }
            }
            Some(("note", line))
        } else if casts == 0 {
            Some(("missing", format!("{} MP short", cost - self.mp)))
        } else {
            let unit = if casts == 1 { "cast" } else { "casts" };
            Some(("note", format!("{casts} {unit}, {} MP after one", self.mp - cost)))
        }
    }
}

// The status screen at $FF2CF2 calls $FF26BA. Its full names are zero-terminated
// and indexed by the actor's character number. Reject unfamiliar formatting.
fn name(ram: &[u8], id: usize) -> Option<[u8; 8]> {
    let label = ram[0x7cff..0x7d40].split_inclusive(|&b| b == 0).nth(id)?.strip_suffix(&[0])?;
    let end = label.iter().rposition(|&b| b != b' ')? + 1;
    let label = &label[..end];
    if label.len() > 8 || !label.iter().all(u8::is_ascii_graphic) {
        return None;
    }
    let mut out = [b' '; 8];
    out[..label.len()].copy_from_slice(label);
    Some(out)
}

type Rows = [Option<Member>; 8];

fn party(ram: &[u8], word: &[u8]) -> Option<Rows> {
    // Field setup installs this table at $FF5C14. Actors can persist during
    // scripted scenes, so also require the field or party selection loop.
    if ram.len() != 0x10000 || ram.address(0xb4f6) != 0xff7744 {
        return None;
    }
    // $FF55CC restores the field stack. While walking the call at $FF55DC
    // waits for the next update. The party menu branches out of $FF5694
    // via $FF2EF8 and moves the actors into rows at $FF310E.
    let sp = ram.address(0xe6fc).checked_sub(0xff0000)?;
    if !(8..=0xfffc).contains(&sp) || sp & 1 != 0 {
        return None;
    }
    let count = usize::from(ram[0xe5ee]);
    if !(1..=8).contains(&count) {
        return None;
    }
    let mut selected = match ram.address(sp - 4) {
        0xff55e0 => None,
        0xff5690 if ram.address(sp - 8) == 0xff2f02 && ram.address(0xb4fa) == 0xff7764 => {
            let slot = ram.u16(0xca4c) as usize;
            if slot >= count {
                return None;
            }
            Some(slot)
        }
        _ => return None,
    };

    // A cursor can change before the old portrait slides back. Only the
    // highlight depends on that animation. Keep requiring the proper menu,
    // all row heights and a matching roster before showing any figures.
    if let Some(chosen) = selected {
        for slot in 0..count {
            let actor = 0xa3f2 + slot * 0x40;
            let x = ram.u16(actor + 0x20);
            if !(0xa0..=0xa8).contains(&x) || ram.u16(actor + 0x22) != 0x90 + 0x18 * slot as i32 {
                return None;
            }
            if x != (if chosen == slot { 0xa8 } else { 0xa0 }) {
                selected = None;
            }
        }
    }
    members(ram, word, count, selected)
}

fn members(ram: &[u8], word: &[u8], count: usize, selected: Option<usize>) -> Option<Rows> {
    // $FF5BBC clears eight actor slots, then copies the joined list in order.
    // $FF17C8 follows +5 to the status record. Negative IDs use another bank.
    let mut rows: Rows = Default::default();
    let mut seen = [false; 9];
    let things = Things::read(ram, word);
    for (slot, row) in rows.iter_mut().enumerate().take(count) {
        let actor = 0xa3f2 + slot * 0x40;
        let id = usize::from(ram[0xe5ef + slot]);
        if id >= seen.len() || seen[id] || ram[actor] & 1 == 0 || usize::from(ram[actor + 5]) != id {
            return None;
        }
        seen[id] = true;
        let chosen = selected == Some(slot);
        // The game displays a different summary for character zero ($FF307E).
        if id == 0 {
            continue;
        }
        // $FF309C and $FF30C4 display the pairs. $FF3F26 and $FF3F12 cap
        // restoration at the second word of each pair. $FF2906 spends MP.
        let at = 0xe300 + id * 0x40;
        let hp = ram.u16(at);
        let max_hp = ram.u16(at + 2);
        let mp = ram.u16(at + 4);
        let max_mp = ram.u16(at + 6);
        if !(1..=999).contains(&max_hp) || hp > max_hp || max_mp > 999 || mp > max_mp {
            return None;
        }
        *row = Some(Member {
            skills: Skills::read(ram, at),
            gear: things.as_ref().map(|things| Gear::read(ram, things, at, actor)),
            name: name(ram, id)?,
            hp,
            max_hp,
            mp,
            max_mp,
            selected: chosen,
        });
    }
    rows.iter().any(Option::is_some).then_some(rows)
}

/// The thing under the cursor in a shop's list, and what it would do for each member.
#[derive(PartialEq)]
struct Offer {
    name: String,
    /// A member's name, the words, and how good it is: above 0 better, below worse or no use.
    lines: Vec<([u8; 8], String, i32)>,
}

/// None but while the player goes through what a shop sells and points at something to wear.
fn offer(ram: &[u8], word: &[u8]) -> Option<Offer> {
    if ram.len() != 0x10000 {
        return None;
    }
    // While the list waits for a button, the ways back from $FF32B2, $FF3248 and $FF318A lie side by side on the stack,
    // some way under where the field left it. Every other call that $FF314E makes writes over the last of them.
    let sp = ram.address(0xe6fc).checked_sub(0xff0000)?;
    if !(0x400..=0xfffc).contains(&sp) || sp & 1 != 0 {
        return None;
    }
    let waits = |at: usize| [0xff32b6, 0xff324a, 0xff318c].iter().enumerate().all(|(n, &way)| ram.address(at + 4 * n) == way);
    if !(sp - 0x200..sp - 8).step_by(2).any(waits) {
        return None;
    }
    // $FF3208 takes the thing from the list at $FFCD2A. On leaving, $FF31FA puts back what stood there before the shop.
    let place = ram.u16(0xca4c) as usize;
    let id = ram.u16(0xcd30);
    let list = ram.address(0xcd2a);
    let bank = if list >= 0xff0000 { &ram[list - 0xff0000..] } else { word.get(list.checked_sub(0x200000)?..)? };
    if id == 0 || place >= 32 || bank.u8(place) != id {
        return None;
    }
    let things = Things::read(ram, word)?;
    let id = u8::try_from(id).ok()?;
    let thing = things.thing(id);
    let count = usize::from(ram[0xe5ee]);
    if thing.place == 0 || !(1..=8).contains(&count) {
        return None;
    }
    let lines = members(ram, word, count, None)?.into_iter().enumerate().filter_map(|(slot, member)| {
        let name = member?.name;
        let actor = 0xa3f2 + slot * 0x40;
        let at = 0xe300 + usize::from(ram[actor + 5]) * 0x40;
        let (worn, own) = dressed(ram, &things, at, actor);
        let now = figures(&worn, own);
        let then = figures(&with(&worn, thing), own);
        let n = usize::from(thing.place & WEAPON == 0);
        let (words, good) = match changes(now, then) {
            _ if !can_wear(ram, thing, actor) => ("Cannot use it".into(), -1),
            _ if ram[at + 0x10..at + 0x18].contains(&id) => ("Wears one now".into(), 0),
            same if same.is_empty() => ("No change".into(), 0),
            changed => (changed, (then[n] - now[n]).signum()),
        };
        Some((name, words, good))
    });
    Some(Offer { name: things.name(id)?, lines: lines.collect() })
}

#[derive(Default)]
struct Party {
    offer: Option<Offer>,
    rows: Option<Rows>,
    changed: bool,
    cost: u16,
    refill: i32,
    heal: i32,
    look: Option<Look>,
}

impl Party {
    fn clear_spell(&mut self) {
        self.cost = 0;
        self.refill = 0;
    }
}

#[derive(Clone, Debug, PartialEq)]
enum Pick {
    Cost(i16),
    Refill(i32),
    NoRefill,
    Heal(i32),
    CloseHeal,
    Clear,
}

fn amount_steps(p: &mut Page<'_, Act<Pick>>, action: fn(i32) -> Pick) {
    for (step, label) in [(-10, "−10"), (-1, "−1"), (1, "+1"), (10, "+10"), (50, "+50")] {
        p.button(&[], Act::Do(action(step)), |p| p.text(label));
    }
}

fn gauge(p: &mut Page<'_, Act<Pick>>, value: i32, maximum: i32, kind: &'static str) {
    if maximum <= 0 { return; }
    let fraction = value as f32 / maximum as f32;
    let colour = if kind == "MP" { [124, 190, 250, 255] }
        else if value * 4 <= maximum { [255, 137, 116, 255] }
        else { [123, 222, 173, 255] };
    p.drawing(&["gauge"], move |pen| {
        if value > 0 {
            pen.fill(0.0, 0.0, pen.width * fraction, pen.height, colour);
        }
    });
}

impl View for Party {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}

impl Follows for Party {}

impl Game for Party {
    type Ask = Pick;

    const STYLE: Style = Style {
        sheets: &["
            .party { height: 100%; overflow-y: auto; font-size: calc(var(--mm) * 4.5); line-height: 1.3; }
            .party .member { padding: 0.3em 0; border-top: 1px solid #46536b; }
            .party b { font-weight: bold; color: #f6d690; }
            .party .figures { display: flex; flex-wrap: wrap; gap: 0 1em; }
            .party .missing { color: #ffb8a4; }
            .party .better { color: #9df0bd; }
            .party .note { color: #ace3ff; margin-bottom: 0.3em; }
            .party .gauge { width: 100%; height: calc(var(--mm) * 1.6); margin: .15em 0; background: #2a314c; }
            .party .tools { display: flex; flex-wrap: wrap; align-items: center; gap: .3em; }
            .party button { color: #f3f6ff; border: 2px solid #63799c; border-radius: .3em; background: #1b2a48; padding: 0 .45em; min-height: calc(var(--mm) * 10); min-width: calc(var(--mm) * 11); }
        "],
        letters: [5.0, 6.0],
        look: &["
            .look .party { color: var(--gs-text); font-size: var(--gs-body); line-height: 1.8; padding-right: calc(var(--mm) * 2); }
            .look .party b { font-weight: normal; color: var(--gs-text); }
            .look .party .member { border-color: var(--gs-bronze); }
            .look .party .member b { font-size: var(--gs-head); }
            .look .party .member b.chosen { display: inline-block; background: var(--gs-red); }
            .look .party .note { color: var(--gs-text); }
            .look .party .gauge { height: calc(var(--mm) * 1.6 + 4px); background: var(--gs-back); border: 2px solid var(--gs-text); }
            .look .party .tools { margin-bottom: .3em; }
            .look .party button { background: var(--gs-back); color: var(--gs-text); border: 3px solid var(--gs-bronze); border-radius: 0; white-space: normal; }
        "],
    };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> mdpages::Now {
        use mdpages::Now;

        let Some(rows) = &self.rows else { return Now::Unknown };
        if key == "heal" && self.cost == 0 && self.heal > 0 {
            return Now::Chosen(format!("+{} HP", self.heal));
        }
        if self.heal != 0 || self.cost == 0 || !rows.iter().flatten().any(|m| m.max_mp > 0) {
            return Now::Unknown;
        }
        match key {
            "cost" => Now::Chosen(format!("{} MP", self.cost)),
            "refill" if self.refill > 0 => Now::Chosen(format!("+{} MP", self.refill)),
            "refill" => Now::Chosen("No refill".into()),
            _ => Now::Unknown,
        }
    }

    fn after_frame(&mut self, console: &Console, _kept: &mut Kept) {
        if console.frame % 30 == 0 && self.look.as_mut().is_some_and(|own| look::from_window(own, console.vdp)) {
            self.changed = true;
        }
        let rows = if mdpages::console::is_dark(console.vdp) { None } else { party(console.ram, console.more) };
        let offer = if rows.is_some() || mdpages::console::is_dark(console.vdp) { None } else { offer(console.ram, console.more) };
        if self.offer != offer {
            self.offer = offer;
            self.changed = true;
        }
        if self.rows != rows {
            if rows.as_ref().is_some_and(|r| r.iter().flatten().all(|m| m.max_mp == 0)) {
                self.clear_spell();
            }
            self.rows = rows;
            self.changed = true;
        }
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.changed |= self.rows.take().is_some() | self.offer.take().is_some();
        self.clear_spell();
        self.heal = 0;
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("party", "Party")]
    }

    fn page<'a>(&'a self, _id: &str, _room: Room<'a>, p: &mut Page<'a, Act<Pick>>) {
        p.el("div", &["party"], |p| {
            let Some(rows) = &self.rows else {
                if let Some(offer) = &self.offer {
                    p.say("b", &[], &offer.name);
                    for (name, words, good) in &offer.lines {
                        p.el("div", &["member"], |p| {
                            p.say("b", &[], std::str::from_utf8(name).unwrap_or_default().trim());
                            p.say("div", &[["missing", "", "better"][(good + 1) as usize]], words);
                        });
                    }
                    return;
                }
                p.say("div", &[], "Check the party while walking, choosing a character in the field menu or looking through a shop.");
                return;
            };
            let members = rows.iter().flatten();
            let missing: i32 = members.clone().map(|m| m.max_hp - m.hp).sum();
            let down = members.clone().filter(|m| m.hp == 0).count();
            if missing > 0 || down > 0 {
                p.say("div", &["note"], &format!("Party: {missing} HP missing, {down} down"));
            }
            let magic = members.clone().any(|m| m.max_mp > 0);
            if self.cost == 0 {
                p.el("div", &["tools"], |p| {
                    if self.heal == 0 {
                        p.button(&[], Act::Do(Pick::Heal(1)), |p| p.text("Compare healing"));
                        if magic {
                            p.button(&[], Act::Do(Pick::Cost(1)), |p| p.text("Plan a spell"));
                        }
                    } else {
                        p.say("b", &[], &format!("Add {} HP", self.heal));
                        amount_steps(p, Pick::Heal);
                        p.button(&[], Act::Do(Pick::CloseHeal), |p| p.text("Close"));
                    }
                });
                if self.heal > 0 {
                    p.say("div", &["note"], "What if each received that much? Set your own amount. No item is used.");
                }
            }
            if magic && self.cost > 0 {
                p.el("div", &["tools"], |p| {
                    p.say("b", &[], &format!("Cost: {} MP", self.cost));
                    for (step, label) in [(-5, "−5"), (-1, "−1"), (1, "+1"), (5, "+5")] {
                        p.button(&[], Act::Do(Pick::Cost(step)), |p| p.text(label));
                    }
                    p.button(&[], Act::Do(Pick::Clear), |p| p.text("Close"));
                });
                p.el("div", &["tools"], |p| {
                    if self.refill == 0 {
                        p.button(&[], Act::Do(Pick::Refill(1)), |p| p.text("Try an MP refill"));
                    } else {
                        p.say("b", &[], &format!("What if +{} MP?", self.refill));
                        amount_steps(p, Pick::Refill);
                        p.button(&[], Act::Do(Pick::NoRefill), |p| p.text("No refill"));
                    }
                });
                p.say("div", &["note"], "Set the cost shown in the game. Counts assume the spell is known. No item is used.");
            }
            // Show the highlighted row first even when the roster exceeds
            // the page height. Numbers retain the actual menu positions.
            let rows = rows.iter().enumerate().filter_map(|(i, row)| Some((i + 1, row.as_ref()?)));
            for (slot, m) in rows.clone().filter(|(_, m)| m.selected).chain(rows.filter(|(_, m)| !m.selected)) {
                p.el("div", &["member"], |p| {
                    let name = std::str::from_utf8(&m.name).unwrap_or_default().trim();
                    let mark = if m.selected { ", selected" } else { "" };
                    let class: &[&str] = if m.selected { &["chosen"] } else { &[] };
                    p.say("b", class, &format!("{slot}. {name}{mark}"));
                    p.el("div", &["figures"], |p| {
                        p.say("span", &[], &format!("HP {}/{}", m.hp, m.max_hp));
                        if m.max_mp > 0 {
                            p.say("span", &[], &format!("MP {}/{}", m.mp, m.max_mp));
                        }
                        if m.hp == 0 {
                            p.say("span", &["missing"], "Down");
                        } else if m.hp < m.max_hp {
                            p.say("span", &["missing"], &format!("{} HP missing", m.max_hp - m.hp));
                        }
                        if m.max_mp > m.mp {
                            p.say("span", &[], &format!("{} MP missing", m.max_mp - m.mp));
                        }
                    });
                    gauge(p, m.hp, m.max_hp, "HP");
                    gauge(p, m.mp, m.max_mp, "MP");
                    let s = &m.skills;
                    if s.level > 0 {
                        p.el("div", &["figures"], |p| {
                            p.say("span", &[], &format!("Level {}", s.level));
                            p.say("span", &[], &format!("Agility {}", s.agility));
                            p.say("span", &[], &format!("Attacks {}", s.attacks));
                            p.say("span", &[], &format!("Moves {}", s.moves));
                            p.say("span", &[], &format!("Experience {}", s.experience));
                        });
                    }
                    if let Some(gear) = &m.gear {
                        p.el("div", &["figures"], |p| {
                            p.say("span", &[], &format!("Attack {}", gear.attack));
                            p.say("span", &[], &format!("Defence {}", gear.defence));
                        });
                        for line in &gear.better {
                            p.say("div", &["note"], &format!("In the bag: {line}"));
                        }
                    }
                    let ready = m.field_spells();
                    if !ready.is_empty() {
                        p.say("div", &["note"], &format!("Can cast here: {}", ready.join(", ")));
                    }
                    let short = m.short_spells();
                    if !short.is_empty() {
                        p.say("div", &["missing"], &format!("Not enough MP: {}", short.join(", ")));
                    }
                    if self.heal > 0 && m.hp > 0 {
                        let gain = self.heal.min(m.max_hp - m.hp);
                        let excess = self.heal - gain;
                        let limit = if excess > 0 { format!(", {excess} over cap") } else { String::new() };
                        p.say("div", &["note"], &format!("+{gain} → {}/{} HP{limit}", m.hp + gain, m.max_hp));
                    }
                    if let Some((style, line)) = m.spell_budget(self.cost, self.refill) {
                        p.say("div", &[style], &line);
                    }
                });
            }
        });
    }

    fn ask(&mut self, ask: Pick, _kept: &mut Kept) -> Option<&'static str> {
        let rows = self.rows.as_ref()?;
        match ask {
            Pick::Clear => self.clear_spell(),
            Pick::Cost(step) if self.heal == 0 && rows.iter().flatten().any(|m| m.max_mp > 0) => {
                self.cost = (self.cost as i16 + step).clamp(1, 999) as u16;
            }
            Pick::Refill(step) if self.cost > 0 => self.refill = (self.refill + step).clamp(1, 999),
            Pick::NoRefill => self.refill = 0,
            Pick::CloseHeal => self.heal = 0,
            Pick::Heal(step) if self.cost == 0 => self.heal = (self.heal + step).clamp(1, 999),
            _ => return None,
        }
        self.changed = true;
        None
    }
}

#[test]
fn refill_counts_only_whole_casts_within_the_cap() {
    let mut m = Member { skills: Skills::default(), gear: None, name: [b' '; 8], hp: 1, max_hp: 1, mp: 4, max_mp: 14, selected: false };
    assert_eq!(m.spell_budget(5, 20).unwrap().1, "Casts 0 → 2, +10 MP, 10 over cap, 1 MP is enough for one more");
    assert_eq!(m.spell_budget(5, 1).unwrap().1, "Casts 0 → 1, +1 MP, the least for one more");
    assert_eq!(m.spell_budget(14, 10).unwrap().1, "Casts 0 → 1, +10 MP, the least for one more");
    assert_eq!(m.spell_budget(7, 1).unwrap().1, "Casts 0 → 0, +1 MP, 3 MP is enough for one more");
    assert_eq!(m.spell_budget(15, 20).unwrap().1, "Even at full MP: 1 short");
    assert!(m.spell_budget(0, 1).is_none());
    m.mp = 14;
    assert_eq!(m.spell_budget(5, 20).unwrap().1, "Casts 2 → 2, +0 MP, 20 over cap");
    m.hp = 0;
    assert!(m.spell_budget(5, 1).is_none());
}

#[test]
fn known_spells_say_what_mp_they_lack() {
    let skills = Skills { knows: 0b100_0001, ..Skills::default() };
    let mut m = Member { skills, gear: None, name: [b' '; 8], hp: 1, max_hp: 1, mp: 12, max_mp: 20, selected: false };
    assert_eq!((m.field_spells(), m.short_spells()), (vec!["Healing 2 MP ×6".into()], vec!["Healing Litany 3 short".into()]));
    m.hp = 0;
    assert!(m.field_spells().is_empty() && m.short_spells().is_empty());
}

#[test]
fn a_thing_takes_the_places_it_needs() {
    let thing = |place, strength, alone| Thing { place, alone, barred: 0, strength };
    let worn = [thing(2, 15, false), thing(8, 13, false), thing(0, 0, false)];
    assert_eq!(figures(&worn, [10, 5]), [25, 18]);
    // A sword for a sword, a bow without the member's own strength, and a shield beside what is worn.
    assert_eq!(figures(&with(&worn, thing(2, 45, false)), [10, 5]), [55, 18]);
    assert_eq!(figures(&with(&worn, thing(2, 35, true)), [10, 5]), [35, 18]);
    let shield = with(&worn, thing(4, 5, false));
    assert_eq!(figures(&shield, [10, 5]), [25, 23]);
    // A big sword costs the shield.
    assert_eq!(figures(&with(&shield, thing(6, 100, false)), [10, 5]), [110, 18]);
}

#[test]
fn tall_letters_get_air_between_lines() {
    // Text of one size is ten of the font's dots high, and these letters fill up to sixteen.
    let rule = Party::STYLE.look[0].lines().find(|l| l.contains(".look .party {")).unwrap();
    let times: f32 = rule.split("line-height: ").nth(1).unwrap().split(';').next().unwrap().parse().unwrap();
    assert!(times * 10.0 >= 16.0 + 2.0);
}
