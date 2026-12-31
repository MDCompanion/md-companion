// SPDX-License-Identifier: GPL-3.0-only
//! Optional "Show the way" guidance for Ecco: The Tides of Time (US Mega Drive cartridge).
//!
//! Pure reads over the live state already gathered by `guide` and `status`: never writes game memory,
//! never alters gameplay, and never invents destinations for levels or progression steps that existing
//! game state cannot establish.
//!
//! All user-facing strings stay within the character set of the game's cartridge font (letters, digits,
//! spaces, and `! " ' * + , - . : ?`), so the cartridge's font can write them.

use crate::guide::{GuideView, Mark};

/// Confirmed level numbers from work RAM (`$A7D0`) on the US Mega Drive cartridge.
pub const SECRET_CAVE: i32 = 0x04;
pub const OPENING_BAY: i32 = 0x08;
pub const TWO_TIDES: i32 = 0x09;
pub const SEA_OF_DARKNESS: i32 = 0x0f;
pub const SKYWAY: i32 = 0x14;
pub const GRAVITORBOX: i32 = 0x25;

/// Confirmed glyph numbers in Two Tides (`$09`) from the level's placed-things lists.
const TWO_TIDES_UPPER_BARRIER: i32 = 0x12;
const TWO_TIDES_KEY: i32 = 0x13;
const TWO_TIDES_LOWER_BARRIER: i32 = 0x15;
/// Where those three stand in the cartridge's own lists. A changed level gets no words of ours.
const TWO_TIDES_UPPER_AT: [i32; 2] = [320, 1848];
const TWO_TIDES_KEY_AT: [i32; 2] = [1440, 2392];
const TWO_TIDES_LOWER_AT: [i32; 2] = [1024, 2768];
/// Where the cartridge's lists place the two key glyphs and two barrier glyphs of Sea of Darkness.
const SEA_KEYS_AT: [[i32; 2]; 2] = [[3600, 632], [120, 1888]];
const SEA_BARRIERS_AT: [[i32; 2]; 2] = [[1296, 960], [2240, 1584]];
/// What stands beside the count where a ring has no arrow.
const RING_NOTE: &str = "Green ring: a place, not the way.";
/// How `GuideView::key` begins in the cartridge's own Secret Cave: the level number and its first map word.
const SECRET_CAVE_KEY: &str = "4.f5160.";

/// Confirmed opening clue glyph in Secret Cave (`$04`): message number `$59` at (224, 488).
const SECRET_CAVE_CLUE: i32 = 0x59;
const SECRET_CAVE_CLUE_AT: [f64; 2] = [224.0, 488.0];

/// The current objective and optional map destination when "Show the way" is enabled.
#[derive(Clone, Debug, PartialEq)]
pub struct Objective {
    /// Concise explanation of the current objective, or an honest scope note when unsupported.
    pub summary: String,
    /// Optional short progress line, such as "1 of 2 barriers open".
    pub progress: Option<String>,
    /// Destination in level pixels when reliably established and immediately reachable.
    pub target: Option<[f64; 2]>,
    /// True once all tracked objectives for this level are completed.
    pub completed: bool,
    /// True when this level has documented guidance coverage.
    pub supported: bool,
}

/// Directional pointer along the visible map border when the destination lies outside the viewport.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EdgePointer {
    /// Position inside the visible map box, in pen pixels.
    pub at: [f32; 2],
    /// Bearing toward the destination in degrees, 0 to the right and 90 down.
    pub angle: f32,
}

