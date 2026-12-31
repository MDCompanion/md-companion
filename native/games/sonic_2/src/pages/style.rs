// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look, plain and in the game's own letters and colours. The game draws no boxes, so buttons are outlined in a
//! lighter blue of Sonic's.

pub const STYLE: &str = "
.s2 { height: 100%; display: flex; flex-direction: column; align-items: center; gap: calc(var(--mm) * 2); overflow: auto; font-size: calc(var(--mm) * 5); line-height: 1.3; }
.s2 h3 { margin: 0; color: #ffdb56; font-size: calc(var(--mm) * 5.5); font-weight: 700; }
.s2 p { margin: 0; max-width: 100%; text-align: center; }
.s2 .scores { display: grid; grid-template-columns: auto auto; gap: calc(var(--mm) * 2) calc(var(--mm) * 4); }
.s2 .scores span, .s2 .scores b { white-space: nowrap; }
.s2 .scores b { color: #ffdb56; text-align: right; font-weight: 700; }
.s2 .empty, .s2 .scores b.empty { color: #ff8787; }
.s2 .good, .s2 .scores b.good { color: #5dff8a; }
.s2 .air.low { color: #ff956e; border: 2px solid #ff956e; border-radius: 4px; padding: 0 calc(var(--mm) * 2); font-weight: 700; }
.s2.act { gap: 0; overflow: hidden; }
.s2 .top { flex: none; align-self: stretch; display: flex; justify-content: space-between; align-items: center; gap: calc(var(--mm) * 2); padding-bottom: calc(var(--mm) * 1); }
.s2 .top span { white-space: nowrap; }
.s2 .room { flex: 1; min-height: 0; align-self: stretch; font-family: plain; font-weight: bold; }
.s2 .taps { flex: none; align-self: stretch; display: flex; gap: calc(var(--mm) * 2); padding-top: calc(var(--mm) * 1.5); }
.s2 .tap { min-height: calc(var(--mm) * 12); box-sizing: border-box; padding: 0 calc(var(--mm) * 6); white-space: nowrap; background: #12305c; border: 2px solid #6aa0e0; border-radius: 4px; }
.s2 .taps .tap { flex: 1; padding: 0 calc(var(--mm) * 1); }
.s2 .tap.on { border-color: #5dff8a; color: #5dff8a; }
.s2 .key { flex: none; align-self: stretch; display: flex; flex-wrap: wrap; gap: calc(var(--mm) * .6) calc(var(--mm) * 4); padding-top: calc(var(--mm) * 1); }
.s2 .key .line { display: flex; align-items: center; gap: calc(var(--mm) * 1.2); }
.s2 .key b { flex: none; width: calc(var(--mm) * 5.6); height: calc(var(--mm) * 5.6); border-radius: calc(var(--mm) * 2.8); color: #000000; text-align: center; font-family: plain; font-weight: bold; font-size: calc(var(--mm) * 4.6); line-height: 1.2; background: #ffe13e; }
.s2 .key b.dot { width: calc(var(--mm) * 3.4); height: calc(var(--mm) * 3.4); border-radius: calc(var(--mm) * 1.7); }
.s2 .key b.stage { background: #ff9cf0; }
.s2 .key b.behind { background: #66e0ff; }
.s2 .key b.breaks { background: #ffa35c; }
.s2.page { justify-content: space-around; }
.s2 .scores { align-items: center; }
.s2.page .scores { row-gap: calc(var(--mm) * .6); }
.s2 .huge { font-size: calc(var(--mm) * 12); line-height: 1.1; }
.s2 .pips { display: flex; gap: calc(var(--mm) * 1.5); align-self: stretch; }
.s2 .pips i { display: block; flex: 1; height: calc(var(--mm) * 6); border: 2px solid #ff8787; box-sizing: border-box; }
.s2 .pips i.on { background: #ff5a4a; }
.s2 .gems { display: flex; gap: calc(var(--mm) * 2.5); padding: calc(var(--mm) * 1) 0; }
.s2 .gem { width: calc(var(--mm) * 8.5); height: calc(var(--mm) * 8.5); }
";

pub const LOOK: &str = "
.themed .pp-nav .pp-name, .themed .pp-nav .pp-chev, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-sky); border-radius: calc(var(--mm) * 1.4); frame: none; }
.themed .pp-list button.on { border-color: var(--gs-yellow); color: var(--gs-text); }
.look .s2 { line-height: 1.4; }
.look .s2 h3 { color: var(--gs-yellow); font-size: var(--gs-head); line-height: 1.4; }
.look .s2 .scores span { color: var(--gs-yellow); }
.look .s2 .scores b { font-size: var(--gs-large); line-height: 1.2; color: var(--gs-text); }
.look .s2 .scores b.empty { color: #ff956e; }
.look .s2 .scores b.good { color: #5dff8a; }
.look .s2 .top, .look .s2 .tap, .look .s2 .key, .look .s2 p { line-height: 1.2; }
.look .s2 .tap { border-color: var(--gs-sky); }
.look .s2 .tap.on { border-color: #5dff8a; }
.look .s2 .huge { font-size: calc(var(--gs-body) * 3); line-height: 1; }
/* The wider letters in a narrow column: what does not fit side by side goes on the next line, not off the page. */
.look .s2 .top, .look .s2 .taps { flex-wrap: wrap; }
.look .s2 .scores span, .look .s2 .scores b { white-space: normal; }
.look .s2 .room { font-family: game; font-weight: bold; }
.look .s2 .key b { font-family: game; font-size: calc(var(--mm) * 4.6); font-weight: bold; }
";
