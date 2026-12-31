// SPDX-License-Identifier: GPL-3.0-only
//! The PAL target picker. Show the game's highlighted squares and selectable centres
//! separately from the area around the cursor. Nothing here predicts a hit.

use super::{Act, Member, Page, Pick};
use mdpages::{ui::Pen, Bytes};

type Square = (i32, i32);

fn distance(a: Square, b: Square) -> i32 {
    (a.0 - b.0).abs() + (a.1 - b.1).abs()
}

fn index((x, y): Square) -> Option<usize> {
    ((0..32).contains(&x) && (0..32).contains(&y)).then_some((y * 32 + x) as usize)
}

fn position(ram: &[u8], slot: usize) -> Square {
    let at = 0xb0a0 + 56 * slot;
    (ram.u8(at + 0x2e), ram.u8(at + 0x2f))
}

// The same sprite bounds and occupancy check used for an allied target.
pub(super) fn on_field(ram: &[u8], id: usize) -> bool {
    ram[0xab68 + id] < 32
        && index(position(ram, id)).is_some_and(|key| ram[0x5c00 + key] as usize == id)
}

#[derive(PartialEq)]
pub(crate) struct Preview {
    pub(super) actor: Member,
    ally: Option<Member>,
    hp: i32,
    max_hp: i32,
    from: Square,
    aim: Square,
    radius: i32,
    range: [bool; 49],
    choices: [Option<Square>; 25],
    wounds: Option<Wounds>,
}

#[derive(Default, PartialEq)]
struct Wounds {
    hurt: u32,
    missing: i32,
}

// The bit positions follow the target list, never names or sprite numbers.
fn wounds(choices: &[Option<Square>], aim: Square, radius: i32,
          mut deficit: impl FnMut(usize) -> Option<i32>) -> Option<Wounds> {
    let mut group = Wounds::default();
    let mut inside = 0;
    for (i, point) in choices.iter().enumerate() {
        if distance((*point)?, aim) > radius { continue; }
        inside += 1;
        let missing = deficit(i)?;
        if missing > 0 {
            group.hurt |= 1 << i;
            group.missing += missing;
        }
    }
    (inside > 1).then_some(group)
}

#[test]
fn count_only_checked_dots_inside_the_area() {
    let dots = [Some((2, 2)), Some((2, 1)), Some((3, 2)), Some((3, 3))];
    let group = wounds(&dots, (2, 2), 1, |i| [Some(3), Some(0), Some(5), None][i]).unwrap();
    assert_eq!((group.hurt, group.missing), (0b101, 8));
    assert!(wounds(&dots, (2, 2), 2, |i| [Some(3), Some(0), Some(5), None][i]).is_none());
}

pub(super) fn read(ram: &[u8], actor: usize, deployed: u32) -> Option<Preview> {
    // $221C30 starts range highlighting. $2220F4 and $211696 open the target's
    // status window in the second slot. Wait for it to settle and drop it on close.
    let window = ram.u16(0xa99a) as usize;
    if ram[0xdef4] != 5 || ram[0xa9b5] != 1 || window >= 8 {
        return None;
    }
    let at = 0xa47a + window * 16;
    let entry = &ram[at..at + 16];
    if entry.u16(4) != 0x1605 || entry[7] != 22 {
        return None;
    }
    super::window_tiles(ram, entry)?;
    // $2221EE places the cursor. $223350 clears the attack radius and $223478
    // loads the spell's. Omit self-centred and exceptional effects ($209D1A..$209D9A).
    let from = position(ram, actor);
    let aim = (ram.u8(0xa9b2), ram.u8(0xa9b3));
    let radius = ram.u8(0xa9b0);
    let count = ram.u16(0xae86) as usize;
    if index(from).is_none() || !(1..=3).contains(&distance(from, aim)) || radius > 2
        || !(1..=25).contains(&count)
        || (radius > 0 && matches!(ram[0xae79], 0x19 | 0x1d | 0x2a | 0x5e | 0xc1))
    {
        return None;
    }
    let member = Member::read(ram, actor, true)?;
    if member.hp == 0 {
        return None;
    }
    // $209C02 collects living centres from the occupancy grid. $222074 uses this
    // list to cycle the cursor. Never count a highlighted empty square as a choice.
    let target = ram[0x5c00 + index(aim)?];
    let mut choices = [None; 25];
    let mut picked = None;
    for i in 0..count {
        let id = ram[0xae9c + i];
        let slot = match id {
            0..=31 if deployed & (0x8000_0000u32 >> id) != 0 => id as usize,
            0x80..=0x93 => (id - 0x60) as usize,
            _ => return None,
        };
        let point = position(ram, slot);
        let key = index(point)?;
        if (id ^ target) & 0x80 != 0 || ram[0x5c00 + key] != id || ram[0x5800 + key] != 0 || distance(from, point) > 3
            || ram.u16(0xb0a0 + 56 * slot + 14) == 0 || choices[..i].contains(&Some(point))
        {
            return None;
        }
        if id == target && point == aim && ram[0xa428] < 32 && ram[0xab68 + slot] == ram[0xa428] {
            picked = Some(slot);
        }
        choices[i] = Some(point);
    }
    let slot = picked?;
    let at = 0xb0a0 + 56 * slot;
    let hp = ram.u16(at + 14);
    let max_hp = ram.u16(at + 12);
    if hp > max_hp {
        return None;
    }
    let ally = if slot < 32 { Some(Member::read(ram, slot, false)?) } else { None };
    // $2098F6 marks the two grids. $221BE0 uses the second to paint the field.
    let range = std::array::from_fn(|i| {
        let p = (from.0 + (i % 7) as i32 - 3, from.1 + (i / 7) as i32 - 3);
        index(p).is_some_and(|key| ram[0x5800 + key] == 0)
    });
    let wounds = if ally.is_some() && radius > 0 {
        wounds(&choices[..count], aim, radius, |i| {
            let id = ram[0xae9c + i] as usize;
            let m = Member::read(ram, id, false)?;
            Some(m.max_hp - m.hp)
        })
    } else { None };
    Some(Preview { actor: member, ally, hp, max_hp, from, aim, radius, range, choices, wounds })
}

