// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Ranger X: health, power and flight, the special weapons with what the power is good for, and on
//! request the repairs and weapons lying in the stage.

use crate::buttons::types;
use crate::status::{Reader, Status};
use mdpages::ui::{Look, Own, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::watched::Watched;

const STYLE: &str = "
.rx { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.6); height: 100%; font-size: calc(var(--mm) * 5.4); line-height: 1.12; color: #fff; }
.rx .gauges { display: flex; flex-direction: column; gap: calc(var(--mm) * 1); padding: 0 .3em; }
.rx .pair { display: flex; gap: .9em; }
.rx .gauge { display: flex; width: 50%; gap: .4em; align-items: center; white-space: nowrap; }
.rx .name { width: 3.6em; }
.rx .bar { flex: 1; height: .6em; background: #22314a; border-radius: .3em; overflow: hidden; }
.rx .fill { height: 100%; background: #ffe95e; }
.rx .power .fill { background: #42e08a; }
.rx .flight .fill { background: #6fb4ff; }
.rx .gauge.cooling { width: 100%; }
.rx .gauge.cooling .name { width: auto; }
.rx .cooling .fill { background: #ff9a7a; }
.rx b { width: 2.7em; text-align: right; }
.rx .low b { color: #ff9a7a; }
.rx .low .fill { background: #ff6a3c; }
.rx .special { display: flex; justify-content: space-between; gap: .5em; padding: .18em .5em; background: #3a2608; color: #ffcf74; font-weight: bold; }
.rx .powered { color: #76f3b3; }
.rx .empty { color: #ff9a7a; }
.rx .weapons { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: calc(var(--mm) * 1); }
.rx .weapon { flex: 1 0 auto; max-height: 3.2em; display: flex; justify-content: space-between; gap: .6em; align-items: center; padding: .12em .5em; border: 2px solid #3d5c96; border-radius: calc(var(--mm) * 1.2); background: #0d1a33; }
.rx .weapon.chosen { border-color: #ffb02e; background: #3a2608; }
.rx .does { color: #b9d4ff; }
.rx .what { display: flex; gap: .3em; }
.rx .weapon b { width: auto; }
.rx .weapon.short b { color: #ff9a7a; }
.rx .foot { display: flex; align-items: center; justify-content: space-between; gap: .6em; padding: 0 .3em; min-height: calc(var(--mm) * 12); }
.rx .tap { min-height: calc(var(--mm) * 12); padding: 0 .8em; font-weight: bold; background: #1d3f7a; border: 2px solid #9fc4ff; border-radius: .4em; }
.rx .tap.on { background: #1c4a2c; border-color: #5dff8a; }
.rx .find { display: flex; gap: 1em; padding: 0 .3em; }
.rx .where { color: #ffe25b; }
.rx-wait { font-size: calc(var(--mm) * 5.4); color: #fff; }
";

const LOOK: &str = "
.look .rx, .look .rx-wait { color: var(--gs-text); }
.look .rx .name { width: 5em; }
.look .rx .gauge b { width: 3.6em; }
.look .rx .bar { background: var(--gs-back); border: 2px solid var(--gs-text); border-radius: 0; }
.look .rx .fill { background: var(--gs-text); }
.look .rx .power .fill { background: #42e08a; }
.look .rx .flight .fill { background: #6fb4ff; }
.look .rx .cooling .fill { background: #ff9a7a; }
.look .rx .low .fill { background: #ff6a3c; }
.look .rx .special { background: var(--gs-back); color: var(--gs-text); border: 2px solid var(--gs-text); }
.look .rx .weapon { background: var(--gs-back); border-color: var(--gs-text); border-radius: 0; }
.look .rx .does, .look .rx .where { color: var(--gs-text); }
.look .rx .weapon.chosen { background: var(--gs-text); color: var(--gs-back); }
.look .rx .weapon.chosen .does, .look .rx .weapon.chosen b { color: var(--gs-back); }
.look .rx .weapon.chosen.short b { background: var(--gs-back); color: #ff9a7a; }
.look .rx .tap { background: var(--gs-back); color: var(--gs-text); border: 2px solid var(--gs-text); border-radius: 0; frame: none; }
.look .rx .tap.on { background: var(--gs-text); color: var(--gs-back); }
";

mod lettering {
    use mdpages::gamestyle::{from_rom, StyleFacts};
    use mdpages::ui::Look;
    use crate::status::us;

    // $2132 writes ASCII minus space on palette line 3. Some punctuation slots
    // contain pictures, so leave those characters to the ordinary typeface.
    const FACTS: StyleFacts = StyleFacts {
        text: 7,
        back: 0,
        capitals: true,
        frame_line: Some(3),
        frame: Some([64; 9]), // Outside the font, an empty tile. No window border.
        ..StyleFacts::new(0, 0x3a, |code| {
            let c = (code as u8 + b' ') as char;
            (c.is_ascii_alphanumeric() || "!()-./?".contains(c)).then_some(c)
        })
    };

    // $E5BA seeds a 4 KiB circular dictionary before consuming each group
    // of eight tokens, least significant flag first. Copies can overlap.
    fn font(packed: &[u8]) -> Option<Vec<u8>> {
        let mut ring: [u8; 4096] = std::array::from_fn(|i| match i {
            0..=3327 => (i / 13) as u8,
            3328..=3583 => (i - 3328) as u8,
            3584..=3839 => (3839 - i) as u8,
            3840..=3967 => 0,
            _ => 32,
        });
        let mut bytes = packed.iter().copied();
        let mut out = Vec::with_capacity(2048 + 32);
        while let Some(flags) = bytes.next() {
            for bit in 0..8 {
                let first = bytes.next()?;
                let literal = flags & (1 << bit) != 0;
                let (start, count) = if literal {
                    (0, 1)
                } else {
                    let pair = usize::from(bytes.next()?);
                    (usize::from(first) | ((pair & 0xf0) << 4), (pair & 15) + 3)
                };
                for i in 0..count {
                    let b = if literal { first } else { ring[(start + i) & 0xfff] };
                    ring[(0xfee + out.len()) & 0xfff] = b;
                    out.push(b);
                    if out.len() == 2048 {
                        return Some(out);
                    }
                }
            }
        }
        None
    }

    pub fn read(rom: &[u8]) -> Option<Look> {
        // Only the US release has been traced. Do this once when opening the pages.
        if !us(rom) {
            return None;
        }
        // $12A0 selects the font at $D7000 + the relative offset at $D701C.
        // The directory is big endian, the two sizes in the block are little endian.
        let offset = u32::from_be_bytes(rom.get(0xd701c..0xd7020)?.try_into().ok()?);
        let block = rom.get(0xd7000usize.checked_add(offset as usize)?..)?;
        let packed = u32::from_le_bytes(block.get(..4)?.try_into().ok()?);
        let size = u32::from_le_bytes(block.get(4..8)?.try_into().ok()?);
        if packed != 556 || size != 2048 {
            return None;
        }
        let mut tiles = font(block.get(8..8 + packed as usize)?)?;
        // $126A copies the four palette lines starting at $1456.
        tiles.extend_from_slice(rom.get(0x14b6..0x14d6)?);
        from_rom(&FACTS, &tiles, 0, 2048)
    }
}

/// What can be pressed: the button for the repairs and weapons lying in the stage.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Show;

pub struct Pages {
    pub watched: Watched<Reader>,
    show: bool,
    look: Option<Look>,
    /// The cartridge is one that is read: its control types were found.
    read: bool,
    /// The player's choice of the thrust cooling bar.
    cooling: bool,
}

type P<'a> = Page<'a, Act<Show>>;

fn cooling_chosen(kept: &Kept) -> bool {
    kept.get(crate::THRUST_COOLING.name) != Some("off")
}

/// What the program before this one kept.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if record("finds.json").is_some_and(|bytes| bytes == b"true") {
        kept.fill("finds", "on");
    }
}

const LOW: i32 = 25;

fn gauge(p: &mut P, kind: &str, name: &str, now: i32) {
    let low = if now < LOW { "low" } else { "" };
    p.el("div", &["gauge", kind, low], |p| {
        p.say("span", &["name"], name);
        p.el("div", &["bar"], |p| p.sized("div", &["fill"], Own::percent(now as f32), |_| {}));
        p.say("b", &[], &format!("{now}%"));
    });
}

// Keep the selection in sight even when the list scrolls past it.
fn special(p: &mut P, game: &Status) {
    let Some(w) = game.weapons.iter().find(|w| w.chosen) else { return };
    let (style, cue) = match () {
        _ if game.lost => ("", "Offline"),
        _ if game.changing => ("", "Switching"),
        _ if game.active => ("powered", w.left.as_str()),
        _ if !w.ready => ("empty", "Recharge in light"),
        _ if game.joined => ("powered", "Powered · exit to use"),
        _ => ("powered", "Power ready"),
    };
    p.el("div", &["special"], |p| {
        p.say("span", &[], w.name);
        p.say("span", &[style], cue);
    });
}

// The Bike button cycles forward through found weapons, wrapping at the end.
fn alternative(game: &Status) -> Option<&'static str> {
    if game.changing || game.active {
        return None;
    }
    let i = game.weapons.iter().position(|w| w.chosen && !w.ready)?;
    let next = game.weapons[i + 1..].iter().chain(&game.weapons[..i]).find(|w| w.ready)?;
    Some(next.name)
}

fn hint(p: &mut P, game: &Status) {
    let (change, action) = match () {
        _ if game.lost => return p.say("span", &[], ""),
        _ if !game.joined && game.flight < LOW => return p.say("span", &[], "Land to cool the booster"),
        _ if game.joined => ("Tap Bike to switch", "Cycle to"),
        _ if game.dock => ("Dock to switch", "Dock to pick"),
        _ if game.bike.is_some() => ("Join the bike to switch", "Enter bike to pick"),
        _ => return p.say("span", &[], "Light restores power"),
    };
    if let Some(next) = alternative(game) {
        p.say("span", &[], &format!("{action} {next}"));
    } else {
        p.say("span", &[], change);
    }
}

fn status(p: &mut P, game: &Status, show: bool, cooling: bool) {
    p.el("div", &["gauges"], |p| {
        p.el("div", &["pair"], |p| {
            gauge(p, "", "Health", game.health);
            if let Some(bike) = game.bike {
                gauge(p, "", "Bike", bike);
            }
        });
        p.el("div", &["pair"], |p| {
            gauge(p, "power", "Power", game.power);
            gauge(p, "flight", "Flight", game.flight);
        });
        if cooling && game.cooling > 0 {
            p.el("div", &["gauge", "cooling"], |p| {
                p.say("span", &["name"], "Thrust cooling");
                p.el("div", &["bar"], |p| p.sized("div", &["fill"], Own::percent(game.cooling as f32), |_| {}));
            });
        }
    });
    special(p, game);
    p.el("div", &["weapons"], |p| {
        for w in &game.weapons {
            let chosen = if w.chosen { "chosen" } else { "" };
            let active = w.chosen && game.active && !game.lost && !game.changing;
            let short = if w.ready || active { "" } else { "short" };
            p.el("div", &["weapon", chosen, short], |p| {
                p.el("div", &["what"], |p| {
                    p.say("span", &[], w.name);
                    p.say("span", &["does"], w.does);
                });
                p.say("b", &[], if active { "In use" } else { &w.left });
            });
        }
    });
    p.el("div", &["foot"], |p| {
        hint(p, game);
        let classes: &[&str] = if show { &["tap", "on"] } else { &["tap"] };
        p.button(classes, Act::Do(Show), |p| p.text(if show { "Hide what lies here" } else { "Show what lies here" }));
    });
    if show {
        for f in &game.finds {
            p.el("div", &["find"], |p| {
                p.say("div", &[], f.what);
                p.say("span", &["where"], &f.r#where);
            });
        }
        if game.finds.is_empty() {
            p.say("div", &["find"], "No repairs or weapons left in this stage.");
        }
    }
}

impl Pages {
    pub fn new(kept: &Kept) -> Pages {
        let show = kept.is_on("finds", false);
        let cooling = cooling_chosen(kept);
        Pages { watched: Watched::new(Reader::default()), show, look: None, read: false, cooling }
    }

    pub fn with_rom(mut self, rom: &[u8]) -> Self {
        self.look = lettering::read(rom);
        self.read = types(rom).is_some();
        self
    }
}

impl Game for Pages {
    type Ask = Show;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.4, 6.75], look: &[LOOK] };
    const FIRST: &'static str = "weapons";

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            // The waiting message appears even when this copy has no stage readings.
            "range-note" => Now::Unknown,
            _ if !self.read => Now::Absent,
            "finds" => Now::Chosen(if self.show { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.cooling = cooling_chosen(kept);
        self.watched.after_frame(c);
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("weapons", "Weapons")]
    }

    fn wanted(&self) -> Option<Wanted> {
        None
    }

    fn page<'a>(&'a self, _id: &str, _room: Room<'a>, p: &mut P<'a>) {
        let Some(game) = self.watched.seen().and_then(|seen| seen.game.as_ref()) else {
            p.say("div", &["rx-wait"], "Start a stage.");
            return p.say(
                "div",
                &["rx-wait"],
                "In widescreen, enemies beyond the original view are out of range. Move closer or let them come to you.",
            );
        };
        p.el("div", &["rx"], |p| status(p, game, self.show, self.cooling));
    }

    fn ask(&mut self, _ask: Show, kept: &mut Kept) -> Option<&'static str> {
        self.show = !self.show;
        kept.turn("finds", self.show);
        None
    }
}