/// Whether the level in memory is as recorded, where we say something of our own of it.
fn is_as_recorded(level: i32, guide: &GuideView) -> bool {
    let has = |kind: &str, at: [i32; 2]| guide.marks.iter().any(|m| m.kind == kind && [m.x, m.y] == at);
    let is = |kind: &str, id: i32, at: [i32; 2]| guide.marks.iter().any(|m| m.kind == kind && m.id == id && [m.x, m.y] == at);
    match level {
        TWO_TIDES => {
            is("barrier", TWO_TIDES_UPPER_BARRIER, TWO_TIDES_UPPER_AT)
                && is("key", TWO_TIDES_KEY, TWO_TIDES_KEY_AT)
                && is("barrier", TWO_TIDES_LOWER_BARRIER, TWO_TIDES_LOWER_AT)
        }
        SEA_OF_DARKNESS => {
            guide.marks.len() == 4 && SEA_KEYS_AT.iter().all(|&at| has("key", at)) && SEA_BARRIERS_AT.iter().all(|&at| has("barrier", at))
        }
        SECRET_CAVE => guide.key.starts_with(SECRET_CAVE_KEY),
        _ => true,
    }
}

/// Whether "Show the way" is offered here at all: its button, line, ring and arrow.
pub fn offers(known: bool, level: Option<i32>, guide: &GuideView) -> bool {
    known && level.is_none_or(|level| is_as_recorded(level, guide))
}

/// Whether an arrow at the map's edge may point to the destination. Not in Two Tides, where the straight line goes
/// through rock and down into deep water with no air.
pub fn has_arrow(level: i32) -> bool {
    level != TWO_TIDES
}

/// The line under the objective.
pub fn progress_line(level: i32, objective: &Objective) -> Option<String> {
    let progress = objective.progress.as_ref()?;
    Some(if objective.target.is_some() && !has_arrow(level) {
        format!("{}. {RING_NOTE}", progress.replace(" barriers", ""))
    } else {
        progress.clone()
    })
}

/// Returns the current objective when "Show the way" is enabled and offered here, or `None`.
pub fn guidance(enabled: bool, known: bool, level: Option<(i32, &str)>, guide: &GuideView) -> Option<Objective> {
    if !enabled || !offers(known, level.map(|l| l.0), guide) {
        return None;
    }
    let Some((number, name)) = level.filter(|&(n, _)| n != 0) else {
        return Some(unavailable("No level objective available here."));
    };
    Some(match number {
        TWO_TIDES => two_tides(guide),
        SEA_OF_DARKNESS => sea_of_darkness(guide),
        SECRET_CAVE => secret_cave(guide),
        OPENING_BAY => Objective {
            summary: "Swim right for a new game, or left for passwords.".into(),
            progress: None,
            target: None,
            completed: false,
            supported: true,
        },
        SKYWAY | GRAVITORBOX => unmapped_key_level(name, guide),
        _ => unsupported(name),
    })
}

fn unavailable(summary: &str) -> Objective {
    Objective { summary: summary.into(), progress: None, target: None, completed: false, supported: false }
}

fn unsupported(name: &str) -> Objective {
    let summary = if name.is_empty() {
        "Show the way is not mapped for this level yet.".into()
    } else {
        format!("Show the way is not mapped for {name} yet.")
    };
    Objective { summary, progress: None, target: None, completed: false, supported: false }
}

fn unmapped_key_level(name: &str, guide: &GuideView) -> Objective {
    if guide.key_held {
        Objective {
            summary: "You hold a key song, but this level's destination is not mapped yet.".into(),
            progress: None,
            target: None,
            completed: false,
            supported: false,
        }
    } else {
        unsupported(name)
    }
}

fn place_of(mark: &Mark) -> [f64; 2] {
    [mark.x as f64, mark.y as f64]
}

fn nearest<'a>(marks: &[&'a Mark], from: Option<[f64; 2]>) -> Option<&'a Mark> {
    let Some([fx, fy]) = from else {
        return marks.first().copied();
    };
    marks.iter().copied().min_by(|a, b| {
        let dist = |m: &Mark| {
            let (dx, dy) = (m.x as f64 - fx, m.y as f64 - fy);
            dx * dx + dy * dy
        };
        dist(a).total_cmp(&dist(b))
    })
}

