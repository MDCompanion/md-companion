// SPDX-License-Identifier: GPL-3.0-only
//! The Clues page: the messages the game has shown Ecco in this level, the newest first. It tells nothing before the game does.

use super::{Ask, TidesViews};
use crate::guide::GuideView;
use mdpages::ui::Page;
use mdpages::Act;

/// The bar beside a message has the colour of its square on the map.
pub const STYLE: &str = "
.eccoclues { display: flex; flex-direction: column; gap: calc(var(--mm) * 3); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 5); line-height: 1.25; color: #dfe4ec; }
.eccoclues .clue { flex: none; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); padding-left: calc(var(--mm) * 2); border-left: calc(var(--mm) * 0.8) solid #c9a2ff; }
.eccoclues .note { flex: none; }
.eccoclues .kept { flex: none; display: flex; flex-direction: column; align-items: flex-start; gap: calc(var(--mm) * 2); margin-top: auto; padding-top: calc(var(--mm) * 2); border-top: 1px solid #333a4a; }
.eccoclues .kept button { min-height: calc(var(--mm) * 12); padding: 0 calc(var(--mm) * 2.5); background: #1b202b; border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.5); }
";

pub const LOOK: &str = "
.look .eccoclues { color: var(--gs-text); gap: calc(var(--mm) * 4); }
.look .eccoclues .kept { border-top-color: var(--gs-border); }
.look .eccoclues .kept button { background: var(--gs-deep); border: 2px solid var(--gs-border); border-radius: 0; }
";

/// What is remembered of this level; empty when nothing is.
pub fn kept_line(guide: &GuideView) -> String {
    let r = &guide.remembered;
    let count = |n: i32, one: &str| (n > 0).then(|| format!("{n} {one}{}", if n == 1 { "" } else { "s" }));
    let parts: Vec<String> = [count(r.glyphs, "glyph"), count(r.clues, "clue"), r.pin.then(|| "your mark".into())].into_iter().flatten().collect();
    let list = match &parts[..] {
        [] => return String::new(),
        [one] => one.clone(),
        [first @ .., last] => format!("{} and {last}", first.join(", ")),
    };
    let trouble = if guide.trouble.is_some() { " An older record could not be read; it was left as it is." } else { "" };
    format!("Kept for this playthrough, in this level: {list}. A new game starts with none.{trouble}")
}

pub fn clues(p: &mut Page<Act<Ask>>, views: &TidesViews, forgets: bool) {
    p.el("div", &["eccoclues"], |p| {
        // Also while the game's own message covers the level.
        for clue in &views.guide.clues {
            p.el("div", &["clue"], |p| clue.pages.iter().for_each(|page| p.say("div", &[], page)));
        }
        if views.guide.clues.is_empty() {
            let note = if views.swim.map.on {
                "Nothing heard in this level yet. What the game tells Ecco here is kept to read again."
            } else {
                "Clues appear as Ecco swims through a level."
            };
            p.say("div", &["note"], note);
        }
        let line = kept_line(&views.guide);
        if !line.is_empty() {
            p.el("div", &["kept"], |p| {
                p.say("div", &[], &line);
                p.button(&[], Act::Do(Ask::Forget), |p| p.text(if forgets { "Press again to forget" } else { "Forget this level" }));
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::guide::Remembered;

    #[test]
    fn it_says_what_is_kept() {
        let line = |glyphs, clues, pin| kept_line(&GuideView { remembered: Remembered { glyphs, clues, pin }, ..GuideView::default() });
        assert_eq!(line(0, 0, false), "");
        assert!(line(1, 0, false).contains("level: 1 glyph. A"));
        assert!(line(2, 1, true).contains("level: 2 glyphs, 1 clue and your mark. A"));
    }
}
