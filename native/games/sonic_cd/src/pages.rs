// SPDX-License-Identifier: GPL-3.0-only
//! The second screen. "Time travel" is for a glance while Sonic runs: the sign, how long the speed must still last, and what
//! this zone needs for its Good Future. "Progress" is for the whole game: Time Stones, zones and the good ending.

use crate::now::{Hold, Now, Playing, Sign, What, Zone, GATE, ZONES};
use mdpages::ui::{when, Own, Page};
use mdpages::Act;

type P<'a> = Page<'a, Act<()>>;

pub const SHEET: &str = "
    .scd { display: flex; flex-direction: column; gap: calc(1.6 * var(--mm)); width: 100%; height: 100%; font-size: calc(5 * var(--mm)); line-height: 1.2; color: #ffffff; }
    .scd .strip { flex: none; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0 0.6em; }
    .scd .strip b { font-size: calc(6 * var(--mm)); font-weight: bold; color: #ffe04a; }
    .scd .tag { flex: none; padding: calc(0.4 * var(--mm)) calc(2.4 * var(--mm)); border-radius: calc(1.6 * var(--mm)); font-weight: bold; white-space: nowrap; color: #08122c; background: #8fc7ff; }
    .scd .tag.past { background: #7ee2a0; }
    .scd .tag.good { background: #ffe04a; }
    .scd .tag.bad { background: #ff9a86; }
    .scd .box { flex: none; padding: calc(1.6 * var(--mm)) calc(2.6 * var(--mm)); border: 2px solid #4a74c9; border-radius: calc(2 * var(--mm)); background: #101e48; }
    .scd .box.live { border-color: #ffe04a; }
    .scd .box.risky { border-color: #ff9a86; background: #40152a; }
    .scd .big { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 0 0.5em; font-size: calc(6 * var(--mm)); font-weight: bold; line-height: 1.1; }
    .scd .big span { flex: none; font-size: calc(9 * var(--mm)); color: #ffe04a; white-space: nowrap; }
    .scd .risky .big span, .scd .risky .say { color: #ff9a86; }
    .scd .bar { height: calc(5 * var(--mm)); margin: calc(1 * var(--mm)) 0; border-radius: calc(1 * var(--mm)); overflow: hidden; background: #2b3f7c; }
    .scd .bar div { height: 100%; background: #ffe04a; }
    .scd .risky .bar div { background: #ff9a86; }
    .scd .say { font-weight: bold; }
    .scd .rest { flex: 1 1 0; min-height: 0; overflow-y: auto; }
    .scd .line { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 0 0.6em; padding: calc(0.7 * var(--mm)) 0; border-bottom: 2px solid #2b3f7c; }
    .scd .line b { font-weight: bold; text-align: right; color: #ffffff; }
    .scd .yes b, .scd b.yes { color: #7ee2a0; }
    .scd .no b, .scd b.no { color: #ff9a86; }
    .scd .now b { color: #ffe04a; }
    .scd .stones { display: flex; align-items: center; gap: calc(1.6 * var(--mm)); }
    .scd .stones div { width: calc(6 * var(--mm)); height: calc(6 * var(--mm)); border: 2px solid #8fc7ff; border-radius: calc(3 * var(--mm)); }
    .scd .stones .on { background: #ffe04a; border-color: #ffe04a; }
    .scd .stones b { margin-left: calc(2 * var(--mm)); font-weight: bold; }
    .scd .foot { flex: none; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 0.5em; font-size: calc(6 * var(--mm)); font-weight: bold; white-space: nowrap; }
    .scd .foot .open { color: #7ee2a0; }
    .scd .foot .late { color: #ff9a86; }
";

/// What changes in the game's look: its letters at whole dots, its blue and its yellow.
pub const LOOK: &str = "
    .look .scd { color: var(--gs-text); font-size: var(--gs-body); }
    .look .scd .tag, .look .scd .say { font-weight: normal; }
    .look .scd .strip b { font-weight: normal; font-size: var(--gs-head); color: var(--gs-gold); }
    .look .scd .big { font-weight: normal; font-size: var(--gs-head); }
    .look .scd .big span { font-size: var(--gs-head); color: var(--gs-gold); }
    .look .scd .foot { font-weight: normal; font-size: var(--gs-head); }
    .look .scd .line b, .look .scd .stones b { font-weight: normal; }
    .look .scd .box { background: var(--gs-back); border-color: var(--gs-text); border-radius: 0; }
    .look .scd .box.live { border-color: var(--gs-gold); }
    .look .scd .box.risky { border-color: #ff9a86; }
    .look .scd .risky .big span { color: #ff9a86; }
";

const NO_PLAY: &str = "This page fills when an act begins.";

pub fn travel(p: &mut P, now: Option<&Now>, whole: i32, hints: bool) {
    p.el("div", &["scd"], |p| {
        let Some(now) = now else {
            return p.text(NO_PLAY);
        };
        match &now.what {
            What::Act(act) => {
                strip(p, &place(now), act.era.name(), act.era.style());
                sign(p, act, whole);
                p.el("div", &["rest"], |p| future(p, act, hints));
                foot(p, now, act);
            }
            What::Warp(era) => {
                strip(p, &place(now), era.name(), era.style());
                p.el("div", &["box", "live"], |p| p.say("div", &["say"], &format!("On the way to the {}.", era.name())));
            }
            What::SpecialStage => {
                strip(p, "Special stage", "Time Stone", "good");
                if hints {
                    p.el("div", &["box"], |p| p.text(&format!("Next: {}.", place(now))));
                }
            }
        }
    });
}

pub fn progress(p: &mut P, now: Option<&Now>, hints: bool) {
    p.el("div", &["scd"], |p| {
        let Some(now) = now else {
            return p.text(NO_PLAY);
        };
        let act = match &now.what {
            What::Act(act) => Some(act),
            _ => None,
        };
        if act.is_some_and(|act| act.time_attack) {
            strip(p, "Time Attack", &place(now), "present");
            p.el("div", &["rest"], |p| p.text("Time Stones and Good Futures do not count here."));
        } else {
            let held = now.stones.count_ones() as i32;
            p.el("div", &["stones"], |p| {
                (0..7).for_each(|n| p.el("div", &[when(n < held, "on")], |_| {}));
                p.say("b", &[], &format!("{held} of 7 Time Stones"));
            });
            p.el("div", &["box", when(now.all_stones(), "live")], |p| p.say("div", &["say"], &ending(now, hints)));
            p.el("div", &["rest"], |p| {
                if let Some(act) = act.filter(|_| hints) {
                    giant_ring(p, now, act);
                }
                zones(p, now);
            });
        }
        if let Some(act) = act {
            foot(p, now, act);
        }
    });
}

fn place(now: &Now) -> String {
    format!("{} {}", ZONES[now.zone], now.act + 1)
}

fn strip(p: &mut P, title: &str, tag: &str, style: &str) {
    p.el("div", &["strip"], |p| {
        p.say("b", &[], title);
        p.say("div", &["tag", style], tag);
    });
}

fn sign(p: &mut P, act: &Playing, whole: i32) {
    let Some(Sign { to_past, leads_to, hold }) = act.sign else {
        return p.el("div", &["box"], |p| p.say("div", &["say"], if act.act == 2 { "Act 3 has no time travel." } else { "No time sign is active." }));
    };
    let risky = matches!(hold, Hold::Runs { risky: true, .. });
    p.el("div", &["box", if risky { "risky" } else { "live" }], |p| {
        let (left, words) = match hold {
            Hold::Waits => (whole, "Reach top speed and keep it. The sign stays active."),
            Hold::Runs { left, risky: false } => (left, "Keep the speed. If you slow down now, you start again."),
            Hold::Runs { left, risky: true } => (left, "Keep the speed! If you slow down now, the sign is lost."),
            Hold::Jumps => (0, "The jump begins."),
        };
        p.el("div", &["big"], |p| {
            p.say("b", &[], if to_past { "PAST sign" } else { "FUTURE sign" });
            p.say("span", &[], &format!("{}.{} s", left / 10, left % 10));
        });
        p.el("div", &["bar"], |p| {
            let done = (whole - left).max(0) as f32 * 100.0 / whole.max(1) as f32;
            p.sized("div", &[], Own::percent(done), |_| {});
        });
        p.say("div", &["say"], words);
        let stays = leads_to == act.era && hold != Hold::Jumps;
        p.text(&if stays { format!("It leads to the {}, where you are.", leads_to.name()) } else { format!("It leads to the {}.", leads_to.name()) });
    });
}

/// What decides about this zone's Good Future, the most pressing first.
fn future(p: &mut P, act: &Playing, hints: bool) {
    if act.time_attack {
        return p.text("Time Attack: a Good Future does not count here.");
    }
    // Without hints only what has happened, and nothing where the line below says it all.
    let pick = |asked: &'static str, plain: &'static str| if hints { asked } else { plain };
    let (words, good) = match act.future {
        Zone::Stones => ("You hold all 7 Time Stones: every Good Future is safe.", true),
        Zone::First(true) => (pick("This act is safe. Act 2 needs its teleporter broken too.", "This act is safe."), true),
        Zone::First(false) => (pick("Break the robot teleporter in the Past before you end this act.", ""), false),
        Zone::Second(true) => (pick("Both acts are done: finish this one for a Good Future in act 3.", "Both teleporters are broken."), true),
        Zone::Second(false) => (pick("Act 1 is done. Break this act's teleporter in the Past too.", "Act 1 is done."), !hints),
        Zone::Missed(_) => (pick("Act 1 ended without it. Only all 7 Time Stones can still save this zone.", "Act 1 ended with its teleporter whole."), false),
        Zone::Last(true) => ("This zone has its Good Future.", true),
        Zone::Last(false) => ("This zone has its Bad Future.", false),
    };
    if !words.is_empty() {
        p.say("b", &["say", if good { "yes" } else { "no" }], words);
    }
    if act.act == 2 {
        return;
    }
    let mut line = |label: &str, value: &str, style: &str| {
        p.el("div", &["line", style], |p| {
            p.say("span", &[], label);
            p.say("b", &[], value);
        });
    };
    if act.future != Zone::Stones {
        line("Robot teleporter", if act.broken { "Broken" } else { "Still whole" }, if act.broken { "yes" } else { "no" });
    }
    if let Some(broken) = act.projector {
        // It frees the animals of this act and counts for nothing else.
        line("Projector (not needed)", if broken { "Broken" } else { "Still whole" }, when(broken, "yes"));
    }
}

/// Without hints it counts, and names no way to the good ending.
fn ending(now: &Now, hints: bool) -> String {
    let missing = 7 - now.stones.count_ones();
    if missing == 0 {
        return "The good ending is safe.".into();
    }
    let rings: String = match now.chances() {
        0 => "no giant ring is left".into(),
        1 => "1 giant ring is ahead".into(),
        n => format!("{n} giant rings are ahead"),
    };
    let stones: String = if missing == 1 { "1 Time Stone is missing".into() } else { format!("{missing} Time Stones are missing") };
    if !hints {
        format!("{stones}, {rings}.")
    } else if now.zone_missed() {
        format!("Good ending: only with all 7 Time Stones now. {stones}, {rings}.")
    } else {
        format!("Good ending: a Good Future in all 7 zones, or all 7 Time Stones. {stones}, {rings}.")
    }
}

/// It stands at the end of acts 1 and 2 until all stones are held.
fn has_giant_ring(now: &Now, act: &Playing) -> bool {
    act.act < 2 && !act.time_attack && !now.all_stones()
}

fn giant_ring(p: &mut P, now: &Now, act: &Playing) {
    if !has_giant_ring(now, act) {
        return;
    }
    let missing = GATE - act.rings;
    let words: String = match missing {
        1 => "1 more ring".into(),
        2.. => format!("{missing} more rings"),
        _ => format!("Open: keep {GATE} rings"),
    };
    p.el("div", &["line", if missing > 0 { "now" } else { "yes" }], |p| {
        p.say("span", &[], "Giant ring at the end");
        p.say("b", &[], &words);
    });
}

fn zones(p: &mut P, now: &Now) {
    for (n, name) in ZONES.iter().enumerate() {
        let (words, style) = match n.cmp(&now.zone) {
            std::cmp::Ordering::Less if now.good_zones >> n & 1 != 0 => ("Good Future", "yes"),
            std::cmp::Ordering::Less => ("Bad Future", "no"),
            std::cmp::Ordering::Equal => ("You are here", "now"),
            std::cmp::Ordering::Greater => ("Ahead", ""),
        };
        p.el("div", &["line", style], |p| {
            p.say("span", &[], name);
            p.say("b", &[], words);
        });
    }
}

/// The figures of the act, on both pages.
fn foot(p: &mut P, now: &Now, act: &Playing) {
    p.el("div", &["foot"], |p| {
        if has_giant_ring(now, act) {
            let open = act.rings >= GATE;
            p.say("div", &[when(open, "open")], &format!("Rings {}/{GATE}", act.rings));
        } else {
            p.say("div", &[], &format!("Rings {}", act.rings));
        }
        let [minutes, seconds] = act.clock;
        let late = minutes >= 9;
        p.say("div", &[when(late, "late")], &format!("Time {minutes}:{seconds:02}{}", if late { " of 10" } else { "" }));
        p.say("div", &[], &format!("Lives {}", act.lives));
    });
}