/// Two Tides (`$09`): one key glyph (`$13`) and two barriers (`$12` upper, `$15` lower). Opening the
/// upper barrier uses the key song, so Ecco must touch the key glyph again for the lower one.
///
/// The destination is a place only (see `has_arrow`). The ways told are the recorded ones
/// (`bot/two-tides-glyphs.md`), each from where it starts; none is on record to the lower barrier or
/// past it.
fn two_tides(guide: &GuideView) -> Objective {
    let open_of = |id: i32| guide.marks.iter().any(|m| m.kind == "barrier" && m.id == id && m.open);
    let (upper, lower) = (open_of(TWO_TIDES_UPPER_BARRIER), open_of(TWO_TIDES_LOWER_BARRIER));
    let (summary, at) = match (upper, lower, guide.key_held) {
        (false, _, false) => ("From the top, swim right, then down the right side. Touch the key glyph for its song.", Some(TWO_TIDES_KEY_AT)),
        (false, _, true) => ("From the key glyph, go back up, then down the left side. Sing to the upper barrier.", Some(TWO_TIDES_UPPER_AT)),
        (true, false, false) => ("Touch the key glyph again for its song, then open the lower barrier.", Some(TWO_TIDES_KEY_AT)),
        (true, false, true) => ("Sing to the lower barrier glyph to open the passage.", Some(TWO_TIDES_LOWER_AT)),
        (true, true, _) => ("Both barriers are open. The way on is not mapped yet.", None),
    };
    Objective {
        summary: summary.into(),
        progress: Some(format!("{} of 2 barriers open", usize::from(upper) + usize::from(lower))),
        target: at.map(|at| at.map(f64::from)),
        completed: upper && lower,
        supported: true,
    }
}

/// Sea of Darkness (`$0F`): two key glyphs and two barrier glyphs, with no other barrier sorts.
/// Because the barrier order is not established by a verified route, unseen glyphs are not guessed
/// while multiple barriers remain shut. Once a glyph has been met (so Ecco reached it), or when
/// only a single closed barrier remains while holding a key song, that destination is marked.
fn sea_of_darkness(guide: &GuideView) -> Objective {
    let keys: Vec<&Mark> = guide.marks.iter().filter(|m| m.kind == "key").collect();
    let barriers: Vec<&Mark> = guide.marks.iter().filter(|m| m.kind == "barrier").collect();
    let total = barriers.len();
    let closed: Vec<&Mark> = barriers.iter().copied().filter(|b| !b.open).collect();
    let open = total - closed.len();
    let progress = Some(format!("{open} of {total} barriers open"));
    if closed.is_empty() {
        let summary = "Both barriers are open. The way on is not mapped yet.".into();
        return Objective { summary, progress, target: None, completed: true, supported: true };
    }
    let from = guide.at.map(|p| [p.x, p.y]);
    if guide.key_held {
        let met_closed: Vec<&Mark> = closed.iter().copied().filter(|b| b.met).collect();
        if let Some(barrier) = nearest(&met_closed, from) {
            Objective {
                summary: "Sing to the closed barrier you met to open it.".into(),
                progress,
                target: Some(place_of(barrier)),
                completed: false,
                supported: true,
            }
        } else if closed.len() == 1 {
            Objective {
                summary: "Sing to the remaining barrier glyph to open it.".into(),
                progress,
                target: Some(place_of(closed[0])),
                completed: false,
                supported: true,
            }
        } else {
            Objective {
                summary: "You hold a key song. It opens a barrier glyph.".into(),
                progress,
                target: None,
                completed: false,
                supported: true,
            }
        }
    } else {
        let met_keys: Vec<&Mark> = keys.iter().copied().filter(|k| k.met).collect();
        if let Some(key) = nearest(&met_keys, from) {
            Objective {
                summary: "A key glyph you have met gives a key song.".into(),
                progress,
                target: Some(place_of(key)),
                completed: false,
                supported: true,
            }
        } else {
            Objective {
                summary: "A key glyph gives a key song, which opens a barrier glyph.".into(),
                progress,
                target: None,
                completed: false,
                supported: true,
            }
        }
    }
}

