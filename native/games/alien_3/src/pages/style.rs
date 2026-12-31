// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: plain, and in the green capitals of the game's options screen on black. That screen has no boxes.

pub const STYLE: &str = "
.a3 { display: flex; flex-direction: column; box-sizing: border-box; height: 100%; gap: calc(var(--mm) * 2); font-size: calc(var(--mm) * 4); color: #c5e7e0; }
.head { display: flex; align-items: center; justify-content: space-between; gap: calc(var(--mm) * 2); }
.head .level { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: bold; }
.head .tools { display: flex; gap: calc(var(--mm) * 2); }
.rescue { display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: calc(var(--mm) * 2); }
.a3 button { white-space: nowrap; color: #abffd0; background: #102a29; border: 1px solid #589a86; border-radius: calc(var(--mm) * 1.5); padding: 0 calc(var(--mm) * 3); min-height: calc(var(--mm) * 12); }
.a3 button.on { border-color: #ffd581; }
.map { flex: 1; min-height: 0; min-width: 0; }
.status { display: grid; grid-template-columns: 1fr; align-content: start; overflow: auto; }
.status.two { grid-template-columns: 1fr 1fr; }
.status h3 { margin: 0; font-size: calc(var(--mm) * 5); font-weight: bold; }
.status.two h3 { grid-column: 1 / -1; }
.row { display: flex; align-items: center; justify-content: space-between; gap: calc(var(--mm) * 2); padding: calc(var(--mm) * 2) calc(var(--mm) * 3); border-left: calc(var(--mm) * 0.7) solid #57cc99; background: #11262a; }
.row b { font-size: calc(var(--mm) * 6); font-weight: bold; color: #9bffb1; }
.row.held { border-left: calc(var(--mm) * 0.7) solid #ffd581; }
.row.held b, .row.low b { color: #ffd581; }
.body { flex: 1; min-height: 0; display: flex; gap: calc(var(--mm) * 1.5); }
.body.under { flex-direction: column; }
.key { flex: none; display: flex; flex-direction: column; gap: calc(var(--mm) * 0.4); overflow: hidden; }
.body.under .key { display: grid; grid-template-columns: 1fr 1fr; }
.a3 .key button { flex-direction: row; flex: 0 1 calc(var(--mm) * 10); height: calc(var(--mm) * 10); display: flex; align-items: center; gap: calc(var(--mm) * 1.5); min-height: 0; padding: 0 calc(var(--mm) * 1.5); text-align: left; }
.key .name { flex: 1; white-space: nowrap; }
.a3 .key button.off { color: #5d7773; background: #081414; }
.key .off .swatch { opacity: 0.3; }
.swatch { width: calc(var(--mm) * 3.6); height: calc(var(--mm) * 3.6); }
";

pub const LOOK: &str = "
.themed .pp-nav .pp-name, .themed .pp-nav .pp-chev, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); }
.look .a3 { color: var(--gs-text); font-size: var(--gs-body); }
.look .status h3, .look .head .level { font-size: var(--gs-head); font-weight: normal; color: var(--gs-text); }
.look .row { background: transparent; border-left: calc(var(--mm) * 0.7) solid var(--gs-text); }
.look .row span { color: var(--gs-text); opacity: 0.8; }
.look .row b { font-size: var(--gs-large); font-weight: normal; }
.look .head button { color: var(--gs-text); background: var(--gs-back); }
.look .key, .look .key button { font-size: var(--gs-small); }
";
