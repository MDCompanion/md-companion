// SPDX-License-Identifier: GPL-3.0-only
//! Read the game's own equipment trial while the shop asks who should receive the item.

use super::{Act, Member, Page, Pick};
use mdpages::Bytes;

#[derive(PartialEq)]
pub(crate) struct Shop {
    rows: [Option<Row>; 5],
    worn: [[u8; 16]; 4],
}

#[derive(Clone, Copy, PartialEq)]
struct Row {
    member: Member,
    held: usize,
    after: Option<(u8, u8)>,
}

// $21394E opens the roster and detail windows.
fn window(ram: &[u8], size: i32, pos: i32) -> Option<&[u8]> {
    let entry = ram[0xa47a..0xa4fa].chunks_exact(16).find(|w| {
        w.u32(0) != 0 && w.u16(4) == size && w.u16(6) == pos
    })?;
    super::window_tiles(ram, entry)
}

// $210128 maps the letters to tiles. Restrict names to the characters we can read.
fn letter(tile: i32) -> Option<u8> {
    match tile {
        0xc020..=0xc05f => Some(tile as u8),
        0xc080..=0xc09f => Some(tile as u8 - 0x20),
        _ => None,
    }
}

fn matches_name(tiles: &[u8], at: usize, member: &Member) -> bool {
    // A shorter name can match the start of the previous buyer's name during a redraw.
    let name = member.name().as_bytes();
    (0..7).all(|i| {
        let shown = letter(tiles.u16(at + 2 * i));
        match name.get(i) {
            Some(&c) => shown == Some(c),
            None => matches!(shown, None | Some(b' ')),
        }
    })
}

// $211BEC prints two digits, a blank for a leading zero and no number above 99.
fn number(tiles: &[u8], at: usize) -> Option<u8> {
    let tens = match tiles.u16(at) {
        0xc020 => 0,
        n @ 0xc030..=0xc039 => n - 0xc030,
        _ => return None,
    };
    let units = tiles.u16(at + 2) - 0xc030;
    (0..=9).contains(&units).then_some((10 * tens + units) as u8)
}

// $20902E temporarily equips the item, calculates both stats and restores the old loadout.
// $214082 prints each pair. Read both arrows and match both current figures before comparing.
fn comparison(tiles: &[u8], at: usize, member: Member) -> Option<(u8, u8)> {
    let after = |pos, now| {
        if tiles.u16(pos + 4) != 0xc0a0 || number(tiles, pos)? != now {
            return None;
        }
        number(tiles, pos + 6)
    };
    Some((after(at, member.attack)?, after(at + 18, member.defence)?))
}

// $21440C draws the marked member's inventory in the upper window. The second line
// starts one cell farther in. Read only labels carrying the game's equipped mark.
fn equipped(tiles: &[u8], slot: usize) -> Option<[u8; 16]> {
    let at = 0xc0 + 0x54 * slot;
    if tiles.u16(at - 2) != 0xc0b1 {
        return None;
    }
    let mut name = [b' '; 16];
    for i in 0..8 {
        name[i] = letter(tiles.u16(at + i * 2))?;
    }
    for i in 0..7 {
        name[9 + i] = letter(tiles.u16(at + 44 + i * 2))?;
    }
    Some(name)
}

