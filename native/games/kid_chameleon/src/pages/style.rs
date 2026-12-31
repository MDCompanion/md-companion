// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: plain, and in the letters of the game's opening story, on black and without a frame.

pub const STYLE: &str = "
.kid, .kid .rest { display: flex; flex-direction: column; width: 100%; min-width: 0; gap: calc(var(--mm) * 0.6); }
.kid, .kid-map { font-size: calc(var(--mm) * 5); line-height: 1.2; }
.kid p { margin: 0; }
.kid strong { color: #ffc74d; font-weight: bold; }
.kid b { font-weight: bold; }
.kid .clue { color: #8fd0ff; }
.kid .line { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0 1em; }
.kid .move { display: flex; align-items: flex-start; gap: .5em; }
.kid .move.both { flex-wrap: wrap; }
.kid .key { flex: none; min-width: 1.3em; padding: 0 .15em; text-align: center; color: #000000; background: #ffe25b; border-radius: .2em; }
.kid .power { display: flex; gap: 0 .5em; border-left: 3px solid transparent; padding-left: .3em; }
.kid .power.ready { border-left: 3px solid #5dff8a; }
.kid .power.beside { border-left: none; padding-left: 0; }
.kid .power.ready .then, .kid .power.ready .what { color: #5dff8a; }
.kid .cost { flex: none; width: 1.6em; color: #ffe25b; }
.kid .buys { flex: 1; min-width: 0; }
.kid-tap { flex: none; min-height: calc(var(--mm) * 12); box-sizing: border-box; padding: 0 calc(var(--mm) * 3); font-size: calc(var(--mm) * 5); background: transparent; border: 2px solid #b8c4d8; border-radius: .2em; white-space: nowrap; }
.kid-tap.on { border-color: #ffe25b; background: #263044; }
.kid-map { display: flex; flex-direction: column; height: 100%; gap: calc(var(--mm) * 1); }
.kid-map .taps { display: flex; gap: calc(var(--mm) * 2); flex: none; }
.kid-map .gap { flex: 1; }
.kid-map .room { flex: 1; min-height: 0; font-family: plain; font-weight: bold; }
.kid-map .keys { display: flex; flex-wrap: wrap; gap: .1em 1em; flex: none; }
.kid-map .item, .kid .way { display: flex; align-items: center; gap: .5em; }
.badge { flex: none; box-sizing: border-box; min-width: 1.35em; height: 1.35em; line-height: 1.35em; border-radius: 1em; text-align: center; font-weight: bold; font-family: plain; color: #000000; }
.badge.flag { background: #5dff8a; }
.badge.pad { background: #ffe25b; }
.badge.arrive { background: #000000; color: #ffe25b; border: 2px solid #ffe25b; line-height: 1.2em; }
.badge.secret { background: #ff8df0; }
.badge.hidden { background: #ff9a5a; border-radius: 0; min-width: 1em; height: 1em; }
.badge.helmet { background: #8fd0ff; }
.badge.prize { background: #ffffff; }
.kid .grid { display: grid; grid-template-columns: repeat(13, 1fr); gap: calc(var(--mm) * 0.6); }
.kid .side { grid-column: 1 / -1; }
.kid .cell { display: flex; align-items: center; justify-content: center; min-width: 0; height: calc(var(--mm) * 6.4); padding: 0; color: #ffffff; line-height: 1; font-size: calc(var(--mm) * 4.6); text-align: center; background: #263044; border: 2px solid #263044; border-radius: .15em; }
.kid .cell.picked { border-color: #ffffff; }
.kid .cell.ahead { border-color: #5dff8a; color: #5dff8a; }
.kid .cell.here { background: #ffe25b; color: #000000; }
.kid .to { flex: 1; }
.kid .way.head { color: #ffc74d; }
.kid .left { color: #5dff8a; }
.kid .way.head .left { color: #ffc74d; }
";

pub const LOOK: &str = "
.look .kid, .look .kid-map { line-height: 1.3; }
.look .kid strong { font-size: var(--gs-head); }
.look .kid-map .room, .look .badge { font-family: game; font-size: var(--gs-body); }
.look .badge:not(.hidden) { padding: 0 .1em 0 .2em; }
.look .badge.arrive { color: #ffe25b; border: .075em solid #ffe25b; }
.look .kid strong, .look .kid .clue, .look .kid .cost, .look .kid .way.head, .look .kid .way.head .left { color: var(--gs-text); }
.look .kid .way.head { border-bottom: 2px solid var(--gs-text); }
.look .kid .key, .look .kid-tap, .look .kid .cell { background: var(--gs-back); color: var(--gs-text); border: 2px solid var(--gs-text); border-radius: 0; }
.look .kid-tap.on, .look .kid .cell.picked { background: var(--gs-text); color: var(--gs-back); border-color: var(--gs-text); }
.look .kid .cell.ahead { border-color: #5dff8a; color: #5dff8a; }
.look .kid .cell.ahead.picked { background: #5dff8a; color: #000000; border: calc(var(--mm) * 0.8) solid var(--gs-text); }
.look .kid .cell.here { background: #ffe25b; color: #000000; border-color: #ffe25b; }
.look .kid .cell.here.picked { background: #ffe25b; color: #000000; border: calc(var(--mm) * 0.8) solid var(--gs-text); }
.themed .pp-nav .pp-name, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-light); frame: none; }
";
