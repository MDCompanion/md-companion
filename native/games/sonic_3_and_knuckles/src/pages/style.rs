// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look, plain and in the game's own letters and colours. The game draws no boxes, so buttons and figures are
//! outlined in a lighter blue of its sound test.

pub const STYLE: &str = "
.s3 { height: 100%; display: flex; flex-direction: column; color: #ffffff; font-size: calc(var(--mm) * 5.2); font-weight: 600; line-height: 1.15; }
.s3 p, .s3 h2 { margin: 0; font-size: 1em; }
.s3.status { align-items: center; text-align: center; color: #eef6ff; line-height: 1.3; }
.s3.status h2 { font-size: 1.15em; margin: .3em 0; }
.s3 .numbers { flex: none; align-self: stretch; display: grid; grid-template-columns: repeat(3, 1fr); gap: .3em; margin: .3em 0; }
.s3 .numbers div { display: flex; flex-direction: column; background: #132852; padding: .3em; border-bottom: 2px solid #478dea; }
.s3 .numbers b { font-size: 1.3em; color: #ffda58; }
.s3 .numbers .empty b { color: #ff867c; }
.s3 .guard { flex: none; display: flex; justify-content: center; align-items: center; gap: .5em; }
.s3 .guard b { font-size: 1.3em; color: #ffda58; }
.s3 .round { flex: 1; min-height: 0; align-self: stretch; margin: .3em 0; }
.s3 .legend { flex: none; }
.s3 .room { flex: 1; min-height: 0; font-family: plain; font-weight: bold; }
.s3 .line { flex: none; display: flex; justify-content: space-between; gap: .6em; padding-top: calc(var(--mm) * 1); white-space: nowrap; }
.s3 .part { display: flex; align-items: center; white-space: nowrap; }
.s3 i { flex: none; width: 1.3em; height: 1.3em; margin-right: .3em; border-radius: .65em; text-align: center; line-height: 1.3; color: #000000; font-family: plain; font-weight: bold; }
.s3 i.post { background: #7db4ff; }
.s3 i.end { background: #5dff8a; }
.s3 i.big { background: #ffda58; }
.s3 i.knuckles { background: #ff8a7a; }
.s3 i.breaks { background: #ffffff; }
.s3 i.top { background: #e8b0ff; }
.s3 .key { flex: none; display: grid; grid-template-columns: 1fr 1fr; gap: .15em .5em; padding-top: calc(var(--mm) * 1); }
.s3 .taps { flex: none; display: flex; gap: calc(var(--mm) * 2); padding-top: calc(var(--mm) * 1.2); }
.s3 button { min-height: calc(var(--mm) * 12); box-sizing: border-box; padding: 0 .5em; color: #ffffff; background: #132852; border: 2px solid #7db4ff; border-radius: .3em; white-space: nowrap; }
.s3 .taps button { flex: 1; }
.s3 button.on, .s3 button.now { background: #0c4a22; border-color: #5dff8a; }
.s3 button.wait { background: #5a2410; border-color: #ff9a5a; }
.s3 .guardian { flex: none; display: flex; flex-wrap: wrap; align-items: center;justify-content: space-between; gap: .5em; padding-top: calc(var(--mm) * 1); white-space: nowrap; }
.s3 .guardian b { font-size: 1.6em; line-height: 1; color: #ffda58; }
.s3.field { gap: calc(var(--mm) * 3); }
.s3.field.wide { flex-direction: row; }
.s3 .squares { flex: none; }
.s3 .left { flex: 1; min-width: 0; }
.s3 .count { display: flex; flex-direction: column; padding-bottom: .4em; }
.s3 .count b { font-size: 2.4em; line-height: 1.05; color: #7db4ff; }
.s3 .count b.rings { color: #ffda58; }
.s3.field p { margin: .5em 0; }
.s3.moves { justify-content: space-between; }
.s3.moves b { color: #ffda58; }
.s3 .heroes { display: grid; grid-template-columns: repeat(3, 1fr); gap: calc(var(--mm) * 1.5); }
.s3 .heroes div { display: flex; flex-direction: column; gap: .4em; padding: .3em; border: 2px solid #478dea; }
.s3 .heroes .now { border-color: #5dff8a; background: #0c3a22; }
.s3 .shields { display: grid; grid-template-columns: auto auto auto; justify-content: space-between; gap: .25em .6em; }
.s3 .shields .now { color: #5dff8a; }
.s3.gems { text-align: center; overflow: auto; align-items: center; }
.s3 .seven { flex: none; margin: calc(var(--mm) * 2) 0; }
.s3 .fill { width: 100%; height: 100%; }
.s3 .counts { flex: none; align-self: stretch; display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 2); }
.s3 .counts div { display: flex; justify-content: center; align-items: center; gap: .6em; border: 2px solid #478dea; padding: .3em; }
.s3 .counts b { font-size: 1.25em; color: #ffda58; }
.s3.gems p { flex: none; margin: .6em 0 0; }
.s3.gems p.lead { color: #ffda58; font-size: 1.25em; }
";

pub const LOOK: &str = "
.themed .pp-nav .pp-name, .themed .pp-nav .pp-chev, .themed .pp-list button, .themed .pp-list button.on { font-size: var(--gs-body); border: 2px solid var(--gs-sky); border-radius: 0; frame: none; }
.themed .pp-list button.on { border-color: var(--gs-gold); color: var(--gs-text); }
.look .s3 { line-height: 1.2; color: var(--gs-text); }
.look .s3.status { color: var(--gs-gold); line-height: 1.4; }
.look .s3.status h2 { color: var(--gs-text); font-size: var(--gs-head); font-weight: normal; line-height: 1.4; }
.look .s3 .numbers div { background: transparent; border: 2px solid var(--gs-sky); }
.look .s3 .numbers b, .look .s3 .guard b { font-size: var(--gs-large); font-weight: normal; line-height: 1.4; color: var(--gs-text); }
.look .s3 .numbers .empty b { color: var(--gs-orange); }
.look .s3 .legend { color: var(--gs-text); }
.look .s3 .guardian b, .look .s3 .counts b, .look .s3.gems p.lead { font-size: var(--gs-large); }
.look .s3 .count b { font-size: calc(var(--gs-large) * 2); }
.look .s3 i { font-family: game; font-size: calc(var(--mm) * 5.2); font-weight: bold; }
.look .s3 .room { font-family: game; font-weight: bold; }
.look .s3 button { background: transparent; color: var(--gs-text); border: 2px solid var(--gs-sky); border-radius: 0; }
.look .s3 button.on { border-color: var(--gs-gold); color: var(--gs-gold); }
.look .s3 button.now { border-color: #5dff8a; }
.look .s3 button.wait { border-color: var(--gs-orange); }
.look .s3 .heroes div, .look .s3 .counts div { border-color: var(--gs-sky); }
.look .s3 .heroes .now { border-color: var(--gs-gold); background: transparent; }
.look .s3 .heroes .now b, .look .s3 .shields .now { color: var(--gs-gold); }
.look .s3 .count b { color: var(--gs-text); }
.look .s3 .count b.rings, .look .s3 .guardian b, .look .s3 .counts b, .look .s3.moves b, .look .s3.gems p.lead { color: var(--gs-gold); }
";