pub(super) fn read(ram: &[u8]) -> Option<Shop> {
    // The ordinary and special purchases at $220132 and $220638 both pass the chosen
    // item to $2138AE. Exclude transfers, other list modes and moving windows.
    if ram[0xa9ae] != 1 || ram.u16(0xab64) != 2 || ram[0xa4fc] != 0
        || ram.u16(0xab62) >= 64 || ram.u16(0xab62) != ram.u16(0xb022)
    {
        return None;
    }
    let list = window(ram, 0x1d0d, 0x020e)?;
    let info = window(ram, 0x150d, 0x0a01)?;
    let joined = ram.u32(0xbc24);
    let total = ram.u16(0xab56) as usize;
    let first = ram.u16(0xab5e) as usize;
    let marked = ram.u16(0xab60) as usize;
    if total != joined.count_ones() as usize || total != ram.u16(0xae86) as usize
        || marked >= 5 || first + marked >= total
    {
        return None;
    }
    let mut shop = Shop { rows: [None; 5], worn: [[b' '; 16]; 4] };
    let mut seen = 0u32;
    for index in 0..total {
        let id = ram[0xaad6 + index] as usize;
        let bit = 0x8000_0000u32.checked_shr(id as u32)?;
        if joined & bit == 0 || seen & bit != 0 || ram[0xae9c + index] as usize != id {
            return None;
        }
        seen |= bit;
    }
    // $220184 copies the joined list. $213F08 draws up to five rows starting at the scroll offset.
    for row in 0..5.min(total - first) {
        let index = first + row;
        let id = ram[0xaad6 + index] as usize;
        let member = Member::read(ram, id, row == marked)?;
        let at = 0xb2 + 0x74 * row;
        if !matches_name(list, at, &member) || (member.marked && !matches_name(info, 0x2c, &member)) {
            return None;
        }
        // $208C88 counts occupied slots, $209088 checks the equip bit.
        let mut held = 0;
        for slot in 0..4 {
            let item = ram.u16(0xb0a0 + 56 * id + 0x20 + 2 * slot);
            if item & 0x7f != 0x7f {
                held += 1;
                if member.marked && item & 0x80 != 0 {
                    if let Some(name) = equipped(info, slot) {
                        shop.worn[slot] = name;
                    }
                }
            }
        }
        let after = comparison(list, at + 0x12, member);
        shop.rows[row] = Some(Row { member, held, after });
    }
    // The detail panel shows seven letters. Where two recipients could
    // match it, keep the numbered roster but do not attribute equipment.
    let duplicate = (0..total).any(|index| {
        index != first + marked && Member::read(ram, ram[0xaad6 + index] as usize, false)
            .is_none_or(|other| matches_name(info, 0x2c, &other))
    });
    if duplicate {
        shop.worn = [[b' '; 16]; 4];
    }
    Some(shop)
}

impl Shop {
    pub(super) fn draw<'a>(&'a self, p: &mut Page<'a, Act<Pick>>) {
        p.say("div", &["tip"], "Shop · Changes if equipped · Unverified");
        if self.rows.iter().flatten().any(|r| r.member.marked && r.held == 4) {
            let free: Vec<String> = self.rows.iter().flatten().enumerate()
                .filter(|(_, r)| r.held < 4)
                .map(|(i, r)| format!("{} {}", i + 1, r.member.name())).collect();
            if free.is_empty() {
                p.say("div", &["far"], "No free slots in the visible rows.");
            } else {
                p.say("div", &["gain"], &format!("Space in visible rows · {}", free.join(", ")));
            }
        }
        for (i, row) in self.rows.iter().flatten().enumerate() {
            let m = row.member;
            p.el("div", &["level"], |p| {
                let mark = if m.marked { "Selected · " } else { "" };
                p.say("b", &[], &format!("{mark}{} · {}", i + 1, m.name()));
                p.say("span", &[if row.held == 4 { "far" } else { "" }], &format!("{}/4 items", row.held));
                if let Some((attack, defence)) = row.after {
                    for (stat, now, next) in [("ATK", m.attack, attack), ("DEF", m.defence, defence)] {
                        let change = i32::from(next) - i32::from(now);
                        if change == 0 {
                            p.say("span", &[], &format!("{stat} {now} unchanged"));
                        } else {
                            let tone = if change > 0 { "gain" } else { "far" };
                            p.say("span", &[tone], &format!("{stat} {now} to {next} ({change:+})"));
                        }
                    }
                } else {
                    p.say("span", &[], "No figures to compare");
                }
            });
            if m.marked {
                for name in &self.worn {
                    let label = std::str::from_utf8(name).unwrap_or_default();
                    if !label.trim().is_empty() {
                        let words = label.split_whitespace().collect::<Vec<_>>().join(" ");
                        p.say("div", &[], &format!("Equipped · {words}"));
                    }
                }
            }
        }
    }
}
