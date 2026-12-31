// SPDX-License-Identifier: GPL-3.0-only
//! A sheet of comic paper in our own drawing: black ink, yellow caption boxes for the headings, white boxes for what
//! can be pressed. In the game's own look the words are in the lettering of its balloons.

pub const STYLE: &str = "
.cz { box-sizing: border-box; height: 100%; overflow: auto; display: flex; flex-direction: column; gap: calc(var(--mm) * 0.7); padding: calc(var(--mm) * 1.5) calc(var(--mm) * 2); background: #eee6d0; color: #100e14; font-size: calc(var(--mm) * 4.6); line-height: calc(var(--mm) * 5.8); }
.cz h3 { flex: none; align-self: flex-start; margin: 0; padding: 0 calc(var(--mm) * 2); background: #ffd800; border: 1px solid #100e14; font-size: calc(var(--mm) * 5.4); font-weight: 800; line-height: calc(var(--mm) * 7); }
.cz .row { flex: none; display: flex; justify-content: space-between; gap: calc(var(--mm) * 4); font-weight: 600; }
.cz .row span { flex: 1 1 auto; }
.cz .row b { flex: none; text-align: right; }
.cz .keys { flex: none; display: flex; gap: calc(var(--mm) * 1.5); font-weight: 600; }
.cz .key { flex: 1 1 0; min-width: 0; display: flex; gap: calc(var(--mm) * 2); }
.cz kbd { flex: none; padding: 0 calc(var(--mm) * 1.4); background: #fff; border: 1px solid #100e14; border-radius: calc(var(--mm) * 1.5); font-weight: 700; text-align: center; }
.cz .cost { color: #a81a12; }
.cz .gain { color: #14713a; }
.cz .note { flex: none; color: #3f3b36; }
.cz .bar { flex: none; height: calc(var(--mm) * 4); background: #fff; border: 1px solid #100e14; }
.cz .bar i { display: block; height: 100%; background: #22a04a; }
.cz .bar i.low { background: #d6281e; }
.czpage { width: 100%; height: 100%; }
";

/// The lettering has no frame, so the pages keep the room of one.
pub const LOOK: &str = "
.look { frame: none; padding: 0; }
.look .cz h3 { font-size: var(--gs-head); }
.look .cz b, .look .cz kbd { font-weight: normal; }
.look .cz { background: var(--gs-back); color: var(--gs-text); }
.look .cz h3, .look .cz kbd, .look .cz .bar { border: 1px solid var(--gs-text); }
.look .cz kbd, .look .cz .bar { background: var(--gs-back); }
.look .cz kbd { border-radius: 0; }
.look .cz .note { color: var(--gs-text); }
";