/// Secret Cave (`$04`): singing to the glyph near the start at (224, 488) plays message `$59`.
/// Once heard in this playthrough, later steps in the level are not mapped.
fn secret_cave(guide: &GuideView) -> Objective {
    if guide.clues.iter().any(|c| c.n == SECRET_CAVE_CLUE) {
        Objective {
            summary: "Opening clue heard. See Clues. Later steps are not mapped yet.".into(),
            progress: Some("1 of 1 clue heard".into()),
            target: None,
            completed: true,
            supported: true,
        }
    } else {
        Objective {
            summary: "Sing to the clue glyph near the start for its message.".into(),
            progress: Some("0 of 1 clue heard".into()),
            target: Some(SECRET_CAVE_CLUE_AT),
            completed: false,
            supported: true,
        }
    }
}

/// Computes an inset border pointer when `dest` lies outside `[0..room[0], 0..room[1]]`.
/// Returns `None` when `dest` is already visible inside the map box.
pub fn edge_pointer(dest: [f32; 2], origin: [f32; 2], room: [f32; 2], margin: f32) -> Option<EdgePointer> {
    if room[0] <= 0.0 || room[1] <= 0.0 {
        return None;
    }
    if dest[0] >= 0.0 && dest[1] >= 0.0 && dest[0] <= room[0] && dest[1] <= room[1] {
        return None;
    }
    let inset_x = margin.max(0.0).min(room[0] * 0.45);
    let inset_y = margin.max(0.0).min(room[1] * 0.45);
    let (min_x, max_x) = (inset_x, room[0] - inset_x);
    let (min_y, max_y) = (inset_y, room[1] - inset_y);
    let from = if origin[0] >= 0.0 && origin[1] >= 0.0 && origin[0] <= room[0] && origin[1] <= room[1] {
        [origin[0].clamp(min_x, max_x), origin[1].clamp(min_y, max_y)]
    } else {
        [room[0] * 0.5, room[1] * 0.5]
    };
    let (dx, dy) = (dest[0] - from[0], dest[1] - from[1]);
    if dx.abs() < 1e-4 && dy.abs() < 1e-4 {
        return None;
    }
    let tx = if dx > 0.0 {
        (max_x - from[0]) / dx
    } else if dx < 0.0 {
        (min_x - from[0]) / dx
    } else {
        f32::INFINITY
    };
    let ty = if dy > 0.0 {
        (max_y - from[1]) / dy
    } else if dy < 0.0 {
        (min_y - from[1]) / dy
    } else {
        f32::INFINITY
    };
    let t = tx.min(ty).max(0.0);
    let at = [(from[0] + dx * t).clamp(min_x, max_x), (from[1] + dy * t).clamp(min_y, max_y)];
    Some(EdgePointer { at, angle: dy.atan2(dx).to_degrees() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::guide::{Clue, Place};

    fn mark(kind: &'static str, id: i32, x: i32, y: i32, open: bool, met: bool) -> Mark {
        Mark { kind, id, x, y, open, seen: met, met }
    }

    fn two_tides_guide(key_held: bool, upper_open: bool, lower_open: bool) -> GuideView {
        GuideView {
            key: "9.test".into(),
            marks: vec![
                mark("barrier", TWO_TIDES_UPPER_BARRIER, 320, 1848, upper_open, false),
                mark("key", TWO_TIDES_KEY, 1440, 2392, false, false),
                mark("barrier", TWO_TIDES_LOWER_BARRIER, 1024, 2768, lower_open, false),
            ],
            key_held,
            ..GuideView::default()
        }
    }

    fn sea_of_darkness_guide(key_held: bool, open: [bool; 2], met_keys: [bool; 2], met_barriers: [bool; 2], at: Option<[f64; 2]>) -> GuideView {
        GuideView {
            key: "f.test".into(),
            marks: vec![
                mark("key", 1, 3600, 632, false, met_keys[0]),
                mark("key", 2, 120, 1888, false, met_keys[1]),
                mark("barrier", 3, 1296, 960, open[0], met_barriers[0]),
                mark("barrier", 4, 2240, 1584, open[1], met_barriers[1]),
            ],
            key_held,
            at: at.map(|[x, y]| Place { x, y }),
            ..GuideView::default()
        }
    }

    fn font_safe(text: &str) -> bool {
        text.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, ' ' | '!' | '"' | '\'' | '*' | '+' | ',' | '-' | '.' | ':' | '?'))
    }

    #[test]
    fn disabled_or_unknown_copy_returns_no_guidance() {
        let guide = two_tides_guide(false, false, false);
        assert_eq!(guidance(false, true, Some((TWO_TIDES, "Two Tides")), &guide), None);
        assert_eq!(guidance(true, false, Some((TWO_TIDES, "Two Tides")), &guide), None);
        assert_eq!(guidance(false, false, Some((TWO_TIDES, "Two Tides")), &guide), None);
    }

    #[test]
    fn two_tides_follows_full_prerequisite_progression_and_completion() {
        // 1. Start: upper barrier locked, no key song -> must get key song first.
        let s1 = guidance(true, true, Some((TWO_TIDES, "Two Tides")), &two_tides_guide(false, false, false)).unwrap();
        assert_eq!(s1.target, Some([1440.0, 2392.0]));
        assert_eq!(s1.summary, "From the top, swim right, then down the right side. Touch the key glyph for its song.");
        assert_eq!(s1.progress.as_deref(), Some("0 of 2 barriers open"));
        assert!(!s1.completed && s1.supported);

        // 2. Key song held, both barriers shut -> back to the upper barrier, never on to the lower one behind it.
        let s2 = guidance(true, true, Some((TWO_TIDES, "Two Tides")), &two_tides_guide(true, false, false)).unwrap();
        assert_eq!(s2.target, Some([320.0, 1848.0]));
        assert!(s2.summary.ends_with("Sing to the upper barrier."));
        assert_eq!(s2.progress.as_deref(), Some("0 of 2 barriers open"));
        assert!(!s2.completed && s2.supported);

        // 3. Upper barrier opened, key song consumed -> return to key glyph for the lower barrier.
        let s3 = guidance(true, true, Some((TWO_TIDES, "Two Tides")), &two_tides_guide(false, true, false)).unwrap();
        assert_eq!(s3.target, Some([1440.0, 2392.0]));
        assert!(s3.summary.starts_with("Touch the key glyph again"));
        assert_eq!(s3.progress.as_deref(), Some("1 of 2 barriers open"));
        assert!(!s3.completed && s3.supported);

        // 4. Upper barrier open and key song held again -> sing to the lower barrier.
        let s4 = guidance(true, true, Some((TWO_TIDES, "Two Tides")), &two_tides_guide(true, true, false)).unwrap();
        assert_eq!(s4.target, Some([1024.0, 2768.0]));
        assert!(s4.summary.starts_with("Sing to the lower barrier"));
        assert_eq!(s4.progress.as_deref(), Some("1 of 2 barriers open"));
        assert!(!s4.completed && s4.supported);

        // 5. Both barriers open -> completed, no invented exit.
        let s5 = guidance(true, true, Some((TWO_TIDES, "Two Tides")), &two_tides_guide(false, true, true)).unwrap();
        assert_eq!(s5.target, None);
        assert_eq!(s5.summary, "Both barriers are open. The way on is not mapped yet.");
        assert_eq!(s5.progress.as_deref(), Some("2 of 2 barriers open"));
        assert!(s5.completed && s5.supported);

        // Rewind or load back before upper barrier opened: never speaks past the shut upper barrier.
        let s_back = guidance(true, true, Some((TWO_TIDES, "Two Tides")), &two_tides_guide(true, false, true)).unwrap();
        assert_eq!(s_back.target, Some([320.0, 1848.0]));
        assert!(s_back.summary.ends_with("Sing to the upper barrier."));
        assert!(!s_back.completed);
    }

    #[test]
    fn a_changed_cartridge_gets_neither_marks_nor_words() {
        let gives_nothing = |level: i32, guide: &GuideView| {
            assert!(!offers(true, Some(level), guide), "button, level {level}");
            assert_eq!(guidance(true, true, Some((level, "")), guide), None, "level {level}");
        };
        let two = two_tides_guide(false, false, false);
        let sea = sea_of_darkness_guide(false, [false, false], [false, false], [false, false], None);
        for (level, known) in [(TWO_TIDES, &two), (SEA_OF_DARKNESS, &sea)] {
            assert!(offers(true, Some(level), known));
            for n in 0..known.marks.len() {
                let mut moved = known.clone();
                moved.marks[n].x += 8;
                gives_nothing(level, &moved);
            }
        }
        let cave = |key: &str| GuideView { key: key.into(), ..GuideView::default() };
        assert!(offers(true, Some(SECRET_CAVE), &cave(SECRET_CAVE_KEY)));
        gives_nothing(SECRET_CAVE, &cave("4.f5200."));
    }

    #[test]
    fn two_tides_rings_a_place_without_an_arrow_and_says_so() {
        let at_start = guidance(true, true, Some((TWO_TIDES, "Two Tides")), &two_tides_guide(false, false, false)).unwrap();
        assert!(!has_arrow(TWO_TIDES) && has_arrow(SEA_OF_DARKNESS) && has_arrow(SECRET_CAVE));
        let line = progress_line(TWO_TIDES, &at_start).unwrap();
        assert_eq!(line, "0 of 2 open. Green ring: a place, not the way.");
        assert!(font_safe(&line));
        let done = guidance(true, true, Some((TWO_TIDES, "Two Tides")), &two_tides_guide(false, true, true)).unwrap();
        assert_eq!(progress_line(TWO_TIDES, &done).as_deref(), Some("2 of 2 barriers open"));
    }

    #[test]
    fn sea_of_darkness_never_guesses_unseen_order_but_guides_known_and_final_targets() {
        // Unseen start without key: no guessed destination.
        let start = guidance(true, true, Some((SEA_OF_DARKNESS, "Sea of Darkness")), &sea_of_darkness_guide(false, [false, false], [false, false], [false, false], None)).unwrap();
        assert_eq!(start.target, None);
        assert_eq!(start.progress.as_deref(), Some("0 of 2 barriers open"));
        assert!(!start.completed && start.supported);

        // Once a key glyph was met (or both met), return to the nearest met key when lacking a song.
        let met_key = guidance(true, true, Some((SEA_OF_DARKNESS, "Sea of Darkness")), &sea_of_darkness_guide(false, [false, false], [true, true], [false, false], Some([200.0, 1800.0]))).unwrap();
        assert_eq!(met_key.target, Some([120.0, 1888.0]));

        // Holding a key song with two unseen closed barriers: do not guess which barrier comes first.
        let two_unseen = guidance(true, true, Some((SEA_OF_DARKNESS, "Sea of Darkness")), &sea_of_darkness_guide(true, [false, false], [true, false], [false, false], None)).unwrap();
        assert_eq!(two_unseen.target, None);
        assert!(!two_unseen.completed && two_unseen.supported);

        // Holding a key song with one closed barrier already met: mark that barrier.
        let one_met = guidance(true, true, Some((SEA_OF_DARKNESS, "Sea of Darkness")), &sea_of_darkness_guide(true, [false, false], [true, false], [false, true], None)).unwrap();
        assert_eq!(one_met.target, Some([2240.0, 1584.0]));

        // Holding a key song with only one closed barrier remaining: mark the sole remaining barrier.
        let last_one = guidance(true, true, Some((SEA_OF_DARKNESS, "Sea of Darkness")), &sea_of_darkness_guide(true, [true, false], [false, false], [false, false], None)).unwrap();
        assert_eq!(last_one.target, Some([2240.0, 1584.0]));
        assert_eq!(last_one.progress.as_deref(), Some("1 of 2 barriers open"));

        // Both barriers open: completed, no invented exit.
        let done = guidance(true, true, Some((SEA_OF_DARKNESS, "Sea of Darkness")), &sea_of_darkness_guide(false, [true, true], [true, true], [true, true], None)).unwrap();
        assert_eq!(done.target, None);
        assert_eq!(done.progress.as_deref(), Some("2 of 2 barriers open"));
        assert!(done.completed && done.supported);
    }

    #[test]
    fn secret_cave_marks_opening_clue_until_heard() {
        let mut guide = GuideView { key: SECRET_CAVE_KEY.into(), ..GuideView::default() };
        let before = guidance(true, true, Some((SECRET_CAVE, "Secret Cave")), &guide).unwrap();
        assert_eq!(before.target, Some(SECRET_CAVE_CLUE_AT));
        assert_eq!(before.progress.as_deref(), Some("0 of 1 clue heard"));
        assert!(!before.completed && before.supported);

        // Another message does not complete the start clue objective.
        guide.clues.push(Clue { n: 12, x: 100.0, y: 100.0, pages: vec!["OTHER".into()] });
        let still = guidance(true, true, Some((SECRET_CAVE, "Secret Cave")), &guide).unwrap();
        assert_eq!(still.target, Some(SECRET_CAVE_CLUE_AT));
        assert!(!still.completed);

        // Hearing message $59 completes the tracked objective without inventing later targets.
        guide.clues.push(Clue { n: SECRET_CAVE_CLUE, x: 224.0, y: 487.0, pages: vec!["CLUE".into()] });
        let after = guidance(true, true, Some((SECRET_CAVE, "Secret Cave")), &guide).unwrap();
        assert_eq!(after.target, None);
        assert_eq!(after.progress.as_deref(), Some("1 of 1 clue heard"));
        assert!(after.completed && after.supported);
    }

    #[test]
    fn unavailable_data_and_unsupported_levels_never_guess_destinations() {
        let empty = GuideView::default();
        for (level, name) in [
            (None, "none"),
            (Some((0, "")), "title"),
            (Some((0x10, "Crystal Springs")), "crystal springs"),
            (Some((SKYWAY, "Skyway")), "skyway"),
            (Some((GRAVITORBOX, "Gravitorbox")), "gravitorbox"),
        ] {
            let obj = guidance(true, true, level, &empty).expect(name);
            assert_eq!(obj.target, None, "{name}");
            assert!(!obj.completed, "{name}");
            assert!(!obj.supported, "{name}");
            assert!(font_safe(&obj.summary), "unsafe font char in: {}", obj.summary);
        }

        // Missing glyphs, or a missing level key: no line at all.
        for level in [TWO_TIDES, SEA_OF_DARKNESS, SECRET_CAVE] {
            assert_eq!(guidance(true, true, Some((level, "")), &empty), None, "{level}");
        }

        let held_skyway = guidance(true, true, Some((SKYWAY, "Skyway")), &GuideView { key_held: true, ..GuideView::default() }).unwrap();
        assert_eq!(held_skyway.target, None);
        assert!(!held_skyway.supported);
        assert!(font_safe(&held_skyway.summary));

        let bay = guidance(true, true, Some((OPENING_BAY, "Opening bay")), &empty).unwrap();
        assert_eq!(bay.target, None);
        assert!(bay.supported && !bay.completed);
        assert!(font_safe(&bay.summary));
    }

    #[test]
    fn all_objective_strings_use_only_game_font_characters() {
        let samples = [
            guidance(true, true, Some((TWO_TIDES, "Two Tides")), &two_tides_guide(false, false, false)).unwrap(),
            guidance(true, true, Some((TWO_TIDES, "Two Tides")), &two_tides_guide(true, false, false)).unwrap(),
            guidance(true, true, Some((TWO_TIDES, "Two Tides")), &two_tides_guide(false, true, false)).unwrap(),
            guidance(true, true, Some((TWO_TIDES, "Two Tides")), &two_tides_guide(true, true, false)).unwrap(),
            guidance(true, true, Some((TWO_TIDES, "Two Tides")), &two_tides_guide(false, true, true)).unwrap(),
            guidance(true, true, Some((SEA_OF_DARKNESS, "Sea of Darkness")), &sea_of_darkness_guide(false, [false, false], [false, false], [false, false], None)).unwrap(),
            guidance(true, true, Some((SEA_OF_DARKNESS, "Sea of Darkness")), &sea_of_darkness_guide(false, [false, false], [true, false], [false, false], None)).unwrap(),
            guidance(true, true, Some((SEA_OF_DARKNESS, "Sea of Darkness")), &sea_of_darkness_guide(true, [false, false], [false, false], [false, false], None)).unwrap(),
            guidance(true, true, Some((SEA_OF_DARKNESS, "Sea of Darkness")), &sea_of_darkness_guide(true, [false, false], [false, false], [true, false], None)).unwrap(),
            guidance(true, true, Some((SEA_OF_DARKNESS, "Sea of Darkness")), &sea_of_darkness_guide(true, [true, false], [false, false], [false, false], None)).unwrap(),
            guidance(true, true, Some((SEA_OF_DARKNESS, "Sea of Darkness")), &sea_of_darkness_guide(false, [true, true], [false, false], [false, false], None)).unwrap(),
            guidance(true, true, Some((SECRET_CAVE, "Secret Cave")), &GuideView { key: SECRET_CAVE_KEY.into(), ..GuideView::default() }).unwrap(),
            guidance(true, true, Some((SECRET_CAVE, "Secret Cave")), &GuideView { key: SECRET_CAVE_KEY.into(), clues: vec![Clue { n: SECRET_CAVE_CLUE, x: 224.0, y: 488.0, pages: vec![] }], ..GuideView::default() }).unwrap(),
        ];
        for obj in samples {
            assert!(font_safe(&obj.summary), "unsafe summary: {}", obj.summary);
            if let Some(p) = &obj.progress {
                assert!(font_safe(p), "unsafe progress: {p}");
            }
        }
    }

    #[test]
    fn edge_pointer_appears_only_when_destination_is_off_screen() {
        let room = [400.0, 300.0];
        let centre = [200.0, 150.0];
        // Inside viewport -> no edge pointer.
        assert_eq!(edge_pointer([120.0, 80.0], centre, room, 16.0), None);
        assert_eq!(edge_pointer([0.0, 0.0], centre, room, 16.0), None);

        // Straight right -> right inset edge, angle 0.
        let right = edge_pointer([800.0, 150.0], centre, room, 16.0).unwrap();
        assert!((right.at[0] - 384.0).abs() < 0.01 && (right.at[1] - 150.0).abs() < 0.01);
        assert!(right.angle.abs() < 0.01);

        // Straight up -> top inset edge, angle -90.
        let up = edge_pointer([200.0, -200.0], centre, room, 16.0).unwrap();
        assert!((up.at[0] - 200.0).abs() < 0.01 && (up.at[1] - 16.0).abs() < 0.01);
        assert!((up.angle + 90.0).abs() < 0.01);

        // Origin outside viewport falls back to viewport centre cleanly.
        let fallback = edge_pointer([-100.0, 150.0], [-50.0, -50.0], room, 16.0).unwrap();
        assert!((fallback.at[0] - 16.0).abs() < 0.01 && (fallback.at[1] - 150.0).abs() < 0.01);
        assert!((fallback.angle.abs() - 180.0).abs() < 0.01);
    }
}
