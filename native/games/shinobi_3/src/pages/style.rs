// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: plain, and in the letters, frame and two colours of the game's status strip, which its pause box
//! uses too. The strip's letters slant, and at reading distance its 8 passes for a 9 and its 4 for a G: figures are left
//! out of the font and come from the plain letters.

use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::{contrast, Look};
use mdpages::Console;

pub const STYLE: &str = "
.shi { display: flex; flex-direction: column; height: 100%; gap: calc(var(--mm) * 2.2); overflow: hidden; font-size: calc(var(--mm) * 5.2); line-height: 1.3; color: #e6eeff; }
.shi strong { font-size: calc(var(--mm) * 6.4); color: #ffcd75; }
.shi .row { display: flex; justify-content: space-between; border-bottom: 1px solid #3a485d; }
.shi .meter { height: calc(var(--mm) * 3); background: #293344; flex: none; }
.shi .meter i { display: block; height: 100%; background: #7ed3c6; }
.shi .meter i.low { background: #ff8678; }
.shi .room { flex: 1; min-height: 0; }
.shi .words { flex: none; padding: calc(var(--mm) * 1) calc(var(--mm) * 1.5) 0; }
.shi .bar { display: flex; align-items: center; justify-content: space-between; gap: calc(var(--mm) * 3); min-height: calc(var(--mm) * 12); }
.shi .words button { flex: none; min-height: calc(var(--mm) * 12); padding: 0 calc(var(--mm) * 3); font-weight: bold; color: #ffffff; background: #23406b; border: 2px solid #9cc3ff; border-radius: calc(var(--mm) * 1.5); }
.shi .words button.on { background: #1c4a2c; border-color: #5dff8a; }
.shi .signs { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 0.8) calc(var(--mm) * 4); padding-top: calc(var(--mm) * 0.8); }
.shi .signs span { display: flex; align-items: center; gap: calc(var(--mm) * 1.8); }
.shi .signs i { display: block; font-weight: bold; min-width: calc(var(--mm) * 8); line-height: calc(var(--mm) * 7); text-align: center; color: #000000; border-radius: calc(var(--mm) * 1.5); }
.shi .signs i.f0 { background: #e8e8e8; }
.shi .signs i.f1 { background: #ffe25b; }
.shi .signs i.f2 { background: #ffa04d; }
.shi .signs i.f3 { background: #5dff8a; }
.shi .signs i.f4 { background: #6fe0ff; }
.shi .signs i.f5, .shi .signs i.f6 { background: #ff9ade; }
.shi .signs i.f7 { background: #ff6a5a; }
.shi .signs i.door { background: #ffffff; }
.shi .signs i.way { background: #5dff8a; }
.shi .legend { display: flex; flex-wrap: wrap; justify-content: space-between; }
.shi .legend .you { color: #ffffff; }
.shi .legend .hurt { color: #ff8678; }
.shi .legend .view { color: #91a3b6; }
.shi-ground { gap: 0; line-height: 1.15; color: #ffffff; }
.shi-text { gap: 0; justify-content: space-between; line-height: 1.12; color: #ffffff; }
.shi h3 { margin: 0; font-size: calc(var(--mm) * 5.7); color: #ffcd75; }
.shi p { margin: 0; }
.shi .harm { display: grid; grid-template-columns: 1fr auto auto; column-gap: calc(var(--mm) * 5); }
.shi .harm .n { text-align: center; font-weight: bold; }
.shi .harm .is { background: #1c4a2c; color: #ffffff; }
.shi .jitsu { padding: calc(var(--mm) * 0.6) calc(var(--mm) * 2); border-left: calc(var(--mm) * 1.3) solid transparent; }
.shi .jitsu.is { border-color: #5dff8a; background: #1c4a2c; }
.shi .name { color: #ffcd75; }
.shi em { font-weight: bold; color: #ff9a8c; }
";

pub const LOOK: &str = "
.look .shi, .look .shi p, .look .shi span, .look .shi i, .look .shi button { color: var(--gs-text); font-size: var(--gs-body); }
.look .shi strong, .look .shi h3, .look .shi b, .look .shi .harm span.n { color: var(--gs-text); font-size: var(--gs-head); font-weight: bold; }
.look .shi .say, .look .shi .harm span.n { font-family: plain; }
.look .shi .signs i { color: #000000; }
.look .shi em { color: #ff9a8c; }
.look .shi .legend .hurt { color: #ff8678; }
.look .shi .legend .view { color: #91a3b6; }
.look .shi .row { border-color: var(--gs-text); }
.look .shi .meter { background: var(--gs-back); border: 1px solid var(--gs-text); }
.look .shi .meter i { background: var(--gs-text); }
.look .shi .meter i.low { background: #ff8678; }
.look .shi .words button { background: var(--gs-back); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .shi .words button.on { background: var(--gs-text); color: var(--gs-back); border-color: var(--gs-text); frame: none; }
.look .shi .harm span.is, .look .shi .harm h3.is { background: var(--gs-text); color: var(--gs-back); }
.look .shi .jitsu.is { background: var(--gs-back); border-color: var(--gs-text); }
";

/// The plane entries of the pause box's frame, which the status strip is drawn with.
const NINE: [u16; 9] = [0x8057, 0x8058, 0x8857, 0x8059, 0x802e, 0x8859, 0x9057, 0x9058, 0x9857];
/// Cells of the window where the strip shows them, its icons left out: the right side mirrors the left.
const CELLS: [usize; 9] = [0, 3, 39, 64, 81, 64, 128, 131, 167];

const FACTS: StyleFacts = StyleFacts {
    text: 11,
    back: 9,
    frame: Some(NINE),
    frame_line: Some(0),
    capitals: true,
    ..StyleFacts::new(0, 45, |code| match code {
        1..=26 => char::from_u32(64 + code as u32),
        37 => Some('?'),
        38 => Some('!'),
        39 => Some('→'),
        40 => Some('©'),
        42 => Some('.'),
        43 => Some(':'),
        44 => Some(','),
        45 => Some('\''),
        _ => None,
    })
};

/// The cartridge stores each row of the strip's lettering in one byte, leftmost pixel first.
/// Expand just those rows for the same reader as in play. The frame comes with the live strip.
pub fn from_rom(rom: &[u8]) -> Option<Look> {
    const FONT: usize = 0x3a004;
    const PALETTE: usize = 0x42122;
    if !crate::level::same_code(rom) {
        return None;
    }
    let rows = rom.get(FONT..FONT + (FACTS.last_code + 1) * 8)?;
    let mut tiles = vec![0; rows.len() * 4];
    // Leave tile zero transparent for the empty frame.
    let ink = |row: u8, bit: u8| if row & bit != 0 { FACTS.text } else { FACTS.back };
    for (&row, pixels) in rows.iter().zip(tiles.chunks_exact_mut(4)).skip(8) {
        for (pair, byte) in pixels.iter_mut().enumerate() {
            *byte = ink(row, 0x80 >> (pair * 2)) << 4 | ink(row, 0x40 >> (pair * 2));
        }
    }
    let mut cram = [0; 64];
    for i in [9, 11] {
        let at = PALETTE + i * 2;
        cram[i] = u16::from_be_bytes([rom[at], rom[at + 1]]);
    }
    let facts = StyleFacts { frame: Some([0; 9]), ..FACTS };
    let look = read_from(&facts, &Source { vram: &tiles, cram: &cram, reg: &[0; 24] })?;
    (contrast(look.text, look.back) >= 4.5).then_some(look)
}

/// The look as the status strip has it now.
pub fn strip(c: &Console) -> Option<Look> {
    let vdp = c.vdp;
    if vdp.reg[12] & 129 != 129 || (vdp.reg[18] != 3 && vdp.reg[18] != 12) {
        return None;
    }
    let base = usize::from(vdp.reg[3] & 60) << 10;
    let entry = |cell: usize| {
        let at = (base + 2 * cell) & 0xffff;
        u16::from_be_bytes([vdp.vram[at], vdp.vram[(at + 1) & 0xffff]])
    };
    let expected = |i: usize| NINE[if i == 5 { 3 } else { i }];
    if !CELLS.iter().enumerate().all(|(i, &cell)| entry(cell) == expected(i)) {
        return None;
    }
    // The other colours of the line are animated.
    let mut cram = [0; 64];
    for i in [9, 11] {
        cram[i] = vdp.cram[i];
    }
    let look = read_from(&FACTS, &Source { vram: &vdp.vram[..], cram: &cram, reg: &[0; 24] })?;
    (contrast(look.text, look.back) >= 4.5).then_some(look)
}
