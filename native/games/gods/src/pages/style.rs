// SPDX-License-Identifier: GPL-3.0-only
//! The look of the pages.

pub const STYLE: &str = "
.gods { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); height: 100%; overflow: auto; font-size: calc(var(--mm) * 5.2); line-height: 1.1; color: #ffffff; }
.gods strong { color: #ffe25b; font-size: calc(var(--mm) * 6.4); font-weight: bold; }
.gods b { font-weight: bold; }
.gods .meter { flex: none; height: calc(var(--mm) * 4); }
.gods.map { overflow: hidden; }
.gods .room { flex: 1; min-height: 0; }
.gods .pick, .gods .worlds { display: flex; gap: calc(var(--mm) * 1.5); }
.gods .pick button, .gods .worlds button { flex: 1; }
.gods .goal { flex: none; min-height: calc(var(--mm) * 12); box-sizing: border-box; border: 1px solid #8c8291; border-radius: calc(var(--mm) * 1); background: #292b38; color: #ffffff; padding: calc(var(--mm) * 1); text-align: center; }
.gods .goal.on { border-color: #ffffff; color: #5dff8a; }
.gods .lines { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.6); }
.gods .lines.full { min-height: calc(var(--mm) * 24.2); }
.gods .line { display: flex; justify-content: space-between; gap: calc(var(--mm) * 2); }
.gods .end { flex: none; white-space: nowrap; }
.gods .head { color: #ffe25b; }
.gods .yes { color: #5dff8a; }
.gods .no { color: #ffb27a; }
.gods .key { display: flex; flex-wrap: wrap; gap: 0 0.5em; justify-content: space-around; align-items: center; min-height: calc(var(--mm) * 8); font-size: calc(var(--mm) * 5); }
.gods .key .original { color: #ffffff; white-space: nowrap; }
.gods .hero { color: #ffe082; }
.gods .rung { color: #70edff; }
.gods .table { flex: 1; min-height: 0; }
.gods .shelf { flex: none; display: flex; gap: calc(var(--mm) * 1.4); }
.gods .column { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--mm) * 0.7); }
.gods .thing { flex: none; display: flex; flex-direction: row; justify-content: flex-start; align-items: center; gap: calc(var(--mm) * 0.9); min-width: 0; height: calc(var(--mm) * 10.5); box-sizing: border-box; padding: 0 calc(var(--mm) * 0.6); border: 2px solid transparent; border-radius: calc(var(--mm) * 0.8); background: transparent; color: #ffffff; text-align: left; white-space: nowrap; }
.gods .thing.on { border-color: #ffe25b; }
.gods .art { flex: none; width: calc(var(--mm) * 9); display: flex; justify-content: center; }
.gods .says { flex: 1; min-width: 0; display: flex; flex-direction: column; overflow: hidden; }
.gods .does { color: #a9d8ff; overflow: hidden; }
.gods .better .does { color: #5dff8a; }
";

pub const LOOK: &str = "
.look .gods { font-size: var(--gs-body); }
.look .gods, .look .gods .thing, .look .gods .goal { color: var(--gs-text); }
.look .gods strong, .look .gods b, .look .gods .head { color: var(--gs-text); font-size: var(--gs-head); font-weight: normal; }
.look .gods .goal { background: var(--gs-back); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .gods .goal.on { background: var(--gs-text); color: var(--gs-back); border: 2px solid var(--gs-text); frame: none; }
.look .gods .thing { border-radius: 0; }
.look .gods .thing.on { border-color: var(--gs-light); }
.look .gods .does { color: var(--gs-text); }
.look .gods .better .does { color: #5dff8a; }
";
