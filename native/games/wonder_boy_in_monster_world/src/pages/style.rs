// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look, and the game's own letters, frame and colours for the look in the game's style.

use mdpages::gamestyle::StyleFacts;
use mdpages::Style;

const LAST_CODE: usize = 0x7a;
/// The frame of the status bar's message box: tiles $78E, $78F and $7B6 on the window plane in line 0.
const FRAME: [u16; 9] = [0x878f, 0x87b6, 0x8f8f, 0x878e, 0x8020, 0x8f8e, 0x978f, 0x97b6, 0x9f8f];

/// The font is ASCII from tile 0. The codes left out hold other pictures.
fn letter(code: usize) -> Option<char> {
    let other = matches!(code, 0x3c | 0x3e | 0x5c..=0x60);
    (code > 0x20 && code <= LAST_CODE && !other).then_some(code as u8 as char)
}

/// The Japanese font has no small letters: other pictures lie at $61 to $7A.
fn capital(code: usize) -> Option<char> {
    letter(code).filter(|c| !c.is_ascii_lowercase())
}

pub const FACTS: StyleFacts = StyleFacts {
    text: 15,
    back: 1,
    frame: Some(FRAME),
    accents: &[("heart", 0, 11), ("gold", 1, 15)],
    ..StyleFacts::new(0, LAST_CODE, letter)
};

pub const KANA_FACTS: StyleFacts = StyleFacts { letter: capital, capitals: true, ..FACTS };

const SHEET: &str = "
.wb { height: 100%; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.7); overflow: auto; font-size: calc(var(--mm) * 5); line-height: 1.16; color: #f3f5ff; }
.wb > * { flex: none; }
.wb .choice > * { flex: none; }
.wb h3, .wb .prominent { margin: 0; font-weight: bold; font-size: calc(var(--mm) * 6.2); line-height: 1.14; }
.wb .quiet { color: #c5c9d5; }
.wb .gold { color: #ffde77; }
.wb .good { color: #92eab0; }
.wb .bad { color: #ff9c92; }
.wb .line { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: calc(var(--mm) * 1.7); }
.wb .item { display: flex; align-items: center; gap: calc(var(--mm) * 1.7); min-width: 0; }
.wb .caption { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.5); min-width: 0; }
.wb .grow { flex: 1 1 0; }
.wb button { flex: none; min-width: calc(var(--mm) * 12); min-height: calc(var(--mm) * 12.2); padding: calc(var(--mm) * 1.5) calc(var(--mm) * 2.2); border: 2px solid #7988a3; background: #252c3a; color: #f3f5ff; white-space: nowrap; }
.wb button.on { border-color: #ffde77; color: #ffde77; background: #423522; }
.wb .actions { flex: none; display: flex; gap: calc(var(--mm) * 1.7); }
.wb .actions button { flex: 1 1 0; }
.wb .pair { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 1.7); }
.wb .pair.one { grid-template-columns: 1fr; }
.wb .pair.four { grid-template-columns: 1fr 1fr 1fr 1fr; }
.wb .scores { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: calc(var(--mm) * 1.7); }
.wb .scores.one { grid-template-columns: 1fr; }
.wb .score, .wb .quick, .wb .enemy, .wb .record, .wb .inventory .item { background: #1c1d27; padding: calc(var(--mm) * 2.2); }
.wb .score { display: flex; flex-direction: column; align-items: center; padding: calc(var(--mm) * 1.2); }
.wb .value { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: calc(var(--mm) * 0.9); }
.wb .selected { display: flex; align-items: center; gap: calc(var(--mm) * 4); background: #1c1d27; padding: calc(var(--mm) * 3); }
.wb .choice, .wb .stock, .wb .empty { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.7); }
.wb .empty { align-items: center; text-align: center; }
.wb .hearts { display: grid; grid-template-columns: repeat(8, auto); gap: calc(var(--mm) * 0.65); }
.wb .heart { width: calc(var(--mm) * 6.8); height: calc(var(--mm) * 6.8); }
.wb .life { display: flex; align-items: center; gap: calc(var(--mm) * 1.7); }
.wb .warning { color: #ffd9c9; background: #661d20; text-align: center; padding: calc(var(--mm) * 0.8); }
.wb .quest { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); background: #302314; border-left: calc(var(--mm) * 0.9) solid #ffde77; padding: calc(var(--mm) * 1.5) calc(var(--mm) * 2.2); }
.wb .notes { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 2); }
.wb .key { width: calc(var(--mm) * 10); text-align: center; line-height: 1.38; font-weight: bold; font-size: calc(var(--mm) * 6.2); color: #ffffff; background: #6e4936; }
.wb .key.a { background: #994038; }
.wb .key.b { background: #1f624d; }
.wb .key.c { background: #324b91; }
.wb .icon { flex: none; }
.wb .enemy { padding: calc(var(--mm) * 1.2) calc(var(--mm) * 2.2); }
.wb .gauge { width: 100%; height: calc(var(--mm) * 3.5); }
.wb .enemy.alone { grid-column: 1 / -1; }
.wb .geargrid .item { justify-content: flex-start; text-align: left; }
.wb .geargrid.four .item { justify-content: center; }
.wb .inventory .item { min-height: calc(var(--mm) * 13); }
.wb .answer { text-align: center; padding: calc(var(--mm) * 1.7); background: #242630; }
.wb .stock button { display: flex; flex-direction: row; align-items: center; gap: calc(var(--mm) * 1.7); text-align: left; white-space: normal; }
.wb .stock .right { align-items: flex-end; text-align: right; }
.wb .pager button { flex: 0 1 34%; }
.wb .pager span { flex: 1 1 0; text-align: center; }
.wb .pager { align-items: center; }
.wb .map { flex: 1 1 0; min-height: calc(var(--mm) * 20); width: 100%; }
.wb .diamond { width: calc(var(--mm) * 3.5); height: calc(var(--mm) * 3.5); }
.wb .label { display: flex; align-items: center; gap: calc(var(--mm) * 1.7); }
";

/// In the game's style the letters, colours and frame are the game's. The frame is drawn over a button's edge, so the
/// chosen one drops it for a gold line, which also shows on a button that holds only a picture.
const LOOK: &str = "
.look .wb { color: var(--gs-text); }
.look .wb h3, .look .wb .prominent, .look .wb .key { font-size: var(--gs-head); }
.look .wb .quiet { color: var(--gs-text); }
.look .wb h3, .look .wb .gold, .look .wb button.on { color: var(--gs-gold); }
.look .wb .score, .look .wb .quick, .look .wb .enemy, .look .wb .record, .look .wb .inventory .item, .look .wb .selected, .look .wb .answer { background: var(--gs-back); border: 2px solid var(--gs-light); border-radius: 0; }
.look .wb .quest { background: var(--gs-back); border: 2px solid var(--gs-gold); border-radius: 0; }
.look .wb button { background: var(--gs-back); color: var(--gs-text); border: 4px solid transparent; border-radius: 0; frame: calc(var(--gs-step) * 1.6); }
.look .wb .geargrid button, .look .wb .stock button { frame: var(--gs-button-fw); }
.look .wb button.on { color: var(--gs-gold); border-color: var(--gs-gold); frame: none; }
.look .wb .key:not(.a):not(.b):not(.c) { background: var(--gs-back); color: var(--gs-gold); border: 2px solid var(--gs-gold); }
";

pub const STYLE: Style = Style { sheets: &[SHEET], letters: [5.0, 6.2], look: &[LOOK] };
