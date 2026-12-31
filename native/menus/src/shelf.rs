// SPDX-License-Identifier: GPL-3.0-only
//! The saves and the Tweaks as pages of a second screen, in the look of the game's own pages. `saves` and `tweaks` draw
//! into a page made elsewhere, and `press` carries out what was pressed on them.

use crate::facts::{Chosen, Program};
pub use crate::pictures::Pictures;
use crate::words::saved_short;
use mdprogram::saves::OTHER_COPY_TAG;
use mdprogram::settings::tweak_kept_as;
use mdprogram::tweaks::{Choosing as _, REFUSED};
use mdui::{when, Own, Page, PictureId};

/// Rules for a page with these parts. Sizes go by `--mm`, the layout unit of the game's pages.
pub const STYLE: &str = "
.kit { height: 100%; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); }
.kit .push { flex: none; box-sizing: border-box; min-height: calc(var(--mm) * 9.5); display: flex; align-items: center; justify-content: center; padding: 0 calc(var(--mm) * 1.6); border: 1px solid #2c3344; border-radius: calc(var(--mm) * 1.4); background: #171c26; color: #dfe4ec; white-space: nowrap; }
.kit .grow { flex: 1 1 0; min-width: 0; }
.kit .go { border: 1px solid #6aa3ff; background: #192a44; color: #fff; }
.kit .no { color: #636b7e; border: 1px solid #222836; }
.kit .bar { flex: none; display: flex; gap: calc(var(--mm) * 1.2); }
.kit .point { width: calc(var(--mm) * 2); height: calc(var(--mm) * 3.5); }
.kit .cells { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; gap: calc(var(--mm) * 1); }
.kit .line { display: flex; gap: calc(var(--mm) * 1); }
.kit .slot { flex: 1 1 0; min-width: 0; box-sizing: border-box; display: flex; align-items: center; gap: calc(var(--mm) * 1.4); padding: 0 calc(var(--mm) * 1); border: 1px solid #2c3344; border-radius: calc(var(--mm) * 1.4); background: #171c26; color: #dfe4ec; overflow: hidden; }
.kit .slot.go { border: 1px solid #6aa3ff; background: #192a44; }
.kit .slot.none { justify-content: center; }
.kit .slot.tall { flex-direction: column; justify-content: center; gap: calc(var(--mm) * 0.6); }
.kit .words { min-width: 0; font-size: calc(var(--mm) * 3.8); line-height: calc(var(--mm) * 4.5); white-space: nowrap; }
.kit .tall .words { text-align: center; }
.kit .words b { color: #f3f6fc; }
.kit .said { flex: none; font-size: calc(var(--mm) * 3.8); line-height: calc(var(--mm) * 4.8); color: #8c96ab; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kit .said.bad { color: #e0a070; }
.kit .tweak { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 2); height: calc(var(--mm) * 10.5); }
.kit .tweak .name { flex: 1 1 0; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kit .tweak .push { min-width: calc(var(--mm) * 28); }
.kit .cycle { flex: none; align-self: flex-end; gap: calc(var(--mm) * 1.4); }
.kit .tick { box-sizing: border-box; width: calc(var(--mm) * 3.6); height: calc(var(--mm) * 3.6); padding: calc(var(--mm) * 0.7); border: 1px solid currentColor; }
.kit .tick .in { width: 100%; height: 100%; background: currentColor; }
";

/// The same for a game's own look.
pub const LOOK: &str = "
.look .push, .look .slot { background: var(--gs-back); color: var(--gs-text); border: 1px solid var(--gs-shelf-edge); border-radius: 0; frame: var(--gs-shelf-fw); }
.look .push.go { color: var(--gs-light); }
.look .slot.go { color: var(--gs-shelf-go-text); background: var(--gs-shelf-go-back); }
.look .push.no { opacity: 0.5; }
.look .words, .look .said { font-size: var(--gs-body); line-height: 1.1; }
.look .words b, .look .said { color: var(--gs-text); }
.look .slot.go .words b, .look .slot.go .said { color: var(--gs-shelf-go-words); }
";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Press {
    SaveState,
    LoadState,
    /// Pause or resume.
    Pause,
    Slot(u8),
    UndoLoad,
    UndoSave,
    Tweak(usize),
    /// To the next page of Tweaks, or with false to the previous one.
    Turn(bool),
    /// Include the saves, or the Tweaks, when cycling panels, or stop doing so.
    CycleSaves,
    CycleTweaks,
}

/// The available size in pixels, and pixels per layout unit.
#[derive(Clone, Copy, Debug)]
pub struct Room {
    pub width: f32,
    pub height: f32,
    pub unit: f32,
}

const CYCLE_SAVES: &str = "psc.showAsTab.saves";
const CYCLE_TWEAKS: &str = "psc.showAsTab.tweaks";

/// Which of the two pages the player includes when cycling panels.
pub fn included(program: &dyn Program) -> Vec<&'static str> {
    let on = |kept| program.settings().raw(kept) == Some("1");
    [(CYCLE_SAVES, "saves"), (CYCLE_TWEAKS, "tweaks")].into_iter().filter(|(kept, _)| on(kept)).map(|(_, page)| page).collect()
}

/// Carries out a press; `turn` is the page of Tweaks on show.
pub fn press(what: Press, turn: &mut usize, program: &mut dyn Program) {
    let traits = program.facts().game.traits.clone();
    let told = match what {
        Press::SaveState => Chosen::SaveState,
        Press::LoadState => Chosen::LoadState,
        Press::Pause => Chosen::Pause(!program.facts().play.paused),
        Press::Slot(n) => {
            program.settings_mut().set("slot", &n.to_string(), &traits);
            Chosen::Setting("slot")
        }
        Press::UndoLoad => Chosen::UndoLoad,
        Press::UndoSave => Chosen::UndoSave,
        Press::Tweak(n) => {
            let game = &program.facts().game;
            let tweak = &game.tweaks[n];
            if game.refused.contains(&tweak.id) {
                return;
            }
            let choices = tweak.choices();
            let now = tweak.value(program.settings(), &traits);
            let at = choices.iter().position(|(value, _)| *value == now).unwrap_or(0);
            tweak.set(choices[(at + 1) % choices.len()].0, program.settings_mut(), &traits);
            Chosen::Own(tweak_kept_as(tweak.id, &traits))
        }
        Press::Turn(on) => return *turn = if on { *turn + 1 } else { turn.saturating_sub(1) },
        Press::CycleSaves | Press::CycleTweaks => {
            let kept = if what == Press::CycleSaves { CYCLE_SAVES } else { CYCLE_TWEAKS };
            let on = program.settings().raw(kept) == Some("1");
            program.settings_mut().set_raw(kept, Some(if on { "0" } else { "1" }));
            Chosen::Layout
        }
    };
    program.chosen(told);
}

/// A button; greyed, and without its action, when `works` is false.
fn push<A>(p: &mut Page<A>, names: &[&str], words: &str, act: A, works: bool) {
    let names: Vec<&str> = ["push", when(!works, "no")].into_iter().chain(names.iter().copied()).collect();
    if works { p.press("div", &names, act, |p| p.text(words)) } else { p.say("div", &names, words) }
}

fn cycle<A>(p: &mut Page<A>, on: bool, act: A) {
    p.press("div", &["push", "cycle"], act, |p| {
        p.el("div", &["tick"], |p| p.el("div", &[when(on, "in")], |_| {}));
        p.say("div", &[], "Include when cycling panels");
    });
}

fn said<A>(p: &mut Page<A>, program: &dyn Program, idle: &str) {
    match &program.facts().play.said {
        Some((words, bad)) => p.say("div", &["said", when(*bad, "bad")], words),
        None if !idle.is_empty() => p.say("div", &["said"], idle),
        None => {}
    }
}

/// The saves page: save, load and pause, the slots with their pictures, and undo.
pub fn saves<'a, A>(p: &mut Page<'a, A>, program: &dyn Program, room: Room, pictures: &dyn Fn(u8) -> Option<PictureId>, ask: impl Fn(Press) -> A) {
    saves_with_layout(p, program, room, false, pictures, ask);
}

/// The same; `shared_look` makes room for the game's letters, sixteen dots wide, on a game with only the shared pages.
pub fn saves_with_layout<'a, A>(
    p: &mut Page<'a, A>, program: &dyn Program, room: Room, shared_look: bool,
    pictures: &dyn Fn(u8) -> Option<PictureId>, ask: impl Fn(Press) -> A,
) {
    let facts = program.facts();
    let states = &facts.states;
    let current: u8 = program.settings().get("slot", &facts.game.traits, facts.device.starting).parse().unwrap_or(0);
    let shown = states.gallery(current);
    let at = shown.iter().position(|&n| n == current).unwrap_or(0);
    let state = |n: u8| states.slots[usize::from(n)].as_ref();
    let other = |n| state(n).is_some_and(|s| s.other);
    // The width of one such letter at the size of those pages, in pixels.
    let letter = 16.0 * ((room.unit * 0.52).floor() / 2.0).floor().max(1.0);
    // Both marks after the number are too long for one line of a two-column cell in a game's wide letters.
    let long = |n| !shared_look && states.newest == Some(n) && other(n);
    // `below` puts the warning of another version on a line of its own.
    let words = |p: &mut Page<'a, A>, n: u8, wide: bool, below: bool| {
        let mut name = format!("Slot {n}");
        if states.newest == Some(n) {
            name += " · Newest";
        }
        if !below && other(n) {
            name += &format!(" · {OTHER_COPY_TAG}");
        }
        let when = state(n).map_or("Empty".into(), |s| saved_short(program, s.time));
        p.el("div", &["words"], |p| {
            if wide {
                p.say("b", &[], &name);
                p.text(&format!("  {when}"));
            } else {
                p.el("div", &[], |p| p.say("b", &[], &name));
                if below && other(n) {
                    p.say("div", &[], OTHER_COPY_TAG);
                }
                p.say("div", &[], &when);
            }
        });
    };
    let shot = |p: &mut Page<'a, A>, n: u8, high: f32| {
        if let Some(picture) = pictures(n).filter(|_| state(n).is_some()) {
            p.picture(&[], picture, (high * 1.42).round(), high.round());
        }
    };
    let unit = room.unit;
    let undo = states.undos.0 || states.undos.1;
    // In the game's letters a slot takes two lines, and the warning of another version a third.
    let slot_height = |other| if other { 17.0 } else { 12.0 };
    let current_high = if shared_look { slot_height(other(current)) } else { 10.0 };
    let row = if shared_look {
        slot_height(shown.iter().any(|&n| other(n)))
    } else if shown.iter().any(|&n| long(n)) {
        14.0
    } else {
        10.5
    };
    p.el("div", &["kit"], |p| {
        p.el("div", &["bar"], |p| {
            push(p, &["go", "grow"], "Save state", ask(Press::SaveState), true);
            push(p, &["grow"], "Load state", ask(Press::LoadState), state(current).is_some());
            let paused = facts.play.paused;
            push(p, &[when(paused, "go")], if paused { "Resume" } else { "Pause" }, ask(Press::Pause), true);
        });
        p.el("div", &["bar"], |p| {
            let to = |by: usize| ask(Press::Slot(shown[(at + by) % shown.len()]));
            let works = when(shown.len() < 2, "no");
            p.press("div", &["push", works], to(shown.len() - 1), |p| p.drawing(&["point"], |pen| pen.arrow(true)));
            p.sized("div", &["slot"], Own { height: Some((unit * current_high).round()), ..Own::default() }, |p| {
                shot(p, current, unit * 9.0);
                words(p, current, false, shared_look);
            });
            p.press("div", &["push", works], to(1), |p| p.drawing(&["point"], |pen| pen.arrow(false)));
        });
        // Layout units taken below the cells by the undo bar, the message and the tick box.
        let message = match &facts.play.said {
            None => 0.0,
            // Up to three lines.
            Some((text, _)) if shared_look && text.chars().count() as f32 * letter > room.width => 17.0,
            Some(_) => 6.0,
        };
        let below = if undo { 11.0 } else { 0.0 } + message + 10.7;
        let high = room.height / unit - (12.5 + current_high) - below;
        p.el("div", &["cells"], |p| {
            if shown.len() < 2 || high < row {
                return;
            }
            // Up to four saves are shown large, with the text below the picture, and the empty slot has a line of its own.
            let saved: Vec<u8> = shown.iter().copied().filter(|&n| state(n).is_some()).collect();
            // The longest lines of a slot have fifteen letters. Three units more for its padding and border.
            let text = 15.0 * letter / unit + 3.0;
            let columns = if shared_look { (room.width / unit + 1.0) / (text + 1.0) } else { room.width / unit / 55.0 };
            let across = saved.len().min(2).min(columns as usize).max(1);
            let down = saved.len().div_ceil(across);
            let large = saved.len() <= 4 && high >= (down * 26 + 14) as f32;
            let (slots, across, cell) = if large {
                (saved, across, (high - if shown.len() > down { 13.0 } else { 0.0 }) / down as f32 - 1.0)
            } else {
                // As many columns as leave room for a picture and a date of about eighteen letters.
                // Beside the text, a picture up to 17 units high and the gaps.
                let column = if shared_look { text + 27.0 } else { 57.0 };
                let across = ((room.width / unit + 1.0) / column).floor().clamp(1.0, 3.0) as usize;
                let need = shown.len().div_ceil(across);
                let fits = ((high + 1.0) / (row + 1.0)).floor().max(1.0) as usize;
                let down = need.min(fits);
                let first = at / (across * down) * (across * down);
                let slots = shown[first..(first + across * down).min(shown.len())].to_vec();
                (slots, across, ((high + 1.0) / down as f32 - 1.0).min(20.0))
            };
            let one = |p: &mut Page<'a, A>, n: u8, cell: f32| {
                let own = Own { height: Some((cell * unit).floor()), ..Own::default() };
                let empty = state(n).is_none();
                let names = ["slot", when(n == current, "go"), when(empty, "none"), when(large && !empty, "tall")];
                p.press_sized("div", &names, own, ask(Press::Slot(n)), |p| {
                    let reserve = match (large, shared_look) {
                        (true, true) => row + 1.0,
                        (true, false) => if long(n) { 16.0 } else { 11.5 },
                        (false, true) => 3.0,
                        (false, false) => 1.0,
                    };
                    shot(p, n, (cell - reserve) * unit);
                    words(p, n, large && empty, shared_look || long(n));
                });
            };
            for line in slots.chunks(across) {
                p.el("div", &["line"], |p| {
                    line.iter().for_each(|&n| one(p, n, cell));
                    // Fills up the last line, so that its cells are as wide as the others.
                    (line.len()..across.min(slots.len())).for_each(|_| p.el("div", &["grow"], |_| {}));
                });
            }
            if let (true, Some(&empty)) = (large, shown.iter().find(|&&n| state(n).is_none())) {
                p.el("div", &["line"], |p| one(p, empty, 12.0));
            }
        });
        if undo {
            p.el("div", &["bar"], |p| {
                if states.undos.0 {
                    push(p, &["grow"], "Undo load state", ask(Press::UndoLoad), true);
                }
                if states.undos.1 {
                    push(p, &["grow"], "Undo save state", ask(Press::UndoSave), true);
                }
            });
        }
        said(p, program, "");
        cycle(p, program.settings().raw(CYCLE_SAVES) == Some("1"), ask(Press::CycleSaves));
    });
}

