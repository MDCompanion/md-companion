// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read from work RAM.

use crate::facts::{
    fighter_of, foes, in_hand, on_ground, scene, taken, to_next_life, Find, Foe, Weapon, BAR, CHOICE, COUNT, PLAYERS, STREET,
};
use crate::wideview::{P2_LIVES, TWO_PLAYERS};
use shared::streetpages::{Beside, MostSeen, Status};
use shared::{Bytes, View};

const GONE: i32 = 0xffff;

pub struct Side {
    /// 0 or 1.
    pub player: usize,
    pub fighter: usize,
    pub weapon: Option<Weapon>,
}
say::fields!(Side { player, fighter, weapon });

pub struct Street {
    pub foes: Vec<Foe>,
    pub sides: Vec<Side>,
    pub ground: Vec<Find>,
    /// The player asked how a guardian is beaten, and what is hidden.
    pub help: bool,
}
say::fields!(Street { foes, sides, ground, help });

pub struct Seen {
    pub status: Option<Status>,
    /// The fighters under the players' marks while they choose.
    pub choosing: Option<Vec<usize>>,
    pub street: Option<Street>,
}
say::fields!(Seen { status, choosing, street });

#[derive(Default)]
pub struct Reader {
    pub help: bool,
    pub(crate) most: MostSeen<String>,
    pub(crate) beside: Beside,
    /// The frame of the last look; 0 before the first and after a loaded state or a step back.
    pub(crate) looked: u64,
    /// By place: the start of the foe listed there is seen. Its record was free at an earlier look since the last break,
    /// and whoever took it has not left the list since.
    pub(crate) newcomer: [bool; COUNT as usize],
    /// By place: listed at the last look.
    pub(crate) listed: [bool; COUNT as usize],
}

impl Reader {
    pub(crate) fn forget(&mut self) {
        self.most.forget();
        self.looked = 0;
    }
}

fn status(ram: &[u8]) -> Option<Status> {
    let (lives, health) = (ram.u16(0xef82), ram.u16(0xef80));
    let alone = ram.u16(TWO_PLAYERS) == 0 && ram.u16(P2_LIVES) == GONE;
    (alone && lives != GONE && health != 0).then(|| Status {
        lives: lives + 1,
        health,
        score: format!("{:x}", ram.u32(0xef96) >> 8).parse().unwrap_or(0),
        next: Some(to_next_life(ram, PLAYERS[0]).map_or("No more".into(), |missing| format!("{missing} points"))),
        special: Some("8 HP normally".into()),
    })
}

fn sides(ram: &[u8]) -> Vec<Side> {
    let there = |(_, base): &(usize, i32)| ram.u16(*base) != 0 && ram.u16(base + 0x82) != GONE;
    let side = |(player, base)| Side { player, fighter: fighter_of(ram, base), weapon: in_hand(ram, base) };
    PLAYERS.into_iter().enumerate().filter(there).map(side).collect()
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, _rom: &[u8], ram: &[u8], frame: u64) -> Seen {
        let scene = scene(ram);
        let mut foes = if scene == STREET { foes(ram, &self.beside) } else { Vec::new() };
        self.most.look(frame);
        // A break as `MostSeen` takes it: looks are four frames apart.
        if self.looked == 0 || frame <= self.looked || frame - self.looked > 4 {
            self.newcomer = Default::default();
            self.listed = Default::default();
        }
        self.looked = frame;
        if scene == STREET {
            for slot in 0..COUNT {
                let n = slot as usize;
                let listed = foes.iter().any(|f| f.slot == n);
                if !taken(ram, slot) {
                    self.newcomer[n] = true;
                } else if self.listed[n] && !listed {
                    self.newcomer[n] = false;
                }
                self.listed[n] = listed;
            }
        }
        for foe in &mut foes {
            foe.full = self.most.saw(foe.slot as i32, foe.who.clone(), foe.left, BAR);
            foe.unseen = !self.newcomer[foe.slot];
        }
        let sides = if scene == STREET { sides(ram) } else { Vec::new() };
        let players = if ram.u16(TWO_PLAYERS) != 0 { 2 } else { 1 };
        Seen {
            status: status(ram),
            choosing: (scene == CHOICE).then(|| PLAYERS[..players].iter().map(|&base| fighter_of(ram, base)).collect()),
            street: (!sides.is_empty()).then(|| Street { foes, sides, ground: on_ground(ram), help: self.help }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_foe_already_there_after_a_break_is_marked_unseen_and_a_newcomer_is_not() {
        let mut ram = vec![0; 0x10000];
        let put = |ram: &mut [u8], at: usize, value: u16| ram[at..][..2].copy_from_slice(&value.to_be_bytes());
        put(&mut ram, 0xfc02, STREET as u16);
        put(&mut ram, PLAYERS[0] as usize, 1);
        // Made-up foes of kind 4, "A", in the first two places.
        let foe = |ram: &mut [u8], slot: usize, strength: u16| {
            let base = 0xf100 + slot * 0x100;
            put(ram, base, 1);
            put(ram, base + 0x0c, 8);
            put(ram, base + 0x80, strength);
            ram[base + 0x78..][..8].copy_from_slice(b"A       ");
        };
        let mut reader = Reader::default();
        let see = |reader: &mut Reader, ram: &[u8], frame| {
            let street = reader.read(&[], ram, frame).street.unwrap();
            street.foes.iter().map(|f| (f.left, f.full, f.unseen)).collect::<Vec<_>>()
        };
        foe(&mut ram, 0, 40);
        assert_eq!(see(&mut reader, &ram, 3), [(40, 40, true)]);
        foe(&mut ram, 1, 60);
        assert_eq!(see(&mut reader, &ram, 7), [(40, 40, true), (60, 60, false)]);
        foe(&mut ram, 0, 30);
        assert_eq!(see(&mut reader, &ram, 11), [(30, 40, true), (60, 60, false)]);
        reader.forget();
        // Out of the picture or back in it: only where it stands changes.
        let stand = |ram: &mut [u8], slot: usize, x: u16| put(ram, 0xf120 + slot * 0x100, x);
        const OUT: u16 = 1000;
        stand(&mut ram, 1, OUT);
        assert_eq!(see(&mut reader, &ram, 15), [(30, 30, true)]);
        // The second was there, out of sight, at the first look; the third takes a free record there.
        stand(&mut ram, 1, 0);
        foe(&mut ram, 2, 50);
        stand(&mut ram, 2, OUT);
        assert_eq!(see(&mut reader, &ram, 19), [(30, 30, true), (60, 60, true)]);
        stand(&mut ram, 2, 0);
        assert_eq!(see(&mut reader, &ram, 23), [(30, 30, true), (60, 60, true), (50, 50, false)]);
        // Gone from the list and back, wounded: no full bar.
        stand(&mut ram, 2, OUT);
        assert_eq!(see(&mut reader, &ram, 27), [(30, 30, true), (60, 60, true)]);
        stand(&mut ram, 2, 0);
        foe(&mut ram, 2, 20);
        assert_eq!(see(&mut reader, &ram, 31), [(30, 30, true), (60, 60, true), (20, 20, true)]);
    }
}
