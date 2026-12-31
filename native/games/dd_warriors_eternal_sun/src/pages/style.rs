// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: plainly, and in the game's own look, the white capitals of its menus in their wooden frame.
//!
//! The font is in video memory from the start of play: code c is ASCII c at tile $591 + c, so the space is tile $5B1 (all
//! back colour) and 'A' is tile $5D2. Only capitals are drawn; codes $61 and up are pictures. Each letter is colour 15
//! (white) with a black edge in colour 12 on colour 14, the menus' grey-blue, all in palette line 0. The menus' frame is
//! nine unflipped tiles: corners $5A9, $5AA, $5AB and $5AC, edges $5A7 (above and below) and $5A8 (sides), filled with the
//! space; its wood is colours 4 to 7 of line 0. The frame stays in video memory too, so it is read as it is, with no menu
//! open. White on the grey-blue is under 3 to 1 without the black edge, which the pages do not draw, so the pages stand on
//! the line's darker slate (13, in the portraits' boxes).
//!
//! The cartridge holds all of it unpacked, so the pages wear it before the game's first frame.

use mdpages::gamestyle::{self, StyleFacts};
use mdpages::ui::Look;
use mdpages::Style;

const FONT_TILE: usize = 0x591;
const LAST_CODE: usize = 0x5a;
const SPACE: u16 = 0x5b1;

/// In the cartridge: the letters from the space on, the six tiles of the frame ($5A7 to $5AC), and palette line 0.
const LETTERS_AT: usize = 0x2341e;
const FRAME_AT: usize = 0x43834;
const LINE_AT: usize = 0x4da14;
/// The code whose tile is the frame's first.
const FRAME_CODE: usize = 0x5a7 - FONT_TILE;

pub const FACTS: StyleFacts = StyleFacts {
    text: 15,
    back: 13,
    shadows: &[12, 14],
    frame: Some([0x5a9, 0x5a7, 0x5aa, 0x5a8, SPACE, 0x5a8, 0x5ab, 0x5a7, 0x5ac]),
    frame_line: Some(0),
    fill: Some(14),
    // The frame's lightest wood, and the green of the status page's hit-point gauges (tiles $5F3 to $5FB).
    accents: &[("wood", 0, 7), ("green", 0, 9)],
    // The menus' own white and slate, not those of a fade or of another picture.
    accept: |look| look.text == [238, 238, 238, 255] && look.back == [68, 68, 102, 255],
    ..StyleFacts::new(FONT_TILE, LAST_CODE, |code| if code > 0x20 { char::from_u32(code as u32) } else { None })
};

pub fn from_rom(rom: &[u8]) -> Option<Look> {
    let part = |at: usize, long: usize| rom.get(at..)?.get(..long);
    let mut tiles = vec![0; (LAST_CODE + 1) * 32];
    tiles[FRAME_CODE * 32..][..6 * 32].copy_from_slice(part(FRAME_AT, 6 * 32)?);
    let letters = &mut tiles[0x20 * 32..];
    letters.copy_from_slice(part(LETTERS_AT, letters.len())?);
    let line = tiles.len();
    tiles.extend(part(LINE_AT, 32)?);
    gamestyle::from_rom(&FACTS, &tiles, 0, line)
}

