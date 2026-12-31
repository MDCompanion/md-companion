// SPDX-License-Identifier: GPL-3.0-only
//! The look of the pages, and the game's own letters and colours for them: the slanted capitals of its cards and
//! password page, yellow with an orange edge, in the colours of the status display's line.

use mdpages::gamestyle::{self, Source, StyleFacts};
use mdpages::ui::Look;

pub const STYLE: &str = "
.rs { height: 100%; display: flex; flex-direction: column; font-weight: bold; font-size: calc(var(--mm) * 5.2); line-height: 1.25; color: #eee; }
.rs h3 { margin: 0; color: #ffe13e; font-size: calc(var(--mm) * 6.4); }
.rs p { margin: 0; }
.rs .fig { font-size: calc(var(--mm) * 6.4); }
.rs-page { align-items: center; justify-content: center; gap: calc(var(--mm) * 3); overflow: auto; }
.rs-page p { text-align: center; max-width: 100%; }
.rs .stars { display: flex; gap: calc(var(--mm) * 3); }
.rs .stars .star { width: calc(var(--mm) * 18); height: calc(var(--mm) * 18); }
.rs .rows { display: grid; grid-template-columns: auto auto; gap: calc(var(--mm) * 1.4) calc(var(--mm) * 8); }
.rs .rows .fig { text-align: right; }
.rs .low { color: #ff956e; }
.rs .good { color: #5dff8a; }
.rs .huge { font-size: calc(var(--mm) * 15); line-height: 1.1; }
.rs .bar { align-self: stretch; height: calc(var(--mm) * 7); border: 2px solid #ff8787; box-sizing: border-box; }
.rs .bar div { height: 100%; background: #ff5a4a; }
.rs .tap { min-height: calc(var(--mm) * 12); padding: 0 calc(var(--mm) * 5); white-space: nowrap; background: #33335c; border: 2px solid #8888cc; border-radius: 4px; }
.rs .tap.on { border-color: #5dff8a; color: #5dff8a; }
.rs .top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: calc(var(--mm) * 2); padding-bottom: calc(var(--mm) * 1); white-space: nowrap; }
.rs .room { flex: 1; min-height: 0; width: 100%; }
.rs .taps { display: flex; gap: calc(var(--mm) * 2); padding-top: calc(var(--mm) * 1.5); }
.rs .taps .tap { flex: 1; }
.rs .key { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 0.6) calc(var(--mm) * 5); padding-top: calc(var(--mm) * 1); }
.rs .key span { display: flex; align-items: center; gap: calc(var(--mm) * 1.4); }
.rs .key b { display: block; width: calc(var(--mm) * 5.6); height: calc(var(--mm) * 5.6); border-radius: calc(var(--mm) * 2.8); color: #000; text-align: center; font-size: calc(var(--mm) * 4.4); line-height: 1.25; }
.rs .key b.box { border-radius: 0; box-sizing: border-box; border: calc(var(--mm) * 0.8) solid #fff; }
.rs .key .star { width: calc(var(--mm) * 5.6); height: calc(var(--mm) * 5.6); }
.rs .key b.bonus { background: #66e0ff; }
.rs .key b.hidden { background: #ffa35c; }
.rs .key b.chest { background: #fff; }
.rs .key b.box.handle { background: none; border-color: #ffe13e; }
.rs .key b.box.bonus { background: none; border-color: #66e0ff; }
.rs .key b.box.hidden { background: none; border-color: #ffa35c; }
.rs .key b.box.chest { background: none; border-color: #fff; }
.rs .key b.box.all { background: none; border-color: #5dff8a; }
.rs .table { display: grid; grid-template-columns: auto auto auto auto; gap: 0 calc(var(--mm) * 7); line-height: 1.05; }
.rs .moves { display: grid; grid-template-columns: auto 1fr; gap: calc(var(--mm) * 2) calc(var(--mm) * 4); }
.rs .moves b { color: #ffe13e; }
";

pub const LOOK: &str = "
.themed .pp-nav .pp-name, .themed .pp-nav button, .themed .pp-list button { font-size: var(--gs-body); border: 2px solid var(--gs-sky); }
.look .rs { color: var(--gs-white); }
.look .rs, .look .rs p, .look .rs span, .look .rs .tap, .look .rs .moves span { font-family: game; }
.look .rs h3 { font-family: game; color: var(--gs-text); font-weight: normal; line-height: 1.3; }
.look .rs .table { line-height: 1.05; }
.look .rs .huge { font-size: calc(var(--gs-body) * 3); }
.look .rs .key b { font-size: calc(var(--mm) * 4.4); }
.look .rs .tap { background: var(--gs-night); color: var(--gs-white); border: 2px solid var(--gs-sky); border-radius: 0; }
.look .rs .tap.on { color: var(--gs-text); border-color: var(--gs-text); }
.look .rs .bar { background: var(--gs-back); border-color: var(--gs-white); }
.look .rs .bar div { background: var(--gs-orange); }
.look .rs .moves b { color: var(--gs-text); }
";

const FONT_AT: usize = 0x1fe000;
const LINE_AT: usize = 0x1eebe;
const CODES: &[u8] = b"0123456789\0!:ABCDEFGHIJKLMNPRSTUVWXYZ-.QO";
const FONT_TILE: usize = 0x100;

const FACTS: StyleFacts = StyleFacts {
    text: 3,
    back: 0,
    edges: &[4, 5],
    shadows: &[1],
    // No frame: nine see-through tiles.
    frame: Some([0, 1, 2, 3, 4, 5, 6, 7, 8]),
    frame_line: Some(0),
    accents: &[("white", 0, 2), ("orange", 0, 4), ("night", 0, 11), ("sky", 0, 9)],
    capitals: true,
    accept: |look| look.back == [0, 0, 0, 255],
    ..StyleFacts::new(FONT_TILE, CODES.len(), |code| {
        let at = CODES.get(code.checked_sub(1)?).copied();
        at.filter(|&letter| letter != 0).map(char::from)
    })
};

/// The game's own packing ($4BBE): flags from the highest bit of a byte; a plain byte, or a copy of what came before.
fn unpack(rom: &[u8], mut at: usize, most: usize) -> Vec<u8> {
    let mut out = vec![0u8; most];
    let (mut size, mut flags, mut left) = (0, 0u8, 0);
    let next = |at: &mut usize| {
        let byte = rom.get(*at).copied().unwrap_or(0);
        *at += 1;
        byte
    };
    let mut bit = |at: &mut usize| {
        if left == 0 {
            (flags, left) = (next(at), 8);
        }
        left -= 1;
        flags >> left & 1
    };
    while size < most && at < rom.len() {
        if bit(&mut at) != 0 {
            out[size] = next(&mut at);
            size += 1;
            continue;
        }
        let (back, count) = if bit(&mut at) != 0 {
            let pair = usize::from(next(&mut at)) | usize::from(next(&mut at)) << 8;
            if pair == 0 {
                break;
            }
            let count = if pair & 7 != 0 { (pair & 7) + 2 } else { usize::from(next(&mut at)) + 1 };
            (0x2000 - (pair >> 3), count)
        } else {
            let mut count = usize::from(bit(&mut at)) * 2;
            count += usize::from(bit(&mut at)) + 2;
            (256 - usize::from(next(&mut at)), count)
        };
        for _ in 0..count.min(most - size) {
            out[size] = size.checked_sub(back).map_or(0, |from| out[from]);
            size += 1;
        }
    }
    out
}

/// The look from the font packed in the cartridge and the line of colours the game loads as every round begins; none
/// where the cartridge holds others at these places.
pub fn read(rom: &[u8]) -> Option<Look> {
    if rom.len() < 0x200000 {
        return None;
    }
    let mut cram = [0; 64];
    for i in 1..16 {
        cram[i] = u16::from_be_bytes([rom[LINE_AT + i * 2], rom[LINE_AT + i * 2 + 1]]);
    }
    if cram[2] != 0xeee || cram[3] != 0xee || cram[11] != 0x422 {
        return None;
    }
    // The last code, the second O, is the digit 0.
    let tiles = (CODES.len() - 1) * 32;
    let mut vram = vec![0; 0x10000];
    let at = (FONT_TILE + 1) * 32;
    vram[at..at + tiles].copy_from_slice(&unpack(rom, FONT_AT, tiles));
    vram.copy_within(at..at + 32, at + tiles);
    gamestyle::read_from(&FACTS, &Source { vram: &vram, cram: &cram, reg: &[0; 24] }).filter(FACTS.accept)
}
