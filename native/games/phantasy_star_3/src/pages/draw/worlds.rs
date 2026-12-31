// SPDX-License-Identifier: GPL-3.0-only
//! The Worlds page: the seven worlds and two moons with the tunnels between them, and for the one picked its tunnels or its
//! chests.

use super::{ask, frame, P, ROOMY};
use crate::pages::read::story::{Tunnel, Worlds};
use crate::pages::read::Asked;
use crate::pages::tables::{MOONS, WORLDS};
use crate::pages::Ask;
use mdpages::ui::{when, Colour, Pen};
use mdpages::Act;
use std::collections::BTreeSet;

/// The boxes stand where `PLACES` has them: per cent from the left, and rows of 15.2 units, each box 9.6 high.
pub const STYLE: &str = "
.ps3-worlds .map { position: relative; flex: none; height: calc(var(--mm) * 40); }
.ps3-worlds .map canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
.ps3-worlds .map button { position: absolute; width: 28%; height: calc(var(--mm) * 9.6); min-height: 0; padding: 0; background: #14181f; }
.ps3-worlds .map button.moon { width: 16%; }
.ps3-worlds .map button.here { background: #e8e8e8; color: #101010; }
.ps3-worlds .map .w0 { left: 18%; top: 0; }
.ps3-worlds .map .w1 { left: 54%; top: 0; }
.ps3-worlds .map .w2 { left: 72%; top: calc(var(--mm) * 15.2); }
.ps3-worlds .map .w3 { left: 54%; top: calc(var(--mm) * 30.4); }
.ps3-worlds .map .w4 { left: 18%; top: calc(var(--mm) * 30.4); }
.ps3-worlds .map .w5 { left: 0; top: calc(var(--mm) * 15.2); }
.ps3-worlds .map .w6 { left: 36%; top: calc(var(--mm) * 15.2); }
.ps3-worlds .map .w7 { left: 0; top: 0; }
.ps3-worlds .map .w8 { left: 84%; top: 0; }
.ps3-worlds .list { flex: 1; min-height: 0; overflow-y: auto; }
.ps3-worlds.slim .map { height: auto; display: flex; flex-wrap: wrap; gap: var(--mm); }
.ps3-worlds.slim .map button { position: relative; left: 0; top: 0; width: auto; padding: 0 var(--mm); }
";

pub const LOOK: &str = "
.look .ps3-worlds .map button.on { background: var(--gs-back); color: var(--gs-text); border-color: var(--gs-text); }
.look .ps3-worlds .map button.here { background: var(--gs-text); color: var(--gs-back); frame: 0px; }
";

/// Per cent from the left, and the row.
const PLACES: [(f32, f32); 7] = [(18.0, 0.0), (54.0, 0.0), (72.0, 1.0), (54.0, 2.0), (18.0, 2.0), (0.0, 1.0), (36.0, 1.0)];
const BOX: f32 = 9.6;
const STEP: f32 = 15.2;
const LINK: f32 = 2.2;
const CLASSES: [&str; 9] = ["w0", "w1", "w2", "w3", "w4", "w5", "w6", "w7", "w8"];

const OPEN: Colour = [0x8b, 0xe9, 0xa0, 255];
const SHUT: Colour = [0xff, 0xaa, 0xa5, 255];
const NEVER: Colour = [0x8a, 0x8f, 0x9c, 255];

/// A tunnel between two worlds; a shut one is broken in the middle.
fn link(pen: &mut Pen, t: &Tunnel, unit: f32) {
    let (mut a, mut b) = (PLACES[t.a as usize], PLACES[t.b as usize]);
    if (b.1, b.0) < (a.1, a.0) {
        (a, b) = (b, a);
    }
    let (parts, colour): (&[(f32, f32)], _) = match (t.open, t.what.is_empty()) {
        (true, _) => (&[(0.0, 1.0)], OPEN),
        (_, false) => (&[(0.0, 0.3), (0.7, 1.0)], SHUT),
        _ => (&[(0.0, 0.3), (0.7, 1.0)], NEVER),
    };
    let across = pen.width / 100.0;
    for (from, to) in parts {
        if a.1 == b.1 {
            // Eight per cent lie between two boxes of a row.
            pen.fill((a.0 + 28.0 + 8.0 * from) * across, (a.1 * STEP + (BOX - LINK) / 2.0) * unit, 8.0 * (to - from) * across, LINK * unit, colour);
        } else {
            let middle = (a.0 + b.0 + 28.0) / 2.0;
            let gap = STEP - BOX;
            pen.fill((middle - 0.7) * across, (a.1 * STEP + BOX + gap * from) * unit, 1.4 * across, gap * (to - from) * unit, colour);
        }
    }
}

/// The words of the page with no worlds: before a game is loaded, or on a copy whose code is not known.
fn nothing(known: bool) -> &'static str {
    if known { "The seven worlds show here once a game is loaded." } else { "Cannot tell for this copy how the seven worlds stand." }
}

/// The words for a world with no chests listed. Every world has some: with no list at all, the copy's was not found.
fn unlisted(v: &Worlds) -> &'static str {
    if v.chests.is_empty() { "Cannot tell for this copy which chests are here." } else { "No chests here." }
}

