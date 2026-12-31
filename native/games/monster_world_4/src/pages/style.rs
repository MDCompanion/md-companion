// SPDX-License-Identifier: GPL-3.0-only
//! How the pages look: plain, and in the game's letters on black. The game's own windows are plain boxes; only the table at a
//! trader's stands and at a heart machine stands in one.

/// Letters and headings of the table, in layout units.
pub const LETTERS: [f32; 2] = [5.2, 6.4];

pub const STYLE: &str = "
.mw4 { height: 100%; display: flex; flex-direction: column; gap: calc(var(--mm) * 2); color: #f3f5ff; font-size: calc(var(--mm) * 5.2); line-height: 1.2; }
.mw4 .head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: calc(var(--mm) * 1.3); }
.mw4 strong { flex: none; font-weight: bold; font-size: 1.13em; color: #f3d58c; }
.mw4 .head strong { flex: 1 1 0; min-width: 0; }
.mw4 button { flex: none; min-height: calc(var(--mm) * 12); min-width: calc(var(--mm) * 12); padding: 0 .6em; border-radius: .4em; border: 1px solid #7595b0; background: #233951; color: #f3f5ff; white-space: nowrap; }
.mw4 button.on { border-color: #5dff8a; background: #1c4a2c; }
.mw4-bag { overflow: auto; }
.mw4-bag > * { flex: none; }
.mw4 .cards { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 1.3); }
.mw4 .cards > div { flex: 1 0 22%; background: #1c3045; border-radius: .35em; padding: .35em .6em; }
.mw4 .cards span { display: block; color: #d9ecfa; }
.mw4 .cards b { display: block; font-weight: bold; }
.mw4 .words { display: grid; grid-template-columns: auto 1fr; gap: .1em .7em; }
.mw4 .words b { font-weight: bold; color: #8be0ff; white-space: nowrap; }
.mw4 .tell { color: #ffcf4a; font-weight: bold; }
.mw4 .things { display: grid; gap: .3em; }
.mw4 .things.two { grid-template-columns: 1fr 1fr; }
.mw4 .things.three { grid-template-columns: 1fr 1fr 1fr; }
.mw4 .things > div { border-left: .18em solid #5fcaba; padding: .2em .5em; background: #172938; }
.mw4 .list { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.3); }
.mw4 .goal { flex: none; border: 1px solid #2e4863; border-radius: .4em; background: #172938; padding: calc(var(--mm) * 1.2) calc(var(--mm) * 1.6); display: flex; flex-direction: column; gap: calc(var(--mm) * 0.8); }
.mw4 .goal.next { border-color: #ffcf61; background: #242c24; }
.mw4 .goal.done { background: #121e2b; }
.mw4 .row { display: flex; align-items: center; gap: calc(var(--mm) * 1.4); }
.mw4 .tick { flex: none; width: calc(var(--mm) * 4.8); height: calc(var(--mm) * 4.8); border-radius: 1em; border: 2px solid #5fcaba; display: flex; align-items: center; justify-content: center; color: #0e1524; }
.mw4 .goal.next .tick { border-color: #ffcf61; }
.mw4 .goal.done .tick { background: #5fcaba; }
.mw4 .tick canvas { width: calc(var(--mm) * 3); height: calc(var(--mm) * 3); }
.mw4 .title { flex: 1 1 0; min-width: 0; font-weight: bold; }
.mw4 .goal.done .title { font-weight: normal; color: #d9ecfa; }
.mw4 .tag { flex: none; color: #f3d58c; white-space: nowrap; }
.mw4 .hint { padding: calc(var(--mm) * 0.8) calc(var(--mm) * 1.2); border-left: 3px solid #ffcf61; background: #2a2515; color: #f7e8bc; }
.mw4 .acts { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 1.2); }
.mw4-window { box-sizing: border-box; width: 100%; height: 100%; padding: calc(var(--mm) * 1.6); color: #eeeeee; background: #000000; border: calc(var(--mm) * 0.7) solid #66ee66; border-radius: calc(var(--mm) * 1.2); }
.mw4-window.machine { background: #002244; border-color: #ffffff; }
.mw4-window canvas { width: 100%; height: 100%; }
.mw4m { height: 100%; display: flex; flex-direction: column; color: #ffffff; font-size: calc(var(--mm) * 5.2); line-height: 1.15; }
.mw4m .top { flex: none; display: flex; align-items: center; justify-content: space-between; gap: .5em; padding-bottom: calc(var(--mm) * 1); }
.mw4m .top b { flex: 1 1 0; min-width: 0; font-weight: bold; color: #ffd98a; }
.mw4m button { flex: none; font-weight: bold; min-height: calc(var(--mm) * 12); padding: 0 .6em; border-radius: .4em; border: 2px solid #8fb4d4; background: #233951; color: #ffffff; white-space: nowrap; }
.mw4m button.on { border-color: #5dff8a; background: #1c4a2c; }
.mw4m .room { flex: 1 1 0; min-height: 0; width: 100%; font-weight: bold; }
.mw4m .under { flex: none; display: flex; flex-direction: column; gap: calc(var(--mm) * 1); padding-top: calc(var(--mm) * 1); }
.mw4m .taps { display: flex; align-items: center; justify-content: space-between; gap: .5em; }
.mw4m .key { display: flex; flex-wrap: wrap; gap: .15em .8em; }
.mw4m .key .line { display: flex; align-items: center; gap: .35em; }
.mw4m .mark { flex: none; min-width: 1.3em; height: 1.3em; line-height: 1.3em; border-radius: 1em; text-align: center; font-weight: bold; color: #000000; background: #8be0ff; display: flex; align-items: center; justify-content: center; }
.mw4m .mark.shut { background: #ff9a7a; }
.mw4m .mark.chest { background: #ffcf4a; }
.mw4m .mark.next { background: #7dff8a; }
.mw4m .mark canvas { width: .8em; height: .8em; }
";

/// In the game's style the letters and colours are the game's. Its letters are wide, so fewer things stand side by side.
pub const LOOK: &str = "
.look .mw4, .look .mw4m { color: var(--gs-text); font-size: var(--gs-body); line-height: 1.35; }
.look .mw4 strong, .look .mw4m .top b { font-weight: normal; font-size: var(--gs-head); color: var(--gs-gold); }
.look .mw4 .cards > div { flex: 1 0 44%; background: transparent; padding: .2em 0; }
.look .mw4 .cards span, .look .mw4 .words b { font-weight: normal; color: var(--gs-sky); }
.look .mw4 .cards b, .look .mw4 .title { font-weight: normal; }
.look .mw4 .tell, .look .mw4 .tag { font-weight: normal; color: var(--gs-gold); }
.look .mw4 .words { grid-template-columns: minmax(0, 1fr); }
.look .mw4 .things > div { background: transparent; border-color: var(--gs-sky); }
.look .mw4 .goal, .look .mw4 .goal.done { border-radius: 0; border-color: var(--gs-sky); background: transparent; }
.look .mw4 .goal.next { border-color: var(--gs-gold); background: transparent; }
.look .mw4 .goal.done .title { color: var(--gs-text); }
.look .mw4 .hint { border-color: var(--gs-gold); background: transparent; color: var(--gs-text); }
.look .mw4 button, .look .mw4m button { font-weight: normal; border-radius: 0; border-color: var(--gs-text); background: var(--gs-back); color: var(--gs-text); white-space: normal; }
.look .mw4 button.on, .look .mw4m button.on { border-color: var(--gs-green); color: var(--gs-green); background: var(--gs-back); }
.look .mw4m .room, .look .mw4m .mark { font-weight: normal; }
.look .mw4m .taps { flex-wrap: wrap; }
";