impl Preview {
    // Compare the same set the cursor can cycle through, never the full
    // occupancy grid. Units outside that set may still be in the area.
    fn dots(&self, centre: Square) -> usize {
        self.choices.iter().flatten().filter(|&&at| distance(at, centre) <= self.radius).count()
    }

    fn diagram(&self, pen: &mut Pen, better: Option<usize>) {
        let (ax, ay) = self.aim;
        let r = self.radius;
        let left = (self.from.0 - 3).min(ax - r).max(0);
        let top = (self.from.1 - 3).min(ay - r).max(0);
        let right = (self.from.0 + 3).max(ax + r).min(31);
        let bottom = (self.from.1 + 3).max(ay + r).min(31);
        let cols = (right - left + 1) as f32;
        let rows = (bottom - top + 1) as f32;
        let side = (pen.width / cols).min(pen.height / rows).floor();
        if side < 4.0 {
            return;
        }
        for y in top..=bottom {
            for x in left..=right {
                let px = (pen.width - cols * side) * 0.5 + (x - left) as f32 * side;
                let py = (pen.height - rows * side) * 0.5 + (y - top) as f32 * side;
                let dx = x - self.from.0 + 3;
                let dy = y - self.from.1 + 3;
                let marked = (0..7).contains(&dx) && (0..7).contains(&dy) && self.range[(dy * 7 + dx) as usize];
                let colour = if marked { [34, 97, 156, 255] } else { [28, 43, 61, 255] };
                pen.fill(px, py, side - 1.0, side - 1.0, colour);
                if distance((x, y), self.aim) <= r {
                    pen.edge(px, py, side - 1.0, side - 1.0, side * 0.08, [255, 199, 93, 255]);
                }
                let cx = px + side * 0.5;
                let cy = py + side * 0.5;
                if (x, y) == self.from {
                    pen.fill(cx - side * 0.26, cy - side * 0.26, side * 0.52, side * 0.52, [66, 210, 151, 255]);
                }
                if let Some(i) = self.choices.iter().position(|&point| point == Some((x, y))) {
                    if self.wounds.as_ref().is_some_and(|w| w.hurt & (1 << i) != 0) {
                        let pink = [255, 166, 193, 255];
                        pen.fill(cx - side * 0.19, cy - side * 0.06, side * 0.38, side * 0.12, pink);
                        pen.fill(cx - side * 0.06, cy - side * 0.19, side * 0.12, side * 0.38, pink);
                    } else {
                        pen.circle(cx, cy, side * 0.12, 0.0, [255; 4]);
                    }
                    if better.is_some_and(|count| self.dots((x, y)) == count) {
                        pen.edge(px + side * 0.18, py + side * 0.18, side * 0.64, side * 0.64,
                            side * 0.07, [128, 245, 255, 255]);
                    }
                }
                if (x, y) == self.aim {
                    pen.circle(cx, cy, side * 0.3, side * 0.06, [255; 4]);
                }
            }
        }
    }

    pub(super) fn draw<'a>(&'a self, p: &mut Page<'a, Act<Pick>>) {
        let target = self.ally.as_ref().map_or("Foe", Member::name);
        let steps = distance(self.from, self.aim);
        let unit = if steps == 1 { "square" } else { "squares" };
        p.say("b", &[], &format!("Target · {target} · HP {}/{}", self.hp, self.max_hp));
        if self.ally.is_some() {
            let missing = self.max_hp - self.hp;
            if missing == 0 {
                p.say("div", &["gain"], "Full HP");
            } else {
                p.say("div", &["far"], &format!("{missing} HP missing"));
            }
        }
        let area = ["Centre only", "Centre and four neighbours", "Up to two steps from centre"][self.radius as usize];
        p.say("div", &[], &format!("{steps} {unit} to centre · {area}"));
        let mut better = None;
        if self.radius > 0 && self.choices[1].is_some() {
            let here = self.dots(self.aim);
            let most = self.choices.iter().flatten().map(|&at| self.dots(at)).max().unwrap_or(here);
            if most > here {
                better = Some(most);
                p.say("div", &[], &format!("Choices in area · {here} here · {most} at cyan boxes"));
            } else {
                p.say("div", &[], &format!("Choices in area · {here} here · no larger group"));
            }
            if let Some(group) = &self.wounds {
                if group.hurt == 0 {
                    p.say("div", &["gain"], "Selectable allies in area · full HP");
                } else {
                    p.say("div", &["far"], &format!("Pink + · {} hurt · {} HP missing in total", group.hurt.count_ones(), group.missing));
                }
            }
            p.say("div", &["tip"], "Selectable centres only. Actual hits can differ.");
        }
        p.drawing(&["reach"], move |pen| self.diagram(pen, better));
        let mp = if self.actor.max_mp > 0 { format!(" · {} MP", self.actor.mp) } else { String::new() };
        p.say("div", &["gain"], &format!("Acting ally · {}{mp} · green square", self.actor.name()));
        p.say("div", &["tip"], "Blue marks reach. Dots are choices. The ring marks your target.");
        p.say("div", &[], "Gold outlines the cursor area. Preview unverified.");
    }
}
