// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: plainly, and in the game's own look (`crate::look`). Nothing is smaller than the plain letters: on a
//! handheld's second screen a size under them is too small to read. A marked row is the menu's own white bar with dark
//! letters.

use mdpages::Style;

const SHEET: &str = "
.rop { width: 100%; height: 100%; overflow: auto; display: flex; flex-direction: column; font-size: calc(var(--mm) * 5.2); line-height: 1.3; gap: 0.55em; color: #f4e7c9; }
.rop > * { flex: none; }
.rop b { color: #ffd078; font-weight: 700; }
.rop .many { display: grid; gap: 0.5em 0.8em; }
.rop .list { display: grid; gap: 0.25em; }
.rop .of1 { grid-template-columns: 1fr; }
.rop .of2 { grid-template-columns: repeat(2, 1fr); }
.rop .of3 { grid-template-columns: repeat(3, 1fr); }
.rop .of4 { grid-template-columns: repeat(4, 1fr); }
.rop .stock { display: flex; justify-content: space-between; gap: 0.25em; flex-wrap: wrap; border-bottom: 1px solid #485d56; }
.rop .heading { display: flex; justify-content: space-between; align-items: center; gap: 0.4em; }
.rop .bar { display: flex; gap: 0.35em; flex-wrap: wrap; }
.rop button { box-sizing: border-box; justify-content: center; color: #f4e7c9; background: #193c39; border: 1px solid #518276; border-radius: 0.3em; min-height: calc(var(--mm) * 12); min-width: calc(var(--mm) * 12); padding: 0.3em 0.65em; text-align: left; }
.rop .heading button { min-height: calc(var(--mm) * 9); padding: 0.1em 0.65em; }
.rop button.on, .rop .row.on { color: #132427; background: #91d5be; }
.rop .bar.tight { gap: 0.2em; }
.rop .bar.tight button { padding: 0.3em 0.35em; }
.rop .chart { flex: 1 1 0; min-height: calc(var(--mm) * 18); width: 100%; display: flex; }
.rop .chart canvas { flex: 1; }
.rop .meter { width: 100%; height: 0.28em; background: #2a3940; margin: 0.25em 0; }
.rop .members { line-height: 1.15; row-gap: 0.3em; }
.rop .members .meter { margin: 0 0 0.15em; }
.rop .stock.gauge { border-bottom: none; }
.rop .meter .fill { height: 100%; background: #76ceb1; }
.rop .row { display: grid; box-sizing: border-box; gap: 0 0.5em; width: 100%; padding: 0.12em 0.3em; border-bottom: 1px solid #485d56; line-height: 1.12; }
.rop .then { line-height: 1.3; }
.rop button.row { min-height: calc(var(--mm) * 8); align-items: center; margin: 0 0 0.1em; }
.rop button.ringrow { min-height: calc(var(--mm) * 7); padding: 0.04em 0.3em; }
.rop button.tick { display: block; }
.rop .row.on b { color: #132427; }
.rop .right { text-align: right; }
.rop .table > .head { padding: 0.25em 0 0.1em; }
.rop .ringrow { grid-template-columns: 7.8em 1fr; }
.rop .spell { grid-template-columns: 6em 1fr 5em 5.6em; padding: 0.06em 0.3em; }
.rop .learn { grid-template-columns: 6em 1fr 5em; border-bottom: none; }
.rop .taught { display: flex; justify-content: space-between; gap: 0.5em; padding: 0 0.3em 0.12em; line-height: 1.12; border-bottom: 1px solid #485d56; }
.rop .foe { grid-template-columns: 1fr 2em 5.4em 5.2em 4.6em; }
.rop .best { grid-template-columns: 1fr 6em 4.4em 5.2em; }
.rop .sale { grid-template-columns: 1fr 4em; }
.rop .then { grid-template-columns: 1fr 7em 1.2em 7em; }
.rop .list button { min-height: calc(var(--mm) * 8); padding: 0.1em 0.65em; }
";

const LOOK: &str = "
.look .rop { color: var(--gs-text); gap: calc(var(--gs-step) * 1.5); font-size: var(--gs-body); }
.look .rop b { color: var(--gs-text); font-weight: normal; }
.look .rop .head { color: var(--gs-yellow); font-size: var(--gs-head); }
.look .rop .stock, .look .rop .row, .look .rop .taught { border-bottom: 2px solid var(--gs-stone); }
.look .rop .learn, .look .rop .stock.gauge { border-bottom: none; }
.look .rop .meter { height: calc(0.28em + 4px); background: var(--gs-back); border: 2px solid var(--gs-stone); }
.look .rop .meter .fill { background: var(--gs-red); }
.look .rop .meter.power .fill { background: var(--gs-yellow); }
.look .rop button { background: var(--gs-back); color: var(--gs-text); border: 2px solid var(--gs-stone); border-radius: 0; }
.look .rop .row.on, .look .rop .row.on b, .look .rop button.on { background: var(--gs-text); color: var(--gs-back); }
.themed .pp-nav .pp-name, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-stone); frame: none; }
";

pub const STYLE: Style = Style { sheets: &[SHEET], letters: [5.2, 6.4], look: &[LOOK] };
