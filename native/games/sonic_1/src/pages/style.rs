// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look, plain and in the game's own letters and colours. The game draws no windows, so buttons and the bottom
//! row have plain borders.

pub const STYLE: &str = "
.s1 { display: flex; flex-direction: column; width: 100%; height: 100%; font-size: calc(var(--mm) * 5); line-height: 1.45; color: #cfdef2; }
.s1 h3 { margin: 0; color: #ffda52; font-size: calc(var(--mm) * 5.5); font-weight: 700; }
.s1 p { margin: 0; max-width: 100%; text-align: center; }
.s1-status { overflow: auto; }
.s1-status b { color: #ffda52; font-weight: 700; }
.s1-status .row { display: flex; justify-content: space-between; flex-wrap: wrap; padding: calc(var(--mm) * 1) 0; border-bottom: 1px solid #344762; }
.s1-status strong { color: #ffffff; font-weight: 700; }
.s1-status .warning strong { color: #ff956e; }
.s1-status .good strong { color: #5dff8a; }
.s1.act { overflow: hidden; line-height: 1.3; }
.s1 .top { flex: none; display: flex; justify-content: space-between; align-items: center; gap: calc(var(--mm) * 2); padding-bottom: calc(var(--mm) * 1); }
.s1 .top span { white-space: nowrap; }
.s1 .top .low { color: #ff956e; font-weight: 700; }
.s1 .map { flex: 1; min-height: 0; font-family: plain; font-weight: bold; }
.s1 .key { flex: none; display: flex; flex-wrap: wrap; gap: calc(var(--mm) * .6) calc(var(--mm) * 4); padding-top: calc(var(--mm) * 1); }
.s1 .key .line { display: flex; align-items: center; gap: calc(var(--mm) * 1.2); }
.s1 .key b { flex: none; width: calc(var(--mm) * 5.6); height: calc(var(--mm) * 5.6); border-radius: calc(var(--mm) * 2.8); color: #000000; text-align: center; font-family: plain; font-weight: bold; font-size: calc(var(--mm) * 4.6); line-height: 1.2; background: #ffe13e; }
.s1 .key b.dot { width: calc(var(--mm) * 3.4); height: calc(var(--mm) * 3.4); border-radius: calc(var(--mm) * 1.7); }
.s1 .key b.stage { background: #ff9cf0; }
.s1 .key b.used { background: #8d97aa; }
.s1.page { align-items: center; justify-content: space-around; gap: calc(var(--mm) * 2); overflow: auto; line-height: 1.3; }
.s1 .huge { font-size: calc(var(--mm) * 12); line-height: 1.1; text-align: center; }
.s1 .good { color: #5dff8a; }
.s1 .gems { display: flex; gap: calc(var(--mm) * 2.5); padding: calc(var(--mm) * 1) 0; }
.s1 .gem { width: calc(var(--mm) * 8.5); height: calc(var(--mm) * 8.5); }
";

pub const LOOK: &str = "
.themed .pp-nav .pp-name, .themed .pp-nav .pp-chev, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-sky); border-radius: calc(var(--mm) * 1.4); frame: none; }
.themed .pp-list button.on { border-color: var(--gs-yellow); color: var(--gs-text); }
.look .s1 { color: var(--gs-text); line-height: 1.4; }
.look .s1 h3 { color: var(--gs-yellow); font-size: var(--gs-head); line-height: 1.4; }
.look .s1-status b { color: var(--gs-yellow); font-size: var(--gs-head); }
.look .s1-status .row { border-bottom: 1px solid var(--gs-sky); align-items: baseline; }
.look .s1-status span { color: var(--gs-yellow); }
.look .s1-status strong { color: var(--gs-text); font-size: var(--gs-large); }
.look .s1-status .warning strong { color: #ff956e; }
.look .s1-status .good strong { color: #5dff8a; }
.look .s1 .top, .look .s1 .key, .look .s1 p { line-height: 1.2; }
.look .s1 .huge { font-size: calc(var(--gs-body) * 2); line-height: 1; }
.look .s1 .good { color: #5dff8a; }
.look .s1 .map { font-family: game; font-weight: bold; }
.look .s1 .key b { font-family: game; font-size: calc(var(--mm) * 4.6); font-weight: bold; }
";
