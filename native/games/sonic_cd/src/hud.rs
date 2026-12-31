// SPDX-License-Identifier: GPL-3.0-only
//! The display of an act: score, time, rings and lives. In widescreen it stands at the left edge of the wider picture.
// Sonic Retro's scddisasm (https://github.com/sonicretro/scddisasm), Level/_Objects: "HUD and Points" (Main, Mappings)
// and "Monitor and Time Post" (Main, Mappings); Level/Main for the slots and Level/Object Functions for the list's order.

use shared::chunked::listed;
use shared::Bytes;
use widescreen::{Machine, Place, Round, Sprite};

/// The first twenty sprites of an act, each with x, y, size and first tile: score and time, the lives, the rings.
const DISPLAY: [[i32; 4]; 20] = [
    [16, 8, 1, 0x568],
    [24, 8, 5, 0x56a],
    [40, 8, 1, 0x56e],
    [48, 8, 1, 0x570],
    [56, 8, 9, 0x583],
    [80, 8, 13, 0x589],
    [16, 24, 9, 0x572],
    [40, 24, 1, 0x570],
    [56, 24, 1, 0x591],
    [64, 24, 0, 0x580],
    [72, 24, 5, 0x593],
    [88, 24, 0, 0x581],
    [96, 24, 5, 0x597],
    [64, 40, 9, 0x59b],
    [16, 200, 5, 0x5a1],
    [32, 208, 0, 0x582],
    [40, 204, 1, 0x5a5],
    [16, 40, 1, 0x578],
    [24, 40, 9, 0x57a],
    [48, 40, 1, 0x568],
];
/// The word "rings" is the last three. It changes to the second palette and back while there are none.
const RINGS: usize = 17;
/// The sign of a time jump beside the lives, to the past or to the future. It comes later in the list, and blinks.
const SIGNS: [[i32; 4]; 2] = [[52, 202, 13, 0x5da], [52, 202, 13, 0x5e2]];
/// In front of the planes, in the first palette.
const FRONT: i32 = 0x8000;
const SECOND_PALETTE: i32 = 0x2000;

/// Moves the display to the left edge, when the player wants that and the whole of it is there: any other list stays as the
/// game has it.
pub fn move_display(m: &Machine, round: &mut Round) {
    round.sprites.fill(Place::Game);
    if !round.asked.displays_at_edges {
        return;
    }
    // By the part of the left margin that lies in the act. Near its start the rest is black, and no piece may stand there.
    let by = round.margins.left.min(m.ram.u16(0x1926));
    let list: [_; 20] = std::array::from_fn(|n| listed(m, n as i32));
    let rings = list[RINGS].0.attr & SECOND_PALETTE;
    let whole = DISPLAY.iter().zip(&list).enumerate().all(|(n, (own, (s, next)))| {
        let palette = if n >= RINGS { rings } else { 0 };
        // The list may end with the display, as when Sonic blinks and nothing else is near.
        let linked = *next == n as i32 + 1 || n == list.len() - 1 && *next == 0;
        *own == [s.x, s.y, s.size, s.attr ^ FRONT ^ palette] && linked
    });
    if !whole {
        return;
    }
    let moved = |s: Sprite| Place::Moved(Sprite { x: s.x - by, ..s });
    for (place, (s, _)) in round.sprites.iter_mut().zip(list) {
        *place = moved(s);
    }
    let after = if list[list.len() - 1].1 == 0 { round.sprites.len() } else { DISPLAY.len() };
    for n in after..round.sprites.len() {
        let (s, next) = listed(m, n as i32);
        if SIGNS.contains(&[s.x, s.y, s.size, s.attr ^ FRONT]) {
            round.sprites[n] = moved(s);
        }
        if next == 0 {
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdengine::vdp::Vdp;
    use widescreen::Margins;

    const TABLE: usize = 0xf800;

    fn put(vdp: &mut Vdp, n: usize, [x, y, size, tile]: [i32; 4], next: usize) {
        let at = TABLE + n * 8;
        let words = [y + 128, size << 8 | next as i32, tile | FRONT, x + 128];
        for (i, word) in words.into_iter().enumerate() {
            vdp.vram[at + i * 2..at + i * 2 + 2].copy_from_slice(&(word as u16).to_be_bytes());
        }
    }

    /// The display, with the sign after one other sprite.
    fn act() -> Vdp {
        let mut vdp = Vdp::new(true);
        vdp.reg[5] = 0x7c;
        for (n, own) in DISPLAY.into_iter().enumerate() {
            put(&mut vdp, n, own, n + 1);
        }
        put(&mut vdp, 20, [100, 100, 5, 0x7ae], 21);
        put(&mut vdp, 21, SIGNS[1], 22);
        vdp
    }

    /// With a left margin of `left`, the camera at column `x`, and "Status bars" at the edges or not.
    fn places(vdp: &Vdp, left: i32, x: u16, edges: bool) -> [Place; 80] {
        let mut ram = vec![0; 0x10000];
        ram[0x1926..0x1928].copy_from_slice(&x.to_be_bytes());
        let m = Machine { ram: &ram, vdp, rom: &[] };
        let mut round = Round::default();
        round.margins = Margins { left, right: 80 - left, ..Default::default() };
        round.asked.displays_at_edges = edges;
        move_display(&m, &mut round);
        round.sprites
    }

    fn xs(places: &[Place; 80]) -> Vec<(usize, i32)> {
        places.iter().enumerate().filter_map(|(n, p)| if let Place::Moved(s) = p { Some((n, s.x)) } else { None }).collect()
    }

    #[test]
    fn the_whole_display_and_the_sign_go_to_the_left_edge() {
        let mut vdp = act();
        let moved = xs(&places(&vdp, 37, 500, true));
        assert_eq!(moved.len(), 21);
        assert_eq!([moved[0], moved[14], moved[20]], [(0, -21), (14, -21), (21, 15)]);
        // Uneven margins: none on the left, and 30 of which 10 lie before the act.
        assert_eq!([(0, 0), (30, 10)].map(|(left, x)| xs(&places(&vdp, left, x, true))[0]), [(0, 16), (0, 6)]);
        // "Status bars: In the middle".
        assert!(xs(&places(&vdp, 40, 500, false)).is_empty());
        // The rings in their other colour.
        for (n, own) in DISPLAY.into_iter().enumerate().skip(RINGS) {
            put(&mut vdp, n, [own[0], own[1], own[2], own[3] | SECOND_PALETTE], n + 1);
        }
        assert_eq!(xs(&places(&vdp, 40, 500, true)).len(), 21);
        // One piece of the three in the other colour is not the game's.
        put(&mut vdp, 18, DISPLAY[18], 19);
        assert!(xs(&places(&vdp, 40, 500, true)).is_empty());
    }

    #[test]
    fn a_display_with_a_piece_missing_stays() {
        let mut vdp = act();
        put(&mut vdp, 16, [100, 100, 5, 0x7ae], 17);
        assert!(xs(&places(&vdp, 40, 500, true)).is_empty());
        // A list that ends with the display, whatever an older picture left behind it.
        let mut vdp = act();
        put(&mut vdp, 19, DISPLAY[19], 0);
        assert_eq!(xs(&places(&vdp, 40, 500, true)).len(), 20);
        // A list that ends early.
        let mut vdp = act();
        put(&mut vdp, 12, DISPLAY[12], 0);
        assert!(xs(&places(&vdp, 40, 500, true)).is_empty());
    }
}