const SHEET: &str = "
.wotes { display: flex; flex-direction: column; width: 100%; height: 100%; box-sizing: border-box; overflow: auto; font-size: calc(var(--mm) * 5.2); line-height: calc(var(--mm) * 6.4); color: #f1e6ce; }
.wotes > * { flex: none; }
.wotes section { border-bottom: 1px solid #475664; padding: calc(var(--mm) * 1.2) 0; }
.wotes b { display: block; color: #ffdc83; font-size: calc(var(--mm) * 6.2); line-height: calc(var(--mm) * 7.4); font-weight: 700; }
.wotes .small { color: #bbd6dc; }
.wotes button { min-height: calc(var(--mm) * 10); box-sizing: border-box; padding: 0 calc(var(--mm) * 1); color: #f1e6ce; background: #1d2a36; border: 1px solid #475664; border-radius: calc(var(--mm) * 1); }
.wotes .off { opacity: 0.4; }
.wotes .done { color: #8fd3b4; }

.wotes.mates { justify-content: flex-start; }
.wotes .mate { padding: calc(var(--mm) * 0.7) 0; }
.wotes .who { display: flex; flex-wrap: wrap; align-items: center; column-gap: calc(var(--mm) * 3); }
.wotes .who .name { color: #ffdc83; font-weight: 700; }
.wotes .hp { margin-left: auto; }
.wotes .low { color: #fc886a; }
.wotes .bar { display: block; height: calc(var(--mm) * 1.2); margin: calc(var(--mm) * 0.5) 0; }
.wotes .bar .fill { display: block; height: 100%; background: #67c19f; }
.wotes .bar .fill.low { background: #fc886a; }

.wotes.whole { overflow: hidden; }
.wotes .upper { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.wotes .upper > * { flex: none; }
.wotes .upper .bookrow { flex: 1 1 0; min-height: 0; display: flex; column-gap: calc(var(--mm) * 2); margin: calc(var(--mm) * 0.8) 0; }
.wotes .chart { flex: 1 1 0; min-width: 0; display: flex; }
.wotes .chart canvas { flex: 1; }
.wotes .bookside { flex: none; width: calc(var(--mm) * 34); display: flex; height: 100%; flex-direction: column; row-gap: calc(var(--mm) * 1.2); overflow: auto; }
.wotes .bookside > * { flex: none; }
.wotes .pair { display: flex; column-gap: calc(var(--mm) * 1.2); }
.wotes .pair button { flex: 1; }
.wotes .bookline { display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: calc(var(--mm) * 5); }
.wotes .bookhead { display: flex; column-gap: calc(var(--mm) * 3); align-items: center; margin-bottom: calc(var(--mm) * 1.5); }
.wotes .bookhead button { min-width: calc(var(--mm) * 20); }
.wotes .pins { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 1.5); margin: calc(var(--mm) * 1.5) 0; }
.wotes .near { width: 100%; height: 60%; display: flex; }
.wotes .near canvas { flex: 1; }

.wotes .card { max-height: 66%; overflow: auto; border-top: 2px solid #ffdc83; padding-top: calc(var(--mm) * 0.8); }
.wotes .rows { display: grid; grid-template-columns: 1fr 1fr; column-gap: calc(var(--mm) * 4); }
.wotes .rows.wide { grid-template-columns: 1fr; }
.wotes .row { display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: calc(var(--mm) * 3); }
.wotes .figs { display: flex; flex-wrap: wrap; justify-content: flex-end; column-gap: calc(var(--mm) * 3); margin-left: auto; }
.wotes .fig { display: flex; align-items: center; column-gap: calc(var(--mm) * 1); white-space: nowrap; }
.wotes .fig canvas { width: calc(var(--mm) * 3.2); height: calc(var(--mm) * 3); }
.wotes .up { color: #67c19f; }
.wotes .down { color: #fc886a; }
.wotes-shop { width: 100%; height: 100%; display: flex; }
.wotes-shop canvas { flex: 1; }
";

/// The frame's light wood for names and headings, and the gauges' green for the bars.
const LOOK: &str = "
.look .wotes, .look .wotes button { color: var(--gs-text); }
.look .wotes, .look .wotes * { line-height: 1.2; }
.look .wotes b { font-size: var(--gs-head); }
.look .wotes b, .look .wotes .who .name { color: var(--gs-wood); }
.look .wotes .small { color: var(--gs-text); font-size: calc(var(--mm) * 5.2); }
.look .wotes section { border-bottom: 2px solid var(--gs-wood); }
.look .wotes .bar .fill, .look .wotes .up { background: var(--gs-green); }
.look .wotes .up { background: transparent; color: var(--gs-green); }
.look .wotes .bar .fill.low { background: #fc886a; }
.look .wotes .low, .look .wotes .down { color: #fc886a; }
.look .wotes .done { color: var(--gs-green); }
.look .wotes .card { border-top: 2px solid var(--gs-wood); }
.look .wotes button { font-size: calc(var(--mm) * 5.2); background: var(--gs-back); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); --gs-button-fw: calc(var(--gs-step) * 1.6); }
";

pub const STYLE: Style = Style { sheets: &[SHEET], letters: [6.4, 7.6], look: &[LOOK] };

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_look_comes_from_the_cartridge() {
        let mut rom = vec![0; 0x4db00];
        assert!(from_rom(&rom).is_none());
        // Every letter is one white pixel in the top left corner of its slate tile.
        rom[LETTERS_AT..][..(LAST_CODE - 0x1f) * 32].fill(0xdd);
        (0..=LAST_CODE - 0x20).for_each(|n| rom[LETTERS_AT + n * 32] = 0xfd);
        rom[FRAME_AT..][..6 * 32].fill(0x77);
        for (n, word) in [(7, 0x04eeu16), (13, 0x0644), (15, 0x0eee)] {
            rom[LINE_AT + n * 2..][..2].copy_from_slice(&word.to_be_bytes());
        }
        let look = from_rom(&rom).unwrap();
        assert_eq!(look.letters.iter().find(|l| l.0 == 'A').unwrap().1[..2], [0x80, 0]);
        assert_eq!((look.frame[0], look.frame[12 * 24 + 12]), (7, 13));
    }
}
