// SPDX-License-Identifier: GPL-3.0-only
//! The pages, drawn from what `read` found.

pub mod family;
pub mod fight;
pub mod worlds;

use super::Ask;
use mdpages::ui::{when, Page};
use mdpages::Act;

/// The page being written.
pub type P<'a> = Page<'a, Act<Ask>>;

pub const STYLE: &str = "
.ps3 { height: 100%; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); font-size: calc(var(--mm) * 4.92); line-height: 1.12; overflow: hidden; }
.ps3 .big { font-size: calc(var(--mm) * 6.15); font-weight: bold; }
.ps3 .good { color: #8be9a0; }
.ps3 .bad { color: #ffaaa5; }
.ps3 .row { flex: none; display: flex; gap: calc(var(--mm) * 2); align-items: center; }
.ps3 .grow { flex: 1; min-width: 0; }
.ps3 button { flex: none; min-height: calc(var(--mm) * 10); padding: 0 calc(var(--mm) * 2); border: 2px solid #59606f; white-space: nowrap; text-align: center; }
.ps3 button.on { color: #8be9a0; border-color: #8be9a0; }
.ps3 .bar { position: relative; display: block; height: calc(var(--mm) * 5.4); background: #10131a; overflow: hidden; }
.ps3 .bar i { position: absolute; left: 0; top: 0; bottom: 0; background: #2f7a44; }
.ps3 .bar.tp i { background: #3d6aa8; }
.ps3 .bar.foe i { background: #a0502e; }
.ps3 .bar em { position: relative; display: block; line-height: calc(var(--mm) * 5.4); text-align: center; white-space: nowrap; color: #ffffff; }
.ps3 .lit { background: rgba(255, 255, 255, 0.18); }
.ps3.slim { overflow-y: auto; }
.ps3.slim > * { flex: none; }
.ps3.slim .row { flex-wrap: wrap; }
.ps3.slim button { white-space: normal; }
.ps3-compare { width: 100%; height: 100%; display: flex; }
.ps3-compare canvas { flex: 1; }
";

pub const LOOK: &str = "
.look .ps3 .big { font-size: var(--gs-head); }
.look .ps3 button { background: var(--gs-back); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .ps3 button.on { background: var(--gs-text); color: var(--gs-back); frame: 0px; }
.look .ps3 .lit { background: transparent; border-bottom: 2px solid var(--gs-text); }
.look .ps3-family .hero { border-color: var(--gs-light); }
.look .ps3-family .hero.lit { background: var(--gs-text); color: var(--gs-back); }
.look .ps3-fight .kind { border-color: var(--gs-light); }
.look .ps3 .bar { height: calc(var(--mm) * 5.4 + 4px); background: var(--gs-back); border: 2px solid var(--gs-light); }
.look .ps3 .bar em { color: var(--gs-text); }
";

/// Units across that a page needs to be laid out in full; else it is a column beside the game.
pub const ROOMY: f32 = 100.0;

/// The frame of a page. `name` is its style.
fn frame<'a>(p: &mut P<'a>, name: &str, units: f32, inside: impl FnOnce(&mut P<'a>)) {
    p.el("div", &["ps3", name, when(units < ROOMY, "slim")], inside);
}

/// A button that shows something more, or hides it again.
fn ask(p: &mut P, on: bool, ask: Ask, words: &str) {
    p.button(&[when(on, "on")], Act::Do(ask), |p| p.text(words));
}