/// The Tweaks page, where a button steps each Tweak to its next value; `turn` is which page of them.
pub fn tweaks<A>(p: &mut Page<A>, program: &dyn Program, room: Room, turn: &mut usize, ask: impl Fn(Press) -> A) {
    let facts = program.facts();
    let game = &facts.game;
    let idle = if game.tweaks.is_empty() {
        "This game has no Tweaks."
    } else if game.refused.is_empty() {
        ""
    } else {
        REFUSED
    };
    let line = if facts.play.said.is_some() || !idle.is_empty() { 6.0 } else { 0.0 };
    let fit = ((room.height / room.unit - 10.7 - line) / 12.0).floor().max(1.0) as usize;
    let count = game.tweaks.len();
    let each = if count > fit { (fit - 1).max(1) } else { fit };
    let turns = count.div_ceil(each).max(1);
    *turn = (*turn).min(turns - 1);
    p.el("div", &["kit"], |p| {
        p.el("div", &["cells"], |p| {
            for (n, tweak) in game.tweaks.iter().enumerate().skip(*turn * each).take(each) {
                let unfit = game.refused.contains(&tweak.id);
                let value = tweak.value(program.settings(), &game.traits);
                let words = tweak.choices().iter().find(|(v, _)| *v == value).map_or("", |(_, words)| words);
                p.el("div", &["tweak"], |p| {
                    p.say("div", &["name"], tweak.label);
                    let on = when(value != "off" && !unfit, "go");
                    push(p, &[on], if unfit { "Unavailable" } else { words }, ask(Press::Tweak(n)), !unfit);
                });
            }
        });
        if turns > 1 {
            p.el("div", &["bar"], |p| {
                push(p, &[], "Previous", ask(Press::Turn(false)), *turn > 0);
                p.el("div", &["grow"], |_| {});
                push(p, &[], "Next", ask(Press::Turn(true)), *turn + 1 < turns);
            });
        }
        said(p, program, idle);
        cycle(p, program.settings().raw(CYCLE_TWEAKS) == Some("1"), ask(Press::CycleTweaks));
    });
}
