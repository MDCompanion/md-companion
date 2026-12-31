// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: plain, and in the pause screen's font, boxes and colours. Labels and names are white, figures and
//! counts green, a mission still to do orange, the briefing yellow; a figure that runs low turns yellow and then orange, at
//! the amounts the game itself uses.

use mdpages::gamestyle::{self, Source, StyleFacts};
use mdpages::ui::{contrast, Look};

/// Both games pack 63 pause tiles like the terrain. Tile zero is blank, so leave
/// the frame clear until the pause screen supplies its actual box tiles.
pub fn from_rom(style: &StyleFacts, rom: &[u8], font: usize, palette: usize) -> Option<Look> {
    let packed = rom.get(font..)?;
    if packed.get(..4)? != (63u32 * 32).to_be_bytes() || style.last_code >= 63 {
        return None;
    }
    let mut cram = [0; 64];
    for (word, pair) in cram.iter_mut().zip(rom.get(palette..)?.get(..128)?.chunks_exact(2)) {
        *word = u16::from_be_bytes([pair[0], pair[1]]);
    }
    let words = crate::level::set_tiles(rom, i32::try_from(font).ok()?);
    if words.len() != 63 * 16 {
        return None;
    }
    let tiles: Vec<_> = words.into_iter().flat_map(u16::to_be_bytes).collect();
    let facts = StyleFacts {
        font_tile: 0,
        capitals: true,
        frame: Some([0; 9]),
        frame_line: Some(0),
        ..*style
    };
    let look = gamestyle::read_from(&facts, &Source { vram: &tiles, cram: &cram, reg: &[0; 24] })?;
    (contrast(look.text, look.back) >= 4.5).then_some(look)
}

/// The size of plain letters and of headings, in layout units.
pub const BODY: f32 = 5.2;
pub const HEAD: f32 = 6.0;

pub const STYLE: &str = "
.strike { box-sizing: border-box; width: 100%; height: 100%; display: flex; flex-direction: column; overflow: hidden; color: #dfe4ec; font-size: calc(var(--mm) * 5); line-height: calc(var(--mm) * 6.4); }
.strike button { box-sizing: border-box; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #dfe4ec; padding: 0 calc(var(--mm) * 1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.strike button.on { border-color: #6ea8ff; background: #17263f; }
.strike .figure { white-space: nowrap; }
.strike .figure b { color: #dfe4ec; }
.strike .figure b.low1 { color: #ffd24a; }
.strike .figure b.low2 { color: #ff8f7f; }
.strike .note { color: #9aa3b5; }

.strip { flex: none; padding: 0 calc(var(--mm) * 1); color: #9aa3b5; }
.strip .line { display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: calc(var(--mm) * 3); }
.middle { flex: 1; min-height: 0; display: flex; }
.middle .left { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.room { flex: 1; min-height: 0; }
.bar { flex: none; display: flex; gap: calc(var(--mm) * 1.5); height: calc(var(--mm) * 12); padding-top: calc(var(--mm) * 0.5); box-sizing: border-box; }
.strike .bar button { flex: none; min-width: calc(var(--mm) * 14); align-items: center; justify-content: center; }
.strike .bar .wide { flex: 1; min-width: 0; }
.bar .gap { flex: 1; }
.sign { width: calc(var(--mm) * 3.5); height: calc(var(--mm) * 6); }
.sheet { flex: none; display: flex; gap: calc(var(--mm) * 0.3); padding: calc(var(--mm) * 0.5); box-sizing: border-box; background: #141821; border-left: 2px solid #333a4a; }
.sheet .col { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.3); }
.strike .sheet button { flex: none; flex-direction: row; justify-content: start; align-items: center; column-gap: calc(var(--mm) * 1.5); }
.strike .sheet button.off { color: #6d7586; background: #12151c; opacity: 0.5; }
.swatch { flex: none; width: calc(var(--mm) * 4.5); height: calc(var(--mm) * 4.5); }
.sheet .swatch { width: calc(var(--mm) * 3.6); height: calc(var(--mm) * 3.6); }

.list { gap: calc(var(--mm) * 1); }
.figures { flex: none; display: grid; grid-template-columns: repeat(3, auto); justify-content: space-between; column-gap: calc(var(--mm) * 3); color: #9aa3b5; }
.items { flex: 1; min-height: 0; display: flex; justify-content: space-between; gap: calc(var(--mm) * 1); overflow: hidden; }
.items .col { flex: 0 1 auto; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--mm) * 1); }
.items button { flex: none; flex-direction: row; align-items: center; column-gap: calc(var(--mm) * 1); }
.items .words { flex: 1; min-width: 0; display: flex; justify-content: space-between; column-gap: calc(var(--mm) * 2); }
.items .words span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.items .two { flex-direction: column; justify-content: center; line-height: 1; }
.items b, .top b { flex: none; color: #9aa3b5; }
.strike b.done { color: #7cfc5a; }
.strike b.live { color: #ff9f8f; }
.top { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 2); height: calc(var(--mm) * 12); }
.top button, .foot button { height: 100%; align-items: center; justify-content: center; min-width: calc(var(--mm) * 12); }
.top .title { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: calc(var(--mm) * 5.5); font-weight: bold; }
.about { flex: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #9aa3b5; }
.brief { flex: 1; min-height: 0; color: #dfe4ec; }
.foot { flex: none; display: flex; height: calc(var(--mm) * 12); }
.shot { width: 100%; height: 100%; }
.wait { padding: 1em; }
.sheets { width: 100%; height: 100%; }
";

pub const LOOK: &str = "
.look .strike { color: var(--gs-text); }
.look .strike button { background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .list { background: var(--gs-screen); padding: 0 calc(var(--mm) * 1.5); }
.look .strip { color: var(--gs-text); }
.look .strike .figure b, .look .items b, .look .about { color: var(--gs-value); }
.look .strike .figure b.low1 { color: var(--gs-caution); }
.look .strike .figure b.low2 { color: var(--gs-alert); }
.look .strip .figure b.low2 { background: var(--gs-screen); }
.look .figures { color: var(--gs-text); }
.look .figures .figure, .look .figures .figure b { font-size: var(--gs-large); line-height: 1.25; }
.look .strike .items button { background: var(--gs-screen); border: 2px solid var(--gs-back); frame: none; }
.look .strike b.live, .look .top b { color: var(--gs-alert); }
.look .strike b.done { color: var(--gs-value); }
.look .top .title { font-size: var(--gs-head); }
.look .brief { color: var(--gs-story); }
.look .sheet { background: var(--gs-back); border-left: 2px solid var(--gs-light); }
.look .strike .sheet button.off { background: var(--gs-back); color: var(--gs-text); }
.look .under .sheet button, .look .under .sheet button span { font-size: var(--gs-small); }
";
