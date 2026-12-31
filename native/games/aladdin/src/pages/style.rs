// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: plain, and in the gold capitals on black of the game's opening and story screens, which lie in the
//! cartridge uncompressed. The game draws no boxes, so buttons are outlined in the darkest gold. The text uses the game's
//! letters with plain digits for legibility.

use mdpages::gamestyle::StyleFacts;

pub const STYLE: &str = "
.al { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); height: 100%; overflow: hidden; line-height: calc(var(--mm) * 6.4); font-size: calc(var(--mm) * 5); }
.al h3 { margin: 0; font-size: calc(var(--mm) * 5.5); line-height: calc(var(--mm) * 7); font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.al .lamp { display: flex; gap: calc(var(--mm) * 0.3); font-size: calc(var(--mm) * 5.5); overflow: hidden; }
.al .lamp i { display: block; color: #4a4330; }
.al .lamp i.on { color: #e8c65a; }
.al .rows { display: grid; grid-template-columns: auto 1fr; column-gap: calc(var(--mm) * 3); align-content: start; }
.al .rows.narrow { display: block; }
.al .rows .line { display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: .4em; }
.al .rows span { color: #c9d0de; white-space: nowrap; }
.al .rows b { font-weight: 600; color: #e6e9ef; white-space: nowrap; }
.al .rows b.bad { color: #e08a8a; }
.al .note { font-size: calc(var(--mm) * 5); line-height: calc(var(--mm) * 6.2); color: #e6e9ef; }
.al-map { gap: 0; }
.al-top { flex: none; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: calc(var(--mm) * 2); padding-bottom: calc(var(--mm) * 1); }
.al-room { flex: 1; min-height: 0; font-family: plain; font-weight: bold; }
.al-taps { flex: none; display: flex; gap: calc(var(--mm) * 2); padding-top: calc(var(--mm) * 1.5); }
.al .al-tap { flex: none; min-height: calc(var(--mm) * 11); box-sizing: border-box; padding: 0 calc(var(--mm) * 2); white-space: nowrap; background: #2b1d08; border: 2px solid #b07828; border-radius: 4px; }
.al .al-taps .al-tap { flex: 1; }
.al .al-tap.on { color: #5dff8a; border-color: #5dff8a; }
.al-key { flex: none; display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 0.6) calc(var(--mm) * 3); padding-top: calc(var(--mm) * 1.2); }
.al-key .line { display: flex; align-items: center; gap: calc(var(--mm) * 1.5); }
.al-key img, .al-foes img { display: block; flex: none; background: #46587c; }
.al-key b { flex: none; width: calc(var(--mm) * 6); background: #ffa35c; color: #000; text-align: center; font-size: calc(var(--mm) * 4.8); line-height: 1.25; font-family: plain; }
.al-foes { display: grid; grid-template-columns: calc(var(--mm) * 17) 1fr auto auto; gap: calc(var(--mm) * 1.5) calc(var(--mm) * 4); align-items: center; }
.al-foes .art { display: flex; justify-content: center; }
.al-foes b { font-weight: 600; text-align: center; }
.al-foes b.none { color: #e08a8a; }
.al-foes .tip { color: #5dff8a; }
.al-page { justify-content: space-between; }
.al-page p { margin: 0; }
.al-page .huge { font-size: calc(var(--mm) * 14); line-height: 1; }
.al-pips { display: flex; gap: calc(var(--mm) * 0.8); }
.al-pips i { display: block; flex: 1; height: calc(var(--mm) * 7); border: 2px solid #ff8787; box-sizing: border-box; }
.al-pips i.on { background: #ff5a4a; }
.al-shop { display: grid; grid-template-columns: 1fr auto auto; gap: calc(var(--mm) * 1.2) calc(var(--mm) * 5); }
.al-shop b { font-weight: 600; text-align: right; white-space: nowrap; }
.al-shop b.good, .al .good { color: #5dff8a; }
.al-shop b.bad { color: #e08a8a; }
";

pub const LOOK: &str = "
.themed .pp-nav .pp-name, .themed .pp-nav .pp-chev, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-bronze); border-radius: calc(var(--mm) * 1.4); frame: none; }
.themed .pp-list button.on { border-color: var(--gs-text); }
.look .al { line-height: 1.35; }
.look .al h3, .look .al .lamp, .look .al .lamp i { font-size: var(--gs-head); line-height: 1.35; }
.look .al .lamp i { color: var(--gs-bronze); }
.look .al .lamp i.on { color: var(--gs-text); }
.look .al .rows { row-gap: calc(var(--mm) * 1.2); align-items: baseline; }
.look .al .rows span, .look .al .note, .look .al-shop span { color: var(--gs-sand); }
.look .al .rows b { font-size: var(--gs-large); line-height: 1.35; color: var(--gs-text); }
.look .al .rows b.bad { color: #e08a8a; }
.look .al .al-tap, .look .al .al-key span, .look .al p, .look .al-top span, .look .al-foes, .look .al-shop { line-height: 1.2; }
.look .al .al-key b { font-family: game; }
.look .al .al-room { font-family: game; font-weight: bold; }
.look .al .al-tap { border-color: var(--gs-bronze); }
.look .al .al-tap.on { border-color: #5dff8a; }
.look .al-shop { align-items: center; }
.look .al-foes b { font-size: var(--gs-large); }
.look .al-page .huge { font-size: calc(var(--gs-body) * 3); line-height: 1; }
";

/// Where the letters and their line of colours lie in the cartridge.
pub const FONT_AT: usize = 0x129f00;
pub const LINE_AT: usize = 0x129012;
const LINE: usize = 2;

/// Codes are those of ASCII less $20. Left out are signs of its own and the digits: the 5 looks like a long s and the 1
/// stands apart, so figures come from the plain letters. Each letter is a ramp of four shades of gold.
pub const FACTS: StyleFacts = StyleFacts {
    text: 4,
    back: 0,
    edges: &[1, 2, 3],
    // No frame: nine see-through tiles.
    frame: Some([0x100; 9]),
    frame_line: Some(LINE),
    accents: &[("sand", LINE, 2), ("bronze", LINE, 1)],
    accept: |look| look.back == [0, 0, 0, 255],
    ..StyleFacts::new(0x7c0, 0x3a, |code| match code {
        0x03 | 0x10..=0x19 | 0x1c | 0x1e | 0x20 => None,
        _ => char::from_u32(0x20 + code as u32),
    })
};
