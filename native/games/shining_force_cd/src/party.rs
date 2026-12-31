// SPDX-License-Identifier: GPL-3.0-only
//! The deployed party and the shop's recipient list. Addresses are for the European disc.

mod reach;
mod shop;

use super::{Act, Page, Pick};
use mdpages::Bytes;

#[derive(Clone, Copy, PartialEq)]
pub(super) struct Member {
    name: [u8; 10],
    marked: bool,
    level: u8,
    hp: i32,
    max_hp: i32,
    mp: u8,
    max_mp: u8,
    attack: u8,
    defence: u8,
}

impl Member {
    fn read(ram: &[u8], id: usize, marked: bool) -> Option<Self> {
        // $20932C locates a record. $2087AE..$20881E set the bounds on level, HP and MP.
        let at = 0xb0a0 + 56 * id;
        let m = Self {
            name: ram[at..at + 10].try_into().ok()?,
            marked,
            level: ram[at + 11],
            hp: ram.u16(at + 14),
            max_hp: ram.u16(at + 12),
            mp: ram[at + 17],
            max_mp: ram[at + 16],
            // $22628E uses these same two status figures for attacker and defender.
            attack: ram[at + 19],
            defence: ram[at + 21],
        };
        let name = m.name();
        if name.is_empty() || !name.bytes().all(|c| (32..127).contains(&c))
            || !(1..=200).contains(&m.level) || !(1..=200).contains(&m.max_hp)
            || m.hp > m.max_hp || m.max_mp > 200 || m.mp > m.max_mp
        {
            return None;
        }
        Some(m)
    }

    fn name(&self) -> &str {
        std::str::from_utf8(&self.name).unwrap_or_default().trim_end_matches('\0').trim()
    }
}

#[derive(PartialEq)]
pub(super) enum Party {
    Battle([Option<Member>; 12]),
    Field([Option<Member>; 12]),
    Target(reach::Preview),
    Shop(shop::Shop),
}

impl Party {
    /// Use only the ally already matched to the command actor or target window.
    /// Never substitute the highlighted recipient's MP.
    pub(super) fn budget(&self) -> Option<(&str, u8)> {
        let m = match self {
            Self::Battle(rows) => rows.iter().flatten().find(|m| m.marked)?,
            Self::Target(view) => &view.actor,
            Self::Field(_) | Self::Shop(_) => return None,
        };
        (m.hp > 0 && m.max_mp > 0).then(|| (m.name(), m.mp))
    }
}

// $2040CE allocates tile buffers, $2042FC moves windows and $204202 closes them.
// A slot can still have the right dimensions while its window is changing.
fn window_tiles<'a>(ram: &'a [u8], entry: &[u8]) -> Option<&'a [u8]> {
    if entry.u16(6) != entry.u16(10) || entry[12] != entry[13] {
        return None;
    }
    let at = entry.address(0).checked_sub(0xff0000)?;
    let end = at + 2 * entry[4] as usize * entry[5] as usize;
    if at < 0xe800 || at % 2 != 0 || end > ram.address(0xa476).checked_sub(0xff0000)? {
        return None;
    }
    ram.get(at..end)
}

fn acting_ally(ram: &[u8]) -> Option<usize> {
    // $22288C reads a pair in the turn queue. $2231BC sets the command actor.
    let turn = ram[0xbcec] as usize;
    if turn >= 128 || turn % 2 != 0 {
        return None;
    }
    let id = ram[0xbc6c + turn] as usize;
    (id < 32 && id == ram.u16(0xabb2) as usize).then_some(id)
}

