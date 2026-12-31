// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: plain, and in the letters of the game's menus and the frame round the special item.

pub const STYLE: &str = "
.cv { display: flex; flex-direction: column; width: 100%; min-width: 0; gap: .32em; font-size: calc(var(--mm) * 5); line-height: 1.34; }
.cv h3 { margin: 0 0 .15em; color: #e5c691; font-size: 1.25em; line-height: 1.4; font-weight: bold; }
.cv .stat { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 .65em; justify-content: space-between; }
.cv b { font-weight: bold; }
.cv .meter { display: flex; gap: 3px; height: .56em; }
.cv .meter i { display: block; flex: 1; box-sizing: border-box; border: 1px solid #58606c; }
.cv .meter i.on { background: #e16a60; border-color: #e16a60; }
.cv.narrow .meter { gap: 1px; }
.cv .foe .meter { height: .9em; }
.cv .hits { display: flex; flex-wrap: wrap; gap: 0 1.2em; }
.cv-map { display: flex; flex-direction: column; height: 100%; }
.cv-line { flex: none; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 calc(var(--mm) * 2); min-height: calc(var(--mm) * 7);font-size: calc(var(--mm) * 5); white-space: nowrap; }
.cv-room { flex: 1; min-height: 0; font-family: plain; font-weight: bold; }
.cv-words { flex: none; font-size: calc(var(--mm) * 5); line-height: 1.15; }
.cv-taps { display: flex; gap: calc(var(--mm) * 2); padding-top: calc(var(--mm) * 1.2); }
.cv-tap { flex: 1; min-height: calc(var(--mm) * 12); box-sizing: border-box; font-size: calc(var(--mm) * 5); color: #e5c691; background: #1c1a10; border: 2px solid #e5c691; border-radius: 4px; white-space: nowrap; }
.cv-tap.on { color: #5dff8a; border-color: #5dff8a; }
.cv-key { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 0.4) calc(var(--mm) * 3); padding-top: calc(var(--mm) * 1); }
.cv-key .line { display: flex; white-space: nowrap; }
.cv-key b { min-width: 1.35em; margin-right: .35em; text-align: center; border-radius: 1em; color: #000000; background: #ffe25b; font-weight: bold; font-family: plain; }
.cv-key b.way { background: #5dff8a; }
.cv-table { display: flex; flex-direction: column; height: 100%; }
.cv-table .table { flex: 1; min-height: 0; }
.cv-empty { font-size: calc(var(--mm) * 5); line-height: 1.34; }
";

pub const LOOK: &str = "
.look .cv b, .look .cv h3 { font-size: var(--gs-head); }
.look .cv h3 { color: var(--gs-metal); }
.look .cv .meter i { border-color: var(--gs-light); }
.look .cv .meter i.on { background: var(--gs-life); border-color: var(--gs-life); }
.look .cv-room, .look .cv-key b { font-family: game; font-size: var(--gs-body); }
.look .cv-tap { color: var(--gs-text); background: var(--gs-back); border: 2px solid var(--gs-metal); border-radius: 0; }
.look .cv-tap.on { color: #5dff8a; border-color: #5dff8a; }
.look .cv-key b.tile { box-sizing: border-box; padding: 0 .15em 0 .25em; }
.themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); }
";
