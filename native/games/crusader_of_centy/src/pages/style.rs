// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look, and the game's own letters, frame and colours for the look in the game's style. The menu's
//! alphabet and its vine frame lie packed in the cartridge, so the pages wear them from the first moment.

use mdpages::gamestyle::{read_from, Source, StyleFacts};
use mdpages::ui::Look;
use mdpages::Style;
use shared::Bytes;

/// The packed block that unpacks to the start of video memory, its size unpacked, and the window's colours.
const BLOCK: usize = 0xf3000;
const SIZE: usize = 0x2e00;
const PALETTE: i32 = 0xff000 + 4 * 32;

fn letter(code: usize) -> Option<char> {
    (1..=26).contains(&code).then(|| (b'A' - 1 + code as u8) as char)
}

const FACTS: StyleFacts = StyleFacts {
    text: 15,
    back: 14,
    shadows: &[8, 13],
    frame: Some([0xc0, 0x1a, 0x8c0, 0xc2, 0x20, 0x8c2, 0xd3, 0xd5, 0x8d3]),
    frame_line: Some(2),
    accents: &[("vine", 2, 12)],
    capitals: true,
    ..StyleFacts::new(0x40, 26, letter)
};

/// The game's packing: LZSS with a 4 KiB window that starts out filled with set bytes.
fn unpack(packed: &[u8], size: usize) -> Vec<u8> {
    let mut window = [0u8; 4096];
    (0..256 * 13).for_each(|i| window[i] = (i / 13) as u8);
    (0..256).for_each(|i| (window[0xd00 + i], window[0xe00 + i]) = (i as u8, 255 - i as u8));
    window[0xf80..0xfee].fill(0x20);
    let mut from_rom = packed.iter().copied();
    let mut out = Vec::with_capacity(size);
    let mut to = 0xfee;
    let mut put = |out: &mut Vec<u8>, window: &mut [u8; 4096], byte| {
        out.push(byte);
        window[to] = byte;
        to = (to + 1) & 0xfff;
    };
    while out.len() < size {
        let Some(flags) = from_rom.next() else { break };
        for bit in 0..8 {
            let Some(first) = from_rom.next().filter(|_| out.len() < size) else { break };
            if flags >> bit & 1 != 0 {
                put(&mut out, &mut window, first);
                continue;
            }
            let high = usize::from(from_rom.next().unwrap_or(0));
            let at = usize::from(first) | (high & 0xf0) << 4;
            for n in 0..(high & 15) + 3 {
                if out.len() < size {
                    let byte = window[(at + n) & 0xfff];
                    put(&mut out, &mut window, byte);
                }
            }
        }
    }
    out
}

/// The menu window's look, from the cartridge; none when it holds something else there.
pub fn look(rom: &[u8]) -> Option<Look> {
    // The unpacked size is the second of the block's two longs, low byte first.
    if rom.u16(BLOCK as i32 + 4) != (SIZE >> 8) as i32 || rom.u16(BLOCK as i32 + 6) != 0 {
        return None;
    }
    let unpacked = unpack(rom.get(BLOCK + 8..)?, SIZE);
    let mut vram = vec![0; 0x10000];
    vram.get_mut(..unpacked.len())?.copy_from_slice(&unpacked);
    // The table's words hold green, red and blue from the top; colour memory wants blue, green, red.
    let mut cram = [0; 64];
    for i in 1..16 {
        let w = rom.u16(PALETTE + 2 * i as i32) as u16;
        cram[32 + i] = (((w >> 8) & 7) << 1) | (((w >> 13) & 7) << 5) | (((w >> 3) & 7) << 9);
    }
    if cram[46] != 0x442 || cram[47] != 0xeee {
        return None;
    }
    read_from(&FACTS, &Source { vram: &vram, cram: &cram, reg: &[0; 24] })
}

const SHEET: &str = "
.cc { height: 100%; display: flex; flex-direction: column; gap: calc(var(--mm) * 2.2); overflow: auto; padding: calc(var(--mm) * 1); font-size: calc(var(--mm) * 5); line-height: 1.3; color: #ffffff; }
.cc > * { flex: none; }
.cc h3 { margin: 0; font-weight: bold; font-size: calc(var(--mm) * 6.2); line-height: 1.2; color: #f6d38a; }
.cc b { font-weight: bold; color: #91ded4; }
.cc .part { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.6); border-top: 2px solid #557775; padding-top: calc(var(--mm) * 2.2); }
.cc .where { color: #6dff9a; font-weight: bold; }
.cc .open { color: #ffe25b; }
.cc .cards { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 2); }
.cc .cards.one { grid-template-columns: 1fr; }
.cc .cards .card { padding: calc(var(--mm) * 2); border: 2px solid #91ded4; border-radius: .3em; }
.cc .card { display: flex; flex-direction: column; }
.cc .list { display: grid; grid-template-columns: auto 1fr; gap: .25em .8em; }
.cc .tally { flex-direction: row; align-items: center; justify-content: space-between; }
.cc .foot { display: flex; justify-content: flex-end; }
.cc button, .ccm button { flex: none; min-height: calc(var(--mm) * 12); padding: 0 .7em; font-weight: bold; color: #ffffff; background: #1d4d4a; border: 2px solid #91ded4; border-radius: .4em; white-space: nowrap; }
.cc button.on, .ccm button.on { background: #1c4a2c; border-color: #6dff9a; }
.ccm { height: 100%; display: flex; flex-direction: column; color: #ffffff; font-size: calc(var(--mm) * 5); line-height: 1.2; }
.ccm .room { flex: 1 1 0; min-height: 0; width: 100%; font-weight: bold; }
.ccm .goal { flex: none; color: #6dff9a; font-weight: bold; padding-bottom: calc(var(--mm) * 1); }
.ccm .bar { flex: none; display: flex; flex-direction: row; align-items: center; gap: .5em; padding: calc(var(--mm) * 1) 0; }
.ccm .bar b { flex: 1 1 0; min-width: 0; font-weight: bold; }
";

/// In the game's style the letters and colours are the game's.
const LOOK: &str = "
.look .cc, .look .ccm { color: var(--gs-text); }
.look .cc h3 { font-size: var(--gs-head); }
.look .cc h3, .look .cc b, .look .ccm .bar b { color: var(--gs-vine); }
.look .cc .part, .look .cc .cards .card { border-color: var(--gs-vine); }
.look .cc .cards .card { border-radius: 0; }
.look .cc button, .look .ccm button { color: var(--gs-text); background: var(--gs-back); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .cc button.on, .look .ccm button.on { color: var(--gs-vine); background: var(--gs-back); border-color: transparent; }
";

pub const STYLE: Style = Style { sheets: &[SHEET], letters: [5.0, 6.2], look: &[LOOK] };
