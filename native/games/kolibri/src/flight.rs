// SPDX-License-Identifier: GPL-3.0-only
use mdpages::ui::{Own, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::{Bytes, View};

#[derive(Clone, Copy, PartialEq)]
pub struct Flight {
    health: i32,
    capacity: i32,
    level: i32,
}
mdpages::say::fields!(Flight { health, capacity, level });

pub struct Reader;

impl View for Reader {
    type Seen = Option<Flight>;

    fn read(&mut self, _: &[u8], ram: &[u8], _: u64) -> Self::Seen {
        // SH-2 SDRAM starts at $06000000. The title sequence clears bit 15
        // ($9526E), and recorded input takes another path at $747C4.
        // In phase 3 the loop at $93E0C dispatches the player's update.
        if ram.len() != 0x40000
            || ram.u32(0x3d8e8) & 0x8000 == 0
            || ram.u32(0x3bfe4) != 0
            || ram.u32(0x3bfec) != 3
            || !(1..=127).contains(&ram.u8(0x3c016))
        {
            return None;
        }
        // $941AE sets the player pointers. $ACC6E and $ACCB2 attach the
        // flight handler and the first bird's second record. Both can change
        // while the old health and weapon bytes are still in memory.
        const P1: i32 = 0x36d20;
        if ram.u32(0x3b828) != 0x06036d20
            || ram.u32(P1 + 0x0c) != 0x02092d60
            || ram.u32(P1 + 0x70) != 0x06036e40
        {
            return None;
        }
        // The refill at $93ACC caps health by the sign of the difficulty
        // byte, just as initialisation at $ACA60 does. A hit at $925C0
        // takes one point. Negative values have a separate meaning.
        let difficulty = ram.u8(0x3bfdc) as i8;
        let capacity = 4 + i32::from(difficulty.signum());
        let health = ram.u8(P1 + 0x6c);
        if !(1..=capacity).contains(&health) {
            return None;
        }
        // The low bit distinguishes the birds. $93746 dispatches 24 shots
        // in groups of three. $7C928 upgrades within a group and $925DC
        // drops one level on damage. Match the group written at $7C8D8.
        let weapon = ram.u8(P1 + 0x69);
        let shot = weapon >> 1;
        let flags = ram.u32(0x36e40 + 0x30);
        if weapon & 1 != 0 || shot >= 24 || flags & 0x1f != (shot / 3) as u32 {
            return None;
        }
        Some(Flight { health, capacity, level: shot % 3 + 1 })
    }
}

const STYLE: &str = "
.flight { height: 100%; overflow-y: auto; color: #edf9f5; font-size: calc(4.8 * var(--mm)); line-height: 1.25; }
.flight .label { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0 .4em; }
.flight b { font-size: calc(6 * var(--mm)); font-weight: bold; }
.flight .track { height: .85em; margin: .15em 0 .75em; background: #29384c; }
.flight .health { height: 100%; background: #61efbd; }
.flight .low { height: 100%; background: #ff816c; }
.flight .weapon { height: 100%; background: #ffd163; }
";

#[derive(Default)]
pub struct Panel {
    flight: Option<Flight>,
    changed: bool,
}

impl shared::pages::Follows for Panel {}

impl Game for Panel {
    type Ask = ();
    const STYLE: Style = Style { sheets: &[STYLE], letters: [4.8, 6.0], look: &[] };

    fn after_frame(&mut self, c: &Console, _: &mut Kept) {
        let next = Reader.read(c.rom, c.ram, c.frame);
        self.changed |= self.flight != next;
        self.flight = next;
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("flight", "Player 1")]
    }

    fn page<'a>(&'a self, _: &str, _: Room<'a>, p: &mut Page<'a, Act<()>>) {
        p.el("div", &["flight"], |p| {
            let Some(f) = self.flight else {
                p.text("Health and weapon level appear during flight.");
                return;
            };
            let health = if f.health == 1 { "low" } else { "health" };
            for (label, class, value, max) in [
                ("Health", health, f.health, f.capacity),
                ("Weapon level", "weapon", f.level, 3),
            ] {
                p.el("div", &["label"], |p| {
                    p.say("span", &[], label);
                    p.say("b", &[], &format!("{value} / {max}"));
                });
                p.el("div", &["track"], |p| {
                    let fill = Own::percent(100.0 * value as f32 / max as f32);
                    p.sized("div", &[class], fill, |_| {});
                });
            }
        });
    }

    fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
        None
    }
}
