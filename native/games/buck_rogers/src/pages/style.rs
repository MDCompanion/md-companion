// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: plainly, and in the game's own look, the capitals of its message boxes in their blue frame.
//!
//! The font is in video memory at ASCII less $1A: the space is tile 6, '!' tile 7, '0' tile $16, 'A' tile $27 and 'Z'
//! tile $40, capitals only. In play each letter is colour 1 on colour 2 (black); before play the same tiles stand on
//! colour 0, so no look is read at the title: until play begins the pages wear the one `font` makes from the cartridge.
//! The game writes every box with these tiles and changes the palette line for meaning: line 0 is its ordinary yellow,
//! line 1 red, line 2 the green of a name, line 3 the white of a heading. The boxes stand on the window plane, framed by
//! tiles that never leave video memory: corners $46, $48, $4C and $4E, the band $50 above and below, the bar $4F at the
//! sides, in the blues of line 0. Lines 0 and 1 hold still all through play, and so does colour 1 of line 2; line 3 is
//! the picture's, and its colours change many times a minute, so nothing is read from it.

use mdpages::gamestyle::StyleFacts;
use mdpages::Style;

/// Tile numbers have eleven bits, so this is $1A tiles before the first.
const FONT_TILE: usize = 0x800 - 0x1a;
const LAST_CODE: usize = 0x5a;
pub const SPACE: u16 = 6;

pub const FACTS: StyleFacts = StyleFacts {
    text: 1,
    back: 2,
    frame: Some([0x46, 0x50, 0x48, 0x4f, SPACE, 0x4f, 0x4c, 0x50, 0x4e]),
    frame_line: Some(0),
    accents: &[("warning", 1, 1), ("name", 2, 1), ("heading", 0, 15), ("frame", 0, 9)],
    still_lines: &[0],
    ..StyleFacts::new(FONT_TILE, LAST_CODE, |code| if code > 0x20 { char::from_u32(code as u32) } else { None })
};

const SHEET: &str = "
.buck { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); width: 100%; height: 100%; box-sizing: border-box; padding-right: calc(var(--mm) * 2); overflow: auto; font-size: calc(var(--mm) * 5.2); line-height: calc(var(--mm) * 6.6); color: #dfe7ee; }
.buck.map { padding-right: 0; font-size: calc(var(--mm) * 5); line-height: calc(var(--mm) * 6); }
.buck > * { flex: none; }
.buck.map .chart { height: 62%; display: flex; }
.buck.map .chart canvas { flex: 1; }
.buck.map.wide { flex-direction: row; gap: calc(var(--mm) * 2.4); overflow: hidden; }
.buck.map.wide .chart { width: 52%; height: 100%; }
.buck.map.wide .side { flex: 1 1 0; min-width: 0; height: 100%; box-sizing: border-box; padding-right: calc(var(--mm) * 1.5); overflow: auto; }
.buck h3 { margin: 0; font-size: calc(var(--mm) * 6.2); line-height: calc(var(--mm) * 7.4); font-weight: 650; color: #ffdf5e; }
.buck .sub { color: #a6b5c2; }
.buck .side { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); }
.buck .side > * { flex: none; }
.buck .floors { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 1.5); }
.buck button { min-width: calc(var(--mm) * 12); min-height: calc(var(--mm) * 12); box-sizing: border-box; border: 2px solid #3a4d5e; border-radius: calc(var(--mm) * 1.5); background: #1d2b38; color: #dfe7ee; padding: 0 calc(var(--mm) * 2); }
.buck .off { min-width: calc(var(--mm) * 12); min-height: calc(var(--mm) * 12); opacity: 0.45; }
.buck .list { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); }
.buck b { color: #fff; font-weight: 650; }
.buck section { padding-bottom: calc(var(--mm) * 1.5); border-bottom: 1px solid #2c3b49; }
.buck .row { display: flex; justify-content: space-between; gap: calc(var(--mm) * 2); align-items: baseline; }
.buck .bar { display: block; height: calc(var(--mm) * 1.6); background: #2c3b49; margin: calc(var(--mm) * 0.8) 0; }
.buck .bar .fill { display: block; height: 100%; background: #67c19f; }
.buck .hurt .bar .fill { background: #e0a13d; }
.buck .bad .bar .fill { background: #e06a5a; }
.buck .bad .state { color: #ff9a8a; }
.buck .fig { font-size: calc(var(--mm) * 6.2); line-height: calc(var(--mm) * 7); text-align: right; white-space: nowrap; }
.buck .grid { display: grid; column-gap: calc(var(--mm) * 2.4); row-gap: calc(var(--mm) * 0.8); align-items: center; }
.buck .of1 { grid-template-columns: 1fr auto; }
.buck .of2 { grid-template-columns: 1fr auto auto; }
.buck .of3 { grid-template-columns: 1fr auto auto auto; }
.buck .of4 { grid-template-columns: 1fr auto auto auto auto; }
.buck .tight { row-gap: 0; }
.buck .grid .top { text-align: right; }
.buck .whole { grid-column: 1 / -1; }
.buck .no { opacity: 0.55; }
.buck .on { color: #fff; }
.buck .picks { display: flex; gap: calc(var(--mm) * 1.5); margin: calc(var(--mm) * 1.2) 0; }
.buck .good { color: #8be9a0; }
.buck .warn { color: #ff9a8a; }
.buck-gear { width: 100%; height: 100%; display: flex; }
.buck-gear canvas { flex: 1; }
";

/// Colours as the game uses them: its ordinary yellow for text, the white of its headings for ours, the green of a name
/// for the team's names and the hit bars, its red for a member who is down.
const LOOK: &str = "
.look .buck { color: var(--gs-text); }
.look .buck, .look .buck * { line-height: 1.25; }
.look .buck h3, .look .buck .fig { font-size: var(--gs-head); }
.look .buck.map h3 { font-size: var(--gs-body); }
.look .buck h3, .look .buck b, .look .buck .on { color: var(--gs-heading); }
.look .buck .sub { color: var(--gs-text); }
.look .buck.team h3 { color: var(--gs-name); }
.look .buck section { border-bottom: 2px solid var(--gs-frame); }
.look .buck .good { color: var(--gs-name); }
.look .buck .warn, .look .buck .bad .state { color: var(--gs-warning); }
.look .buck .bar { height: calc(var(--mm) * 1.6 + 4px); background: var(--gs-back); border: 2px solid var(--gs-frame); }
.look .buck .bar .fill { background: var(--gs-name); }
.look .buck .hurt .bar .fill { background: var(--gs-text); }
.look .buck .bad .bar .fill { background: var(--gs-warning); }
.look .buck button { background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .buck.map button { padding: 0 calc(var(--mm) * 1.5); --gs-button-fw: calc(var(--gs-step) * 1.6); }
";

pub const STYLE: Style = Style { sheets: &[SHEET], letters: [5.2, 6.4], look: &[LOOK] };
