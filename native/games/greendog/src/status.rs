// SPDX-License-Identifier: GPL-3.0-only
//! The game can reset the throw limit at a new stage without resetting the score.

use crate::look::Bar;
use crate::sprites::{discs_in_flight, same_code};
use crate::wideview::{SCENE, STAGES};
use mdpages::ui::{Look, Own, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::watched::Watched;
use shared::{Bytes, View};

pub struct Discs {
    limit: i32,
    flying: i32,
    blocked: bool,
    points_left: i32,
}
say::fields!(Discs { limit, flying, blocked, points_left });

pub struct Reader;

impl View for Reader {
    type Seen = Option<Discs>;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Self::Seen {
        // The attract sequence ($18D0) plays through real stages too.
        if !STAGES.contains(&ram.u16(SCENE)) || ram.u16(0x361c) != 0 || !same_code(rom) {
            return None;
        }
        let limit = ram.u16(0x20b6);
        if !(1..=3).contains(&limit) || ram.u16(0x20f2) == 0x18 {
            return None;
        }
        let flying = discs_in_flight(ram)?;
        // $1DEC raises the limit when the ten-thousands change. Read the score it acted on
        // ($1E16), since points can already be accruing towards the next update.
        let digits = ram.u16(0x3612);
        let mut points = 0;
        for shift in [12, 8, 4, 0] {
            let digit = (digits >> shift) & 15;
            if digit > 9 {
                return None;
            }
            points = points * 10 + digit;
        }
        // This same flag makes the bar flash ($1CDC) and blocks normal throws ($1472E).
        let blocked = ram.u16(0x20b2) != 0;
        Some(Discs { limit, flying, blocked, points_left: 10_000 - points })
    }
}

const STYLE: &str = "
.gd { display: flex; flex-direction: column; gap: 0.4em; padding: 0.6em; font-size: calc(var(--mm) * 5.4); line-height: 1.15; color: #d4edeb; }
.gd .count { color: #ffffff; font-size: 1.35em; }
.gd .warning { color: #ffb55d; }
.gd .goal { border-top: 2px solid #35635e; padding-top: 0.45em; color: #ffdc75; }
.gd .track { height: 0.36em; background: #244441; }
.gd .track span { display: block; height: 100%; background: #68ddc4; }
";

const LOOK: &str = "
.look .gd, .look .gd .count, .look .gd .warning, .look .gd .goal { color: var(--gs-text); }
.look .gd .goal { border-color: var(--gs-text); }
.look .gd .track { background: var(--gs-back); }
.look .gd .track span { background: var(--gs-text); }
";

/// The view, and whether the running copy has the code it is read from.
/// The last field is the border of the last time, worn until a stage shows the bar again.
pub struct Panel(Watched<Reader>, bool, Option<Look>, Option<Look>, Option<Bar>, Option<Bar>, Option<Bar>);

impl Panel {
    pub fn new() -> Self {
        Self(Watched::new(Reader), false, None, None, None, None, None)
    }
}

impl Panel {
    pub(crate) fn recall(&mut self, kept: &Kept) {
        self.6 = kept.get("look").and_then(Look::read).and_then(|last| Bar::of(&last));
    }
}

impl Game for Panel {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.4, 6.4], look: &[LOOK] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        // The same letters twice, half a second apart: not a picture that is still coming in.
        if self.2.is_none() && c.frame % 30 == 0 {
            let now = crate::look::read(c.rom, c.ram, c.vdp);
            if now.is_some() && now == self.3 {
                let bar = self.4.as_ref().or(self.6.as_ref());
                self.2 = now.as_ref().map(|look| bar.map_or_else(|| look.clone(), |bar| bar.round(look)));
            }
            self.3 = now;
        }
        // The border comes from the status bar, so it may be read before the letters or after them.
        if self.4.is_none() && c.frame % 30 == 0 && same_code(c.rom) {
            let now = crate::look::bar(c.ram, c.vdp);
            if now.is_some() && now == self.5 {
                self.4 = now.clone();
                if let (Some(look), Some(bar)) = (&mut self.2, &now) {
                    *look = bar.round(look);
                }
            }
            self.5 = now;
        }
        if self.0.after_frame(c) {
            self.1 = same_code(c.rom);
        }
    }

    fn look(&self) -> Option<&Look> {
        self.2.as_ref()
    }

    fn added_now(&self, _key: &str) -> Now {
        // Every entry is of this one page, which stays empty on another copy.
        if self.1 {
            Now::Unknown
        } else {
            Now::Absent
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("status", "Status")]
    }

    fn page<'a>(&'a self, _id: &str, _room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        p.el("div", &["gd"], |p| {
            let Some(Some(discs)) = self.0.seen() else {
                return p.say("div", &[], "Start a stage to see your disc limit.");
            };
            p.say("div", &[], "Normal throws");
            let limit = match discs.limit {
                1 => "One disc at a time",
                2 => "Up to two discs at once",
                _ => "Up to three discs at once",
            };
            p.say("div", &["count"], limit);
            // A throw is also refused while as many discs are out as the limit allows ($14756).
            let none = if discs.flying >= discs.limit { ": limit reached" } else { "" };
            p.say("div", &[], &format!("{} in flight{none}", discs.flying));
            if discs.blocked {
                p.say("div", &["warning"], "Throws blocked while the damage bar flashes.");
            }
            if discs.limit < 3 {
                let next = if discs.limit == 1 { "second" } else { "third" };
                let left = discs.points_left;
                let unit = if left == 1 { "point" } else { "points" };
                p.say("div", &["goal"], &format!("{left} more {unit} for a {next} disc."));
                p.el("div", &["track"], |p| {
                    p.sized("span", &[], Own::percent((10_000 - left) as f32 / 100.0), |_| {});
                });
            }
        });
    }

    fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
        None
    }
}