pub(super) fn read(ram: &[u8]) -> Option<Party> {
    if ram.len() != 0x10000 {
        return None;
    }
    if let Some(shop) = shop::read(ram) {
        return Some(Party::Shop(shop));
    }
    // $2079C0 clears the battle marker before camp and $2079D4 sets it on battle entry.
    // $222D8A suspends the field for the attack scene.
    if ram[0xabd8] != 0xff || ram[0xabc1] != 0 {
        return None;
    }
    // $20954C builds the list in ID order from joined and deployed bits, high bit first.
    let selected = ram.u32(0xbc24) & ram.u32(0xbc28);
    let count = ram.u16(0xae88) as usize;
    let mut party = [None; 12];
    if count == 0 || count > party.len() || count != selected.count_ones() as usize {
        return None;
    }
    // The sprite follows the target during aiming and the actor while moving.
    let actor = acting_ally(ram);
    if let Some(id) = actor {
        if selected & (0x8000_0000u32 >> id) == 0 {
            return None;
        }
        if let Some(preview) = reach::read(ram, id, selected) {
            return Some(Party::Target(preview));
        }
    }
    let sprite = ram[0xa428];
    let actor = actor.filter(|&id| sprite < 32 && sprite == ram[0xab68 + id]);
    let mut slot = 0;
    for id in 0..32 {
        if selected & (0x8000_0000u32 >> id) == 0 {
            continue;
        }
        if ram[0xaecc + slot] as usize != id {
            return None;
        }
        if let Some(actor) = actor {
            let member = Member::read(ram, id, id == actor)?;
            if member.marked && member.hp == 0 {
                return None;
            }
            party[slot] = Some(member);
        } else if reach::on_field(ram, id) {
            // No matched command. Show only living allies on their own squares.
            party[slot] = Member::read(ram, id, false).filter(|m| m.hp > 0);
        }
        slot += 1;
    }
    if actor.is_some() {
        Some(Party::Battle(party))
    } else {
        party.iter().any(Option::is_some).then_some(Party::Field(party))
    }
}

pub(super) fn draw<'a>(party: Option<&'a Party>, p: &mut Page<'a, Act<Pick>>) {
    let party = match party {
        Some(Party::Battle(party)) => party,
        Some(Party::Field(rows)) => {
            p.el("div", &["field"], |p| {
                p.say("b", &[], "On the field");
                for m in rows.iter().flatten() {
                    p.el("div", &["level"], |p| {
                        p.say("b", &[], m.name());
                        let colour = if m.hp < m.max_hp { "far" } else { "" };
                        p.say("span", &[colour], &format!("HP {}/{}", m.hp, m.max_hp));
                    });
                }
                p.say("div", &["tip"], "Move an ally for stats. Aim to see targets. Compare gear in shops.");
            });
            return;
        }
        Some(Party::Target(preview)) => return preview.draw(p),
        Some(Party::Shop(shop)) => return shop.draw(p),
        None => {
            p.say("div", &[], "Check here when moving an ally, aiming an attack or spell, or comparing equipment in the shop.");
            return;
        }
    };
    let deployed = party.iter().flatten().count();
    let living = party.iter().flatten().filter(|m| m.hp > 0);
    let hurt = living.clone().filter(|m| m.hp < m.max_hp);
    p.say("div", &["tip"], &format!("{deployed} deployed · {} hurt · {} down",
        hurt.clone().count(), deployed - living.count()));
    // Compare fractions by cross multiplication. Include all tied allies.
    if let Some(low) = hurt.clone().min_by(|a, b| (a.hp * b.max_hp).cmp(&(b.hp * a.max_hp))) {
        for m in hurt.filter(|m| m.hp * low.max_hp == low.hp * m.max_hp) {
            p.say("div", &["far"], &format!("Lowest HP % · {} · {}/{} HP", m.name(), m.hp, m.max_hp));
        }
    }
    // The ally whose turn it is comes first, so that a long list never hides them.
    let all = || party.iter().flatten();
    for m in all().filter(|m| m.marked).chain(all().filter(|m| !m.marked)) {
        p.el("div", &["level"], |p| {
            let now = if m.marked { "Now · " } else { "" };
            p.say("b", &[], &format!("{now}{} · Lv {}", m.name(), m.level));
            p.say("span", &[], &format!("HP {}/{}", m.hp, m.max_hp));
            if m.max_mp > 0 {
                p.say("span", &[], &format!("MP {}/{}", m.mp, m.max_mp));
            }
            if m.hp > 0 && m.hp < m.max_hp {
                p.say("span", &["far"], &format!("{} HP missing", m.max_hp - m.hp));
            }
            p.say("span", &[], &format!("ATK {} · DEF {}", m.attack, m.defence));
        });
    }
}