/// `world`: the one picked. `chests`: its chests, not its tunnels. `known`: the copy's code is.
pub fn worlds<'a>(p: &mut P<'a>, v: Result<&'a Worlds, bool>, asked: Asked, world: usize, chests: bool, units: f32, unit: f32) {
    frame(p, "ps3-worlds", units, |p| {
        let v = match v {
            Ok(v) => v,
            Err(known) => return p.text(nothing(known)),
        };
        let here = world as i32 == v.here;
        p.el("div", &["map"], |p| {
            if units >= ROOMY {
                p.ornament(&[], move |pen| v.tunnels.iter().for_each(|t| link(pen, t, unit)));
            }
            for (i, name) in WORLDS.iter().enumerate() {
                let names = [CLASSES[i], when(i > 6, "moon"), when(i as i32 == v.here, "here"), when(i == world, "on")];
                p.button(&names, Act::Do(Ask::World(i)), |p| p.text(name));
            }
        });
        p.el("div", &["row"], |p| {
            p.say("b", &["big", "grow"], &format!("{}{}", WORLDS[world], if here { ": here" } else { "" }));
            ask(p, !chests, Ask::Chests(false), "Tunnels");
            ask(p, chests, Ask::Chests(true), "Chests");
            if chests {
                ask(p, asked.insides, Ask::Insides, "What is inside");
            } else {
                ask(p, asked.gates, Ask::Gates, "What opens them");
            }
        });
        p.el("div", &["list"], |p| {
            if chests {
                shut_chests(p, v, world as i32, asked.insides);
            } else if world > 6 {
                p.say("div", &[], if asked.gates { MOONS[world - 7] } else { "A moon: no tunnel leads here." });
            } else {
                tunnels(p, v, world as i32, asked.gates);
            }
        });
    });
}

fn shut_chests(p: &mut P, v: &Worlds, world: i32, insides: bool) {
    let mut all = v.chests.iter().filter(|c| c.world == world).peekable();
    if all.peek().is_none() {
        return p.say("div", &[], unlisted(v));
    }
    let mut any = false;
    for c in all.filter(|c| !c.left.is_empty()) {
        any = true;
        p.el("div", &[], |p| {
            p.text(&format!("{}: ", c.place));
            p.say("span", &["good"], &format!("{} of {} shut", c.left.len(), c.of));
            if insides {
                p.text(&format!(". {}", counted(&c.left)));
            }
        });
    }
    if !any {
        p.say("div", &[], "Every chest is open.");
    }
}

/// "2 Dimate, 100 meseta"
fn counted(things: &[String]) -> String {
    let mut met = BTreeSet::new();
    let one = |thing: &&String| match things.iter().filter(|t| t == thing).count() {
        1 => thing.to_string(),
        n => format!("{n} {thing}"),
    };
    things.iter().filter(|t| met.insert(*t)).map(|t| one(&t)).collect::<Vec<_>>().join(", ")
}

fn tunnels(p: &mut P, v: &Worlds, world: i32, gates: bool) {
    let ways = || v.tunnels.iter().filter(|t| t.a == world || t.b == world);
    let to = |t: &Tunnel| WORLDS[if t.a == world { t.b } else { t.a } as usize];
    let mut line = |t: &Tunnel, tone: &str, state: &str, what: &str| {
        p.el("div", &[], |p| {
            p.text(&format!("{}: ", to(t)));
            p.say("span", &[tone], state);
            p.text(what);
        });
    };
    ways().filter(|t| t.open).for_each(|t| line(t, "good", "open", ""));
    let shut = ways().filter(|t| !t.open && !t.what.is_empty());
    shut.for_each(|t| line(t, "bad", "shut", &if gates { format!(". {}", t.what) } else { String::new() }));
    let never: Vec<&str> = ways().filter(|t| !t.open && t.what.is_empty()).map(to).collect();
    if !never.is_empty() {
        p.say("div", &[], &format!("{}: this door never opens.", never.join(", ")));
    }
    if v.palaces {
        p.say("div", &[], "With Laya's Pendant her palaces lead to every neighbour.");
    }
    if v.air {
        p.say("div", &[], "Wren can fly from the airfields.");
    } else if gates && !v.palaces && !never.is_empty() {
        p.say("div", &[], "Laya's Pendant, later in the story, leads past the doors.");
    }
}

#[cfg(test)]
mod tests {
    use crate::pages::read::story::{Chests, Worlds};

    #[test]
    fn an_unknown_copy_does_not_wait_for_a_game() {
        assert_eq!(super::nothing(true), "The seven worlds show here once a game is loaded.");
        assert_eq!(super::nothing(false), "Cannot tell for this copy how the seven worlds stand.");
    }

    #[test]
    fn a_list_not_found_is_not_a_world_without_chests() {
        let mut v = Worlds { here: -1, tunnels: Vec::new(), palaces: false, air: false, chests: Vec::new() };
        assert_eq!(super::unlisted(&v), "Cannot tell for this copy which chests are here.");
        v.chests.push(Chests { world: 0, place: "Island Cave", of: 4, left: Vec::new() });
        assert_eq!(super::unlisted(&v), "No chests here.");
    }
}
