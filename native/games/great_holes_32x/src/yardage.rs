// SPDX-License-Identifier: GPL-3.0-only
use mdengine::renderer::{name_table_a, name_table_b};
use mdpages::console::is_dark;
use mdpages::ui::Page;
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::Bytes;

#[derive(Clone, Copy, PartialEq)]
struct Shot {
    club: [u8; 7],
    chip: bool,
    range: i32,
    remaining: i32,
}

// $5B32 prints three digits. $5B62 blanks leading zeroes before $5964
// writes the letters to the 64-cell-wide Mega Drive plane.
fn yards(value: i32) -> [u8; 6] {
    let digit = |place: i32| b'0' + ((value / place) % 10) as u8;
    [if value < 100 { b' ' } else { digit(100) }, digit(10), digit(1), b' ', b'Y', b'D']
}

fn shot(c: &Console) -> Option<Shot> {
    let (r, v) = (c.ram, c.vdp);
    if r.len() != 0x10000
        || is_dark(v)
        || !v.h40()
        || v.reg[16] & 3 != 1
        || (name_table_a(v) != 0xc000 && name_table_b(v) != 0xc000)
    {
        return None;
    }
    // The selection loops at $C28 and $2452A clear both swing flags.
    // $24E5A starts the swing, and $25026 resets the meter for a new shot.
    if r.u8(0x6d9) != 0
        || r.u8(0x6db) != 0
        || r.u16(0x619e) != 0
        || r.u16(0x81c) != 0
        || r.u8(0x64a5) != 0
    {
        return None;
    }

    // $FE72 selects the bag slot for this kind of shot. $FEF2 looks up
    // the club in that slot before indexing the corresponding range table.
    let mode = r.u16(0x580);
    let slot = r.u16(0x582);
    if mode > 1 || slot >= 13 || slot != r.u16(0x584 + 2 * mode) {
        return None;
    }
    let id = r.u8(0x6465 + slot);
    if id >= 20 {
        return None;
    }
    let table = if mode == 0 { 0x10262 } else { 0x1028c };
    let range = c.rom.u16(table + 2 * id);
    let inches = r.u16(0x588);
    // $FA08 rounds up to whole yards from 900 inches. $FF2E uses
    // feet for club ranges below 25 yards. Never mix display units.
    if !(900..=32767).contains(&inches) || !(25..=999).contains(&range) {
        return None;
    }
    let remaining = (inches + 35) / 36;

    // A menu or a redraw can leave the last shot in RAM. Require both
    // numbers, their units and both labels in the same frame ($F920).
    let matches = |row: i32, col: i32, text: &[u8]| {
        let start = 0xc000 + 2 * (row * 64 + col);
        text.iter().enumerate().all(|(i, &ch)| {
            v.vram[..].u16(start + 2 * i as i32) == 0xe6cb + i32::from(ch)
        })
    };
    let label = 0x10400 + 5 * mode as usize;
    let name = 0x102c0 + 8 * id as usize;
    let club = c.rom.get(name..name + 7)?;
    if !matches(27, 16, &yards(remaining))
        || !matches(27, 31, &yards(range))
        || !matches(27, 26, c.rom.get(label..label + 4)?)
        || !matches(25, 31, club)
    {
        return None;
    }
    Some(Shot { club: club.try_into().ok()?, chip: mode == 1, range, remaining })
}

const STYLE: &str = "
.yardage { height: 100%; overflow-y: auto; font-size: calc(4.5 * var(--mm)); line-height: 1.25; color: #ecfff5; }
.yardage .row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 .5em; align-items: center; padding: .25em .45em; background: #153c34; }
.yardage b { font-size: calc(6 * var(--mm)); font-weight: bold; }
.yardage .gap { margin: .4em; color: #ffdc76; }
";

#[derive(Default)]
pub struct Card {
    current: Option<Shot>,
    changed: bool,
}

impl shared::pages::Follows for Card {}

impl Game for Card {
    type Ask = ();
    const STYLE: Style = Style { sheets: &[STYLE], letters: [4.5, 6.0], look: &[] };

    fn after_frame(&mut self, c: &Console, _: &mut Kept) {
        let next = shot(c);
        self.changed |= next != self.current;
        self.current = next;
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("yardage", "Yardage")]
    }

    fn page<'a>(&'a self, _: &str, _: Room<'a>, p: &mut Page<'a, Act<()>>) {
        p.el("div", &["yardage"], |p| {
            let Some(s) = self.current else {
                p.text("Compare club ranges while aiming, when both distances are in yards.");
                return;
            };
            let club = mdpages::sentence::case(String::from_utf8_lossy(&s.club).trim());
            let kind = if s.chip { "Chip" } else { "Full shot" };
            p.el("div", &["row"], |p| {
                p.say("span", &[], kind);
                p.say("b", &[], &club);
            });
            for (label, value) in [("Distance left", s.remaining), ("Club range", s.range)] {
                p.el("div", &["row"], |p| {
                    p.say("span", &[], label);
                    p.say("b", &[], &format!("{value} yd"));
                });
            }
            let difference = s.range - s.remaining;
            let comparison = match difference.cmp(&0) {
                std::cmp::Ordering::Less => format!("Range is {} yd shorter", -difference),
                std::cmp::Ordering::Equal => "Distances match".to_owned(),
                std::cmp::Ordering::Greater => format!("Range is {difference} yd longer"),
            };
            p.say("div", &["gap"], &comparison);
        });
    }

    fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
        None
    }
}
