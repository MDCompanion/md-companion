// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Chakan: what the flasks held make, under the game's own sign for each mix, and how far each
//! world is.

use crate::status::{clock, skulls, Reader, Status, FLASKS, MIXES};
use mdpages::ui::{when, Look, Own, Page, PictureId};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Shelf, Style, Wanted};
use shared::watched::Watched;

/// Narrower than this many millimetres, a mix's effect stands under its name, and the worlds in one column.
const NARROW: f32 = 125.0;
/// The most a sign measures, in millimetres.
const SIGN: f32 = 8.2;
const PICTURES: [&str; 12] =
    ["ck0", "ck1", "ck2", "ck3", "ck4", "ck5", "ck6", "ck7", "ck8", "ck9", "ck10", "ck11"];

const STYLE: &str = "
.ck { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); height: 100%; box-sizing: border-box; padding: calc(var(--mm)); font-size: calc(var(--mm) * 5); line-height: 1.1; color: #cdd6c4; }
.ck b { color: #ffffff; }
.ck .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.1em 0.8em; font-size: calc(var(--mm) * 5.6); padding: 0 0.3em; }
.ck .held { display: flex; align-items: center; gap: 0.3em; white-space: nowrap; }
.ck i { flex: none; width: 0.8em; height: 0.86em; border-radius: 0.35em; border: 1px solid #dfe8d8; }
.ck i.blue { background: #4d7dff; }
.ck i.green { background: #35b36b; }
.ck i.red { background: #ea4438; }
.ck i.clear { background: #eef4f6; }
.ck .mixes { flex: 1; display: flex; flex-direction: column; min-height: 0; overflow-y: auto; }
.ck .mix { flex: 1 0 auto; display: flex; align-items: center; gap: 0.4em; border-top: 1px solid #343a37; padding: 0.05em 0.3em; }
.ck .mix.first { border-top: 2px solid #3d5148; }
.ck .mix .sign { flex: none; display: flex; justify-content: center; width: calc(var(--mm) * 8.2); }
.ck .mix .pair { flex: none; display: flex; gap: 0.22em; width: 2em; }
.ck .mix .name { flex: none; width: 7.2em; }
.ck .mix .effect { flex: 1; min-width: 0; }
.ck .mix .times { flex: none; width: 1.6em; text-align: right; }
.ck .mix .words { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.ck .mix.cannot, .ck .mix.cannot b { color: #8b958a; }
.ck .mix.cannot i { border-color: #6c746a; }
.ck .mix.warn .effect { color: #ffb648; }
.ck .mix.picked { background: #5b3a12; }
.ck .cursor { background: #123f4b; }
.ck .mix.cursor, .ck .mix.cursor b, .ck .missing { color: #d6f9ff; }
.ck .missing { width: 100%; padding: 0.15em 0; font-size: calc(var(--mm) * 5); }
.ck h3 { margin: 0; font-size: calc(var(--mm) * 6.2); color: #ffffff; padding: 0 0.2em; }
.ck .worlds { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 2); }
.ck .worlds.narrow { grid-template-columns: 1fr; }
.ck .world { border: 2px solid #3d5148; border-radius: calc(var(--mm) * 1.4); padding: calc(var(--mm) * 2); display: flex; flex-direction: column; gap: 0.5em; background: #0f1816; font-size: calc(var(--mm) * 5.8); }
.ck .world.here { border-color: #e08a2c; background: #2c1f0e; }
.ck .world.done { color: #8b958a; }
.ck .line { display: flex; justify-content: space-between; gap: 0.5em; }
.ck .line.name { font-size: calc(var(--mm) * 7); }
.ck .sand { height: calc(var(--mm) * 1.8); border-radius: calc(var(--mm) * 0.9); background: #26332e; }
.ck .sand span { display: block; height: 100%; background: #d98b3a; }
.ck .sand.low span { background: #ea4438; }
";

// Unboxed title lettering. Leave selected, missing, warning and depleted states distinct.
const LOOK: &str = "
.look .ck { color: var(--gs-text); background: var(--gs-back); line-height: 1.25; }
.look .ck .top, .look .ck .missing, .look .ck .world, .look .ck .line.name { font-size: var(--gs-body); }
.look .ck h3, .look .ck .line.name b { font-size: var(--gs-head); }
.look .ck b, .look .ck h3 { color: var(--gs-text); }
.look .ck .mix { flex-wrap: wrap; }
.look .ck .mix .words.under { flex: none; width: 100%; }
.look .ck .world { gap: 0.2em; }
.look .ck .mix .times { width: 2.8em; }
.look .ck .worlds { min-height: 0; overflow-y: auto; }
.look .ck .line { flex-wrap: wrap; }
.look .ck .world, .look .ck .sand, .look .ck i { border-radius: 0; }
.look .ck .world { background: var(--gs-back); border-color: var(--gs-text); }
.look .ck .world.here { border-color: #e08a2c; background: #2c1f0e; }
.look .ck .world.done b, .look .ck .mix.cannot b { color: #8b958a; }
.look .ck .mix.cursor b, .look .ck .missing { color: #d6f9ff; }
";

pub struct Pages {
    pub watched: Watched<Reader>,
    look: Option<Look>,
}

impl Default for Pages {
    fn default() -> Pages {
        Pages { watched: Watched::new(Reader::default()), look: None }
    }
}

/// Nothing on these pages can be pressed.
type P<'a> = Page<'a, Act<()>>;

fn flask(p: &mut P, kind: &'static str) {
    p.el("i", &[kind], |_| {});
}

/// The name of a figure, and the figure.
fn held(p: &mut P, words: &str, figure: &str) {
    p.el("span", &["held"], |p| {
        p.say("span", &[], words);
        p.say("b", &[], figure);
    });
}

/// `signs`: each mix's picture with its size in screen pixels.
fn potions(p: &mut P, game: &Status, signs: &[Option<(PictureId, f32, f32)>], narrow: bool, themed: bool) {
    p.el("div", &["top"], |p| {
        for (kind, count) in FLASKS.iter().zip(&game.flasks) {
            p.el("span", &["held"], |p| {
                flask(p, kind);
                p.say("b", &[], &count.to_string());
            });
        }
        held(p, "Energy", &format!("{} of 6", skulls(game.energy)));
        if let Some(time) = game.time {
            held(p, "Time left", &clock(time));
        }
        // The recipe itself may be below the visible part of the list.
        if let Some(i) = game.missing_mix {
            let name = game.mixes[i].name;
            let [a, b] = MIXES[i].takes.map(|f| f as usize);
            let note = if a == b {
                format!("Cursor · {name} · Missing {} {}", 2 - game.flasks[a], FLASKS[a])
            } else if game.flasks[a] == 0 && game.flasks[b] == 0 {
                format!("Cursor · {name} · Missing 1 {} and 1 {}", FLASKS[a], FLASKS[b])
            } else {
                let colour = if game.flasks[a] == 0 { FLASKS[a] } else { FLASKS[b] };
                format!("Cursor · {name} · Missing 1 {colour}")
            };
            p.say("div", &["cursor", "missing"], &note);
        }
    });
    p.el("div", &["mixes"], |p| {
        for (i, mix) in game.mixes.iter().enumerate() {
            let classes = [
                when(mix.times == 0 || !mix.usable, "cannot"),
                when(mix.warn, "warn"),
                when(mix.picked, "picked"),
                when(game.missing_mix == Some(i), "cursor"),
                when(i % 4 == 0, "first"),
                "mix",
            ];
            p.el("div", &classes, |p| {
                p.el("span", &["sign"], |p| {
                    if let Some(&Some((picture, width, height))) = signs.get(i) {
                        p.picture(&[], picture, width, height);
                    }
                });
                p.el("span", &["pair"], |p| mix.takes.iter().for_each(|kind| flask(p, kind)));
                let times = if mix.times > 0 { format!("×{}", mix.times) } else { "–".to_string() };
                // The game's letters are wide: the name stands over what the mix does, and in a narrow column both go
                // under the signs and the count.
                let under = themed && narrow;
                if under {
                    p.say("b", &["times"], &times);
                }
                if themed || narrow {
                    p.el("span", &["words", when(under, "under")], |p| {
                        p.say("b", &[], mix.name);
                        p.say("span", &["effect"], &mix.effect);
                    });
                } else {
                    p.say("b", &["name"], mix.name);
                    p.say("span", &["effect"], &mix.effect);
                }
                if !under {
                    p.say("b", &["times"], &times);
                }
            });
        }
    });
}

fn worlds(p: &mut P, game: &Status, narrow: bool) {
    if game.plane > 1 {
        return p.say("h3", &[], "Every world is done");
    }
    p.say("h3", &[], if game.plane == 0 { "First plane" } else { "Second plane" });
    // Two by two as their doors lie round the portal place ($93FE4).
    p.el("div", &["worlds", when(narrow, "narrow")], |p| {
        for w in &game.worlds {
            p.el("div", &["world", when(w.here, "here"), when(w.done == 3, "done")], |p| {
                p.el("div", &["line", "name"], |p| {
                    p.say("b", &[], w.name);
                    let done = if w.done == 3 { "Done".to_string() } else { format!("{} of 3", w.done) };
                    p.say("b", &[], &done);
                });
                if w.done < 3 {
                    line(p, "Time left", &clock(w.time));
                    p.el("div", &["sand", when(w.sand < 0.2, "low")], |p| {
                        p.sized("span", &[], Own::percent((w.sand * 100.0).round() as f32), |_| {});
                    });
                }
                if game.plane == 0 {
                    line(p, w.weapon, if w.held { "Held" } else { "Not found" });
                }
                if w.marked {
                    line(p, "Marked spot", "Kept");
                }
            });
        }
    });
}

fn line(p: &mut P, words: &str, figure: &str) {
    p.el("div", &["line"], |p| {
        p.say("span", &[], words);
        p.say("b", &[], figure);
    });
}

impl Game for Pages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 5.2], look: &[LOOK] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if self.look.is_none() {
            self.look = crate::look::title(c.vdp);
        }
        // The lowest bit of the video chip's status tells a console of 50 frames a second.
        self.watched.view.hz = if c.vdp.status & 1 != 0 { 50 } else { 60 };
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("potions", "Potions"), Entry::new("worlds", "Worlds")]
    }

    fn added_now(&self, key: &str) -> mdpages::Now {
        if key == "mix-signs" && self.watched.seen().and_then(|seen| seen.signs.as_ref()).is_none() {
            return mdpages::Now::Absent;
        }
        mdpages::Now::Unknown
    }

    /// The potions in a stage and on the mixing screen, the worlds in the portal place.
    fn wanted(&self) -> Option<Wanted> {
        let game = self.watched.seen()?.game.as_ref()?;
        Some(Wanted { page: if game.mixing || !game.hub { "potions" } else { "worlds" }, scene: "" })
    }

    fn pictures(&self, shelf: &mut Shelf<()>) {
        let Some(signs) = self.watched.seen().and_then(|seen| seen.signs.as_ref()) else { return };
        for (name, sign) in PICTURES.iter().zip(signs) {
            let (width, pixels) = (sign.width as usize, sign.pixels.as_bytes());
            shelf.add(name, width, sign.height as usize, |x, y| match pixels[y * width + x] {
                b'o' => [0xee, 0x74, 0x10, 255],
                b'-' => [0x59, 0x44, 0x3a, 255],
                _ => [0; 4],
            });
        }
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let seen = self.watched.seen();
        let narrow = room.units() < NARROW;
        let potions_page = id == "potions";
        // Whole screen pixels for each of the game's: a sign is up to 32 across.
        let each = (SIGN * room.unit / 32.0).floor().max(1.0);
        let signs: Vec<_> = PICTURES
            .iter()
            .zip(seen.and_then(|seen| seen.signs.as_ref()).into_iter().flatten())
            .map(|(name, sign)| room.picture(name).map(|id| (id, sign.width as f32 * each, sign.height as f32 * each)))
            .collect();
        p.el("div", &["ck"], |p| match seen.and_then(|seen| seen.game.as_ref()) {
            Some(game) if potions_page => potions(p, game, &signs, narrow, room.look.is_some()),
            Some(game) => worlds(p, game, narrow),
            None if potions_page => p.say("div", &[], "Start a game to see what your potions make."),
            None => p.say("div", &[], "Start a game to see how far each world is."),
        });
    }
}
