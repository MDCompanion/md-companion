// SPDX-License-Identifier: GPL-3.0-only
//! Opening messages, names and headings follow the theme. Longer descriptions and figures use plain letters.

pub const STYLE: &str = "
.tje { height: 100%; width: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.6); font-size: calc(var(--mm) * 5.2); line-height: 1.2; color: #ece7ff; }
.tje .room { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: var(--mm); }
.tje .wait { flex: none; padding: calc(var(--mm) * 4); }
.tje .text, .tje .figure, .tje .column { font-family: plain; }
.tje .text, .tje .pair, .tje .kind, .tje .food, .tje .beside, .tje .entry, .tje .wraps, .tje .ship, .tje .bar { flex: none; }
.tje .pair { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; column-gap: calc(var(--mm) * 2); }
.tje .half { flex: 1 1 0; display: flex; gap: calc(var(--mm) * 1.5); white-space: nowrap; }
.tje .head { font-size: calc(var(--mm) * 6.4); }
.tje .one { color: #ff8a7a; }
.tje .two { color: #ffc83d; }
.tje .orange { color: #ff9f3a; }
.tje .gain { color: #8be9a0; }
.tje .loss { color: #ffaaa5; }
.tje .mixed { color: #ffd76a; }
.tje .note { padding-left: calc(var(--mm) * 3); }
.tje .danger { background: #8a1420; color: #ffffff; padding: 0 var(--mm); }
.tje .beside { display: flex; align-items: flex-start; gap: calc(var(--mm) * 4.5); }
.tje .strip { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: var(--mm); }
.tje .entry { display: flex; align-items: flex-start; gap: calc(var(--mm) * 1.8); }
.tje .inner { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }
.tje .wraps { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 2); }
.tje .held { display: flex; align-items: center; gap: var(--mm); }
.tje .wrap { flex: none; }
.tje .ship { display: flex; gap: var(--mm); }
.tje .piece { flex: 1 1 0; height: calc(var(--mm) * 6.5); box-sizing: border-box; display: flex; align-items: center; justify-content: center; border: 2px solid #8a5ad0; background: #120a2c; font-family: plain; }
.tje .piece.found { background: #45b36b; border-color: #45b36b; }
.tje .piece.here { border-color: #ffd76a; color: #ffd76a; }
.tje .bar { display: flex; height: calc(var(--mm) * 2.4); background: #3a2a5c; }
.tje .fill { height: 100%; background: #45b36b; }
.tje .low .fill { background: #ffaaa5; }
.tje .kind, .tje .food { display: flex; align-items: center; gap: var(--mm); }
.tje .who { flex: 1 1 0; min-width: 0; display: flex; gap: var(--mm); }
.tje .column { flex: none; min-width: calc(var(--mm) * 14); text-align: right; }
.tje .food .column { text-align: left; min-width: calc(var(--mm) * 9); }
.tje .controls { flex: none; display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 1.2); }
.tje button { min-height: calc(var(--mm) * 12); min-width: calc(var(--mm) * 12); box-sizing: border-box; display: flex; align-items: center; justify-content: center; gap: var(--mm); padding: 0 calc(var(--mm) * 2.4); background: #261d46; color: #ffffff; border: 2px solid #6b58b8; border-radius: calc(var(--mm) * 1.2); }
.tje button.on { border-color: #ffd76a; color: #ffd76a; }
.tje .title { flex: none; white-space: nowrap; }
.tje .land { flex: 1 1 0; min-height: calc(var(--mm) * 24); display: flex; gap: var(--mm); }
.tje .picture { flex: 1 1 0; min-width: 0; height: 100%; background: #07060f; }
.tje .key { flex: none; width: calc(var(--mm) * 36); overflow: auto; display: flex; flex-direction: column; gap: var(--mm); }
.tje .key .row { flex: none; display: flex; align-items: center; gap: var(--mm); }
.tje .key .sign { flex: none; width: calc(var(--mm) * 5); height: calc(var(--mm) * 5); }
.tje .key .text { flex: 1 1 0; min-width: 0; }
.tje .tick { flex: none; width: calc(var(--mm) * 4); height: calc(var(--mm) * 4); border: 2px solid #6b58b8; }
.tje .tick .sign { width: 100%; height: 100%; }
";

pub const LOOK: &str = "
.look .tje { color: var(--gs-text); }
.look .tje .orange, .look .tje .title { color: var(--gs-orange, var(--gs-text)); }
.look .tje button, .look .tje .tick { background: var(--gs-back); color: var(--gs-text); border: 2px solid var(--gs-purple, var(--gs-text)); border-radius: 0; }
.look .tje button { border-color: transparent; frame: var(--gs-button-fw); }
.look .tje button.on { color: var(--gs-orange, var(--gs-text)); border-color: var(--gs-orange, var(--gs-text)); }
.look .tje .piece { background: var(--gs-back); border-color: var(--gs-purple, var(--gs-text)); }
.look .tje .piece.found { background: #45b36b; border-color: #45b36b; }
.look .tje .piece.here { border-color: #ffd76a; }
.look .tje .bar { box-sizing: border-box; background: var(--gs-back); border: 1px solid var(--gs-purple, var(--gs-text)); }
.look .tje .picture { background: var(--gs-back); border: 2px solid var(--gs-purple, var(--gs-text)); }
";
