// SPDX-License-Identifier: GPL-3.0-only
//! The hero's figures, kit and spells, and a word on the opening visit.

use crate::atlas::cave_name;
use crate::automap::{is_playing, MapView, FIRST_PERSON, LIGHT, STATE};
use crate::kit::*;
use crate::world::World;
use shared::Bytes;

/// Experience and what the next level asks for, 8 digits of coded decimal each.
const EXP: i32 = 0xc624;
const NEXT: i32 = 0xc628;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Equipment {
    pub name: String,
    pub worn: bool,
    pub cursed: bool,
}
say::fields!(Equipment { name, worn, cursed });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Party {
    pub on: bool,
    pub level: i32,
    pub hp: i32,
    pub max_hp: i32,
    pub mp: i32,
    pub max_mp: i32,
    pub str: i32,
    pub ac: i32,
    pub int: i32,
    pub dex: i32,
    pub luk: i32,
    pub kims: i64,
    pub exp: i64,
    /// The experience at which the next level comes.
    pub next: i64,
    pub poisoned: bool,
    pub sword: Option<String>,
    pub shield: Option<String>,
    pub armour: Option<String>,
    pub readied: Option<String>,
    pub items: Vec<String>,
    pub spells: Vec<String>,
    pub equipment: Vec<Equipment>,
}
say::fields!(Party {
    on, level, hp, max_hp, mp, max_mp, str, ac, int, dex, luk, kims, exp, next, poisoned, sword, shield, armour, readied, items,
    spells, equipment,
});

impl Party {
    pub fn read(ram: &[u8], world: &World) -> Party {
        if !is_playing(ram) {
            return Party::default();
        }
        let named = |names: &[String], word: i32| {
            let id = word & 0xff;
            names.get(id as usize).cloned().unwrap_or_else(|| format!("#{id}"))
        };
        let worn = |at: i32, names: &[String]| Some(ram.u16(at)).filter(|word| word & NONE == 0).map(|word| named(names, word));
        let held = |kind: usize, most: i32| (0..ram.u16(BAGS[kind]).min(most)).map(move |n| ram.u16(BAGS[kind] + 2 + n * 2));
        let equipment = |word| Equipment { name: named(&world.equipment, word), worn: word & WORN != 0, cursed: word & CURSED != 0 };
        Party {
            on: true,
            // It counts from 0 and is shown from 1.
            level: ram.u16(LEVEL) + 1,
            hp: ram.u16(HP),
            max_hp: ram.u16(MAX_HP),
            mp: ram.u16(MP),
            max_mp: ram.u16(MAX_MP),
            str: ram.u16(STR),
            ac: ram.u16(AC),
            int: ram.u16(INT),
            dex: ram.u16(DEX),
            luk: ram.u16(LUK),
            kims: kims(ram),
            exp: coded(ram.u32(EXP)),
            next: coded(ram.u32(NEXT)),
            poisoned: ram.u16(POISONED) != 0,
            sword: worn(ON[SWORD], &world.equipment),
            shield: worn(ON[SHIELD], &world.equipment),
            armour: worn(ON[ARMOUR], &world.equipment),
            readied: worn(READIED, &world.spells),
            items: held(GOODS, 10).map(|word| named(&world.items, word)).collect(),
            spells: held(BOOK, 15).map(|word| named(&world.spells, word)).collect(),
            equipment: held(KIT, 10).map(equipment).collect(),
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Travel {
    /// Empty while no game is under way.
    pub place: String,
    pub hint: String,
}
say::fields!(Travel { place, hint });

/// Set by the talk with the hero's father upstairs, by the old man in Peak Cave (tested at $7054), and by the man behind the
/// shop, who maps the sector with the road to Parma.
const FATHER: i32 = 0xc720;
const WISDOM: i32 = 0xc818;
const PARMA_ROAD: i32 = 0xc861;
/// The number of the map he is in.
const MAP: i32 = 0xc126;
const FATHERS_HOUSE: i32 = 0x28;
const FATHERS_ROOM: i32 = 0x2a;

impl Travel {
    pub fn read(ram: &[u8], map: &MapView, party: &Party) -> Travel {
        let state = ram.u16(STATE);
        let is_set = |at: i32| ram.u8(at) != 0;
        let in_fight = FIGHT.contains(&state);
        let outside = ram.u8(FIRST_PERSON) == 0xff;
        if !party.on || !in_fight && map.local.is_none() && !outside {
            return Travel::default();
        }
        let place = match (map.local, map.place) {
            _ if in_fight => "Battle".into(),
            (Some(name), _) => name.into(),
            (None, "cave") => cave_name(map.room.unwrap_or(-1)),
            (None, "overworld") if map.on => "Overworld".into(),
            _ => String::new(),
        };
        let hint = match map.local {
            _ if in_fight => "Tap C to strike.",
            Some(town) if !is_set(FATHER) => match ram.u16(MAP) {
                _ if town == "Wyclif" => "Visit Blade in the northwest house.",
                FATHERS_HOUSE => "Take the stairs in the northwest.",
                FATHERS_ROOM => "Face Blade by the bed and choose Talk.",
                _ => "",
            },
            Some("Wyclif") if is_set(WISDOM) && is_set(PARMA_ROAD) => "Follow the map north to Parma.",
            Some("Wyclif") if is_set(WISDOM) => "Talk to the man behind the equipment shop.",
            // The castle's gate.
            Some("Parma") if is_set(WISDOM) && map.hero.is_some_and(|h| (h.x, h.y) == (30, 38)) => "Visit the king in Parma Castle.",
            Some("Wyclif") if party.sword.is_none() && !party.equipment.is_empty() => "Check your equipment before leaving.",
            Some("Wyclif") if party.sword.is_none() => "Visit the equipment shop near the south gate.",
            _ if map.place == "cave" && outside => return Travel { place, hint: cave_hint(ram, map) },
            _ if state == 0x13 && party.sword.is_some() && is_set(FATHER) => match map.sector.map(|s| (s.x, s.y)) {
                Some((0, 5..=7) | (1, 4 | 5)) if is_set(WISDOM) && is_set(PARMA_ROAD) => "Follow the map north to Parma.",
                Some((0, 6..)) if is_set(WISDOM) => "Return to Wyclif for the Parma map.",
                Some((0, 6..)) => "Go south to Peak Cave.",
                _ => "",
            },
            _ => "",
        };
        Travel { place, hint: hint.into() }
    }
}

fn cave_hint(ram: &[u8], map: &MapView) -> String {
    let is_lit = ram.u8(LIGHT) != 0;
    if map.room != Some(0) || map.hero.is_none() {
        return if is_lit { "The cave is lit." } else { "Dark. Use a candle or lantern." }.into();
    }
    // Peak Cave.
    let goal = match () {
        _ if ram.u8(WISDOM) != 0 => "Return to Wyclif.",
        _ if map.revealed != 0 => "The old man is in the northwest.",
        _ => "Open the map chest, then choose Take.",
    };
    format!("{}{goal}", if is_lit { "" } else { "Dark. Use a candle or lantern. " })
}
