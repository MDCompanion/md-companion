// SPDX-License-Identifier: GPL-3.0-only
//! What to hit next and what it pays, read from the game's own counters. Each level opens the gate to the upper room on
//! conditions of its own (the routines the table at $650D6 names, one a level); behind it stand a wall and the volume
//! knob, which leads to the next level. Beside that the targets round the diamond lead to a bonus stage, in the same six
//! steps on every level.

use crate::table::*;
use shared::Bytes;

/// The letters under the two consoles: a bit each while it still stands, and which word they are.
const LETTERS: i32 = 0x844c;
/// Not 0 while the letters are GATE.
const GATE_LETTERS: i32 = 0x844d;
/// The way to the bonus stage: 0, 4, 8 ... $14.
const BONUS: i32 = 0x844a;
/// Frames until a letter gets up again (levels 7 to 9).
const BACK_IN: i32 = 0x8418;
/// Not 0 while the diamond's bricks count for the gate (levels 5, 7 and 9).
const GATE_BRICKS: i32 = 0xb465;
const BRICKS_GONE: i32 = 0xb497;
const BRICKS: i32 = 24;
/// The words across the middle in levels 1 and 6: how far, letters down, cyclops of level 6 gone.
const WORDS: i32 = 0x8448;
const WORD_DOWN: i32 = 0xb464;
const CYCLOPS: i32 = 0xb463;
/// Set once the gate is open, until the next level.
const OPEN: i32 = 0xb491;
/// Level 4: 8 while the middle of the ramp is red. Level 8: which wave. Level 9: the light on the disc.
const RAMP_LIGHT: i32 = 0x8404;
const WAVE: i32 = 0x8446;
const DISC_LIGHT: i32 = 0xb461;
/// Points count this many times and once more.
const TIMES: i32 = 0x843a;
/// 4 times the number of extra balls earned by points, and what each takes (packed decimal, $6853C).
const NEXT_BALL: i32 = 0x8436;
const BALLS_AT: i32 = 0x6853c;
/// What the volume knob pays on each level (packed decimal, $66ABC).
const KNOB_PAYS: i32 = 0x66abc;

const BEETHOVENS: [i32; 5] = [0x0e, 0x0f, 0x10, 0x11, 0x15];
const HEADS: i32 = 0x4b;
const STILL_HEADS: i32 = 0xab;
const BRAINS: i32 = 0x5a;
const SPEAKERS: [i32; 2] = [0xa2, 0xa3];
const TWISTERS: i32 = 0x7c;
const SKELETONS: [i32; 3] = [0x79, 0x7a, 0x7b];
/// The two wheels across the middle, their turns on level 7 (the high byte is set once those are enough, $653F2), and
/// how many.
const WHEELS: i32 = 0x3c;
const TURNS: i32 = 0x8410;
const ALL_TURNS: i32 = 60;
const CLOWN: [i32; 12] = [0x90, 0x91, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0x9b];
const WORD: [i32; 6] = [0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9];
const DISC: i32 = 0xac;
const RAMP: i32 = 0xaf;
const SIGNS: [i32; 4] = [0x51, 0x52, 0x53, 0x54];
const CRAIGS: [i32; 4] = [0x8c, 0x8d, 0x8e, 0x8f];
const WALL: [i32; 2] = [0x4e, 0x33];
const HOLE: i32 = 0x47;
const LETTER_PAYS: i32 = 1000;
const BRICK_PAYS: i32 = 2000;
/// Where the letters stand, highest bit first.
const LETTER_X: [i32; 8] = [0x38, 0x44, 0x50, 0x5c, 0xe8, 0xf4, 0x100, 0x10c];
const LETTER_Y: i32 = 0x1f8;
const DIAMOND: Spot = Spot { x: 160, y: 562 };
const KNOB: [Spot; 2] = [Spot { x: 126, y: 117 }, Spot { x: 194, y: 117 }];

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Goal {
    pub name: String,
    /// What is still to do, in a word or two; "" when there is nothing to count.
    pub left: String,
    pub done: bool,
    /// One line on how, only where the name does not say it.
    pub how: Option<String>,
    /// For each of them and for all of it, before the multiplier.
    pub each: Option<i32>,
    pub pays: Option<i32>,
    pub spots: Vec<Spot>,
}
say::fields!(Goal { name, left, done, how, each, pays, spots });

#[derive(Clone, Debug, PartialEq)]
pub struct Mission {
    pub level: i32,
    /// "shut", "open" or "none".
    pub gate: &'static str,
    /// To go on: what opens the gate, or what is behind it.
    pub goals: Vec<Goal>,
    pub bonus: Option<Goal>,
    /// The four 2X signs, while they are up.
    pub signs: Option<Goal>,
    pub times: i32,
    pub extra_ball_at: Option<i32>,
}
say::fields!(Mission { level, gate, goals, bonus, signs, times, extra_ball_at });

fn decimal(packed: u32) -> i32 {
    (0..8).rev().fold(0, |n, i| n * 10 + (packed >> (i * 4) & 15) as i32)
}

/// So many of a number.
fn some(name: &str, gone: i32, of: i32, spots: Vec<Spot>) -> Goal {
    let done = gone >= of;
    Goal {
        name: name.into(),
        left: if done { String::new() } else { format!("{} of {of} left", of - gone) },
        done,
        spots: if done { Vec::new() } else { spots },
        ..Goal::default()
    }
}

impl Goal {
    fn how(mut self, words: impl Into<String>) -> Goal {
        self.how = (!self.done).then(|| words.into());
        self
    }
    fn each(mut self, worth: i32) -> Goal {
        self.each = Some(worth);
        self
    }
    fn pays(mut self, pays: i32) -> Goal {
        self.pays = Some(pays);
        self
    }
}

struct Now<'a> {
    ram: &'a [u8],
    rom: &'a [u8],
    all: Vec<Thing>,
    level: i32,
}

impl Now<'_> {
    fn at(&self, kinds: &[i32]) -> Vec<Spot> {
        self.all.iter().filter(|t| kinds.contains(&t.kind)).map(|t| Spot { x: t.x, y: t.y }).collect()
    }
    fn alive(&self, kinds: &[i32]) -> i32 {
        kinds.iter().map(|&k| self.ram.u8(ALIVE + k)).sum()
    }
    fn hits(&self, kind: i32) -> i32 {
        self.ram.u8(HITS + kind)
    }
    /// What a hit on such a thing pays: the cartridge's own list, in hundreds.
    fn worth(&self, kind: i32) -> i32 {
        decimal(self.rom.u16(kind_record(self.rom, kind) + 6) as u32) * 100
    }
    fn step(&self) -> i32 {
        self.ram.u16(BONUS)
    }
    fn standing(&self) -> i32 {
        self.ram.u8(LETTERS)
    }
    fn letter_spots(&self) -> Vec<Spot> {
        if self.step() == 0 {
            return Vec::new();
        }
        let up = LETTER_X.iter().enumerate().filter(|(i, _)| self.standing() & (0x80 >> i) != 0);
        up.map(|(_, &x)| Spot { x, y: LETTER_Y }).collect()
    }

    fn gate_goals(&self) -> Vec<Goal> {
        let (ram, level, step, standing) = (self.ram, self.level, self.step(), self.standing());
        let mut goals = Vec::new();
        let bricks = ram.u8(GATE_BRICKS) != 0;
        let gate_letters = ram.u8(GATE_LETTERS) != 0;
        // A letter's place is known once the ball has first fallen past the consoles: only then they come up.
        let letters_done = !gate_letters || bricks;
        let seconds = (ram.u16(BACK_IN) + 59) / 60;
        let down = step != 0 && standing != 0xff;
        let letters = || {
            let gone = if letters_done { 8 } else { 8 - if step == 0 { 8 } else { standing.count_ones() as i32 } };
            let goal = some("GATE letters", gone, 8, self.letter_spots()).each(LETTER_PAYS);
            let again = |when: &str| if down { format!("One gets up again in {seconds} s.") } else { when.into() };
            match level {
                1 => goal.how("One hit drops all four on its side."),
                2 => goal.how("A hit drops its twin on the other side too."),
                6 | 7 => goal.how(again("One gets up again every 15 s.")),
                8 if down => goal.how(format!("They all get up again in {seconds} s.")),
                8 => goal.how("All down within 20 s of the last hit."),
                _ if step == 0 => goal.how("They rise as the ball falls past them."),
                _ => goal,
            }
        };
        let diamond = || {
            let gone = if !gate_letters { BRICKS } else if bricks { ram.u8(BRICKS_GONE) } else { 0 };
            let spots = if bricks { vec![DIAMOND] } else { Vec::new() };
            some("Diamond bricks", gone, BRICKS, spots).each(BRICK_PAYS).pays(250_000)
        };
        if level != 0 {
            goals.push(letters());
        }
        if level == 4 || level == 6 || level == 8 {
            goals.push(diamond());
        }

        let words = ram.u16(WORDS);
        // Six or twelve letters across the middle: `up` is where their turn comes, two steps on it is over.
        let word = |name: &str, up: i32, of: i32| {
            let turn = words == up + 4;
            let gone = if words >= up + 8 { of } else if turn { ram.u8(WORD_DOWN).min(of) } else { 0 };
            let mut goal = some(name, gone, of, if turn { self.at(&WORD) } else { Vec::new() }).each(self.worth(WORD[0]));
            if words == up {
                goal = goal.how("They rise when the ball is up there.");
            }
            goal
        };
        let beethovens = self.alive(&BEETHOVENS);
        let beethoven = |done: bool| Goal {
            name: "Beethovens".into(),
            left: if done { String::new() } else { format!("{beethovens} left") },
            done,
            each: Some(self.worth(BEETHOVENS[4])),
            spots: self.at(&BEETHOVENS),
            ..Goal::default()
        };
        match level {
            0 => {
                let heads = self.hits(STILL_HEADS).min(3);
                goals.push(some("Dread heads", heads, 3, self.at(&[STILL_HEADS])).each(self.worth(STILL_HEADS)));
                goals.push(word("HEAD letters", 4, 6));
                goals.push(word("BANGER letters", 12, 6));
            }
            1 => {
                let mut goal = beethoven(beethovens == 0);
                if goal.done && !goals[0].done {
                    goal.how = Some("More come until the letters are down.".into());
                }
                goals.push(goal);
            }
            2 => {
                let heads = self.hits(HEADS);
                goals.push(some("Dread heads", heads.min(6), 6, self.at(&[HEADS])).each(self.worth(HEADS)));
                let disc = heads >= 0x10;
                let gone = if disc { 18 } else { self.hits(BRAINS).min(18) };
                let mut brains = some("Cyclops brains", gone, 18, self.at(&[BRAINS])).each(self.worth(BRAINS));
                // The disc waits until no more than two are left standing ($651BC).
                let over = self.alive(&[BRAINS]) - 2;
                if brains.done && !disc && over > 0 {
                    (brains.done, brains.left, brains.spots) = (false, format!("{over} left"), self.at(&[BRAINS]));
                }
                goals.push(brains);
                let lights = if self.alive(&[0x9e]) != 0 {
                    0
                } else if self.alive(&[0x9d]) != 0 {
                    1
                } else if self.alive(&[0x9f]) != 0 {
                    2
                } else {
                    0
                };
                let lit = if disc { lights } else { 0 };
                let spots = self.at(&[0x9d, 0x9e, 0x9f]);
                goals.push(some("Lights on the CD", lit, 3, spots).how("Blue, then red, then green."));
            }
            3 => {
                let ramp = self.alive(&[RAMP]) != 0;
                let red = if ram.u16(RAMP_LIGHT) == 8 { "now!" } else { "wait for red" };
                goals.push(Goal {
                    name: "Jump the ramp".into(),
                    left: if ramp { red.into() } else { String::new() },
                    done: !ramp,
                    how: ramp.then(|| "Shoot it hard while its middle is red.".into()),
                    spots: self.at(&[RAMP]),
                    ..Goal::default()
                });
                let clown = ramp || self.alive(&CLOWN) != 0;
                goals.push(Goal {
                    name: "The clown".into(),
                    left: if clown { "1 left".into() } else { String::new() },
                    done: !clown,
                    how: (!ramp && clown).then(|| "Jump the ramp again and land on him while he is up.".into()),
                    spots: self.at(&CLOWN).into_iter().filter(|s| s.x < 320).collect(),
                    ..Goal::default()
                });
            }
            4 => {
                let speakers = self.hits(0xa3).min(6);
                let gone = self.hits(TWISTERS);
                goals.push(some("Speakers", speakers, 6, self.at(&SPEAKERS)).each(self.worth(SPEAKERS[1])));
                let twisters = (if gone > 6 { gone - 1 } else { gone }).min(12);
                goals.push(some("Twisters", twisters, 12, self.at(&[TWISTERS])).each(self.worth(TWISTERS)));
            }
            5 => {
                goals.push(word("MOLTEN targets", 0, 12));
                let gone = if words > 8 { 6 } else if words == 8 { ram.u8(CYCLOPS).min(6) } else { 0 };
                let spots = if words == 8 { self.at(&[BRAINS]) } else { Vec::new() };
                goals.push(some("Cyclops brains", gone, 6, spots).each(self.worth(BRAINS)));
                goals.push(word("BRUTAL targets", 12, 12));
                let gone = if words > 0x14 { 6 } else if words == 0x14 { self.hits(TWISTERS).min(6) } else { 0 };
                goals.push(some("Twisters", gone, 6, self.at(&[TWISTERS])).each(self.worth(TWISTERS)));
                goals.push(word("BRAINS targets", 0x18, 12));
            }
            6 => {
                let turns = ram.u16(TURNS).min(ALL_TURNS);
                let goal = some("Turns of the wheels", turns, ALL_TURNS, self.at(&[WHEELS]));
                goals.push(goal.how("Roll the ball over the two wheels.").each(self.worth(WHEELS)));
            }
            7 => {
                let wave = ram.u16(WAVE);
                goals.push(beethoven(beethovens == 0 && wave >= 4));
                let brains = self.alive(&[BRAINS]);
                goals.push(Goal {
                    name: "Cyclops brains".into(),
                    left: if brains > 1 {
                        format!("{} left", brains - 1)
                    } else if wave < 4 {
                        "come next".into()
                    } else {
                        String::new()
                    },
                    done: wave >= 4 && brains <= 1,
                    each: Some(self.worth(BRAINS)),
                    spots: if brains > 1 { self.at(&[BRAINS]) } else { Vec::new() },
                    ..Goal::default()
                });
            }
            8 => {
                let gone = self.hits(0x7b);
                let clown = self.hits(0x90);
                let light = if self.alive(&[DISC]) == 0 {
                    3
                } else {
                    match ram.u8(DISC_LIGHT) {
                        0x42 => 0,
                        0x52 => 1,
                        _ => 2,
                    }
                };
                let spots = if gone >= 5 { Vec::new() } else { self.at(&SKELETONS) };
                let scoring = "Skeleton base points · Hits 1 and 2 pay 4,500 each. Hit 3 pays 25,000 instead.";
                goals.push(some("Skeletons", if gone >= 5 { 4 } else { gone }, 4, spots).how(scoring));
                let disc = some("Light on the disc", if gone >= 5 { light } else { 0 }, 3, self.at(&[DISC]));
                goals.push(disc.how("Three hits, two seconds or more apart."));
                let here = gone >= 5 && light == 3 && clown == 0;
                goals.push(Goal {
                    name: "The clown".into(),
                    left: if clown != 0 { String::new() } else { "1 left".into() },
                    done: clown > 0,
                    spots: if here { self.at(&CLOWN) } else { Vec::new() },
                    ..Goal::default()
                });
                let last = if clown < 2 { 0 } else { ((gone - 5).max(0) + self.hits(TWISTERS)).min(2) };
                let spots = if clown < 2 {
                    Vec::new()
                } else {
                    self.at(&[SKELETONS[0], SKELETONS[1], SKELETONS[2], TWISTERS])
                };
                goals.push(some("Last two skeletons", last, 2, spots).how(format!("A twister counts too. {scoring}")));
            }
            _ => {}
        }
        // On most levels the gate also waits for the ball to fall to the consoles once more.
        if goals.iter().all(|g| g.done) {
            goals.push(Goal {
                name: "The gate opens".into(),
                how: Some("Let the ball fall to the consoles once.".into()),
                ..Goal::default()
            });
        }
        goals
    }

    fn knob_goals(&self) -> Vec<Goal> {
        let (ram, level) = (self.ram, self.level);
        let wall = self.all.iter().find(|t| t.kind == 0x33);
        let whole = self.alive(&WALL) != 0;
        // Two hits more on each level, then three that crack it ($5E882).
        let hits = wall.map_or(level * 2 + 3, |w| level * 2 - ram.u16(w.at + 0x3a) + 3 - ram.u16(w.at + 0x3e));
        let mut goals = vec![
            Goal {
                name: "Wall under the knob".into(),
                left: match hits {
                    _ if !whole => String::new(),
                    ..=0 => "breaking".into(),
                    1 => "1 hit".into(),
                    n => format!("{n} hits"),
                },
                done: !whole,
                each: Some(self.worth(WALL[0])),
                pays: Some(250_000),
                spots: self.at(&WALL),
                ..Goal::default()
            },
            Goal {
                name: "The volume knob".into(),
                left: "next level".into(),
                how: Some("Hit its left or right side, hard.".into()),
                pays: Some(decimal(self.rom.u32(KNOB_PAYS + level * 4))),
                spots: if whole { Vec::new() } else { KNOB.to_vec() },
                ..Goal::default()
            },
        ];
        // Level 5 sends four of the goalkeepers at once; all of them are worth a ball ($5EEAE).
        let craigs = [0x84f8, 0x84fc, 0x8500, 0x8504].iter().any(|&at| ram.u32(at) != 0);
        if level == 4 && craigs {
            let gone = (self.hits(0x8c) + self.hits(0x8f)).min(4);
            goals.push(some("Craigs: extra ball", gone, 4, self.at(&CRAIGS)));
        }
        goals
    }

    fn bonus_goal(&self) -> Option<Goal> {
        if self.ram.u8(GATE_LETTERS) != 0 {
            return None;
        }
        let letters = |name: &str, pays| {
            let gone = 8 - self.standing().count_ones() as i32;
            some(name, gone, 8, self.letter_spots()).each(LETTER_PAYS).pays(pays)
        };
        let bricks = |name: &str, each, pays| {
            some(name, self.ram.u8(BRICKS_GONE), BRICKS, vec![DIAMOND]).each(each).pays(pays)
        };
        Some(match self.step() {
            0 => Goal {
                name: "ROCK ROLL letters".into(),
                left: "8 of 8 left".into(),
                how: Some("They rise as the ball falls past them.".into()),
                each: Some(LETTER_PAYS),
                pays: Some(75_000),
                ..Goal::default()
            },
            4 => letters("ROCK ROLL letters", 75_000),
            8 => bricks("Diamond bricks", BRICK_PAYS, 150_000),
            0xc => bricks("Bricks, second layer", 3000, 75_000),
            0x10 => letters("JUMP RAMP letters", 100_000),
            0x14 => Goal {
                name: "Shoot up the ramp".into(),
                left: "bonus stage".into(),
                how: Some("It is in the diamond.".into()),
                pays: Some(150_000),
                spots: self.at(&[HOLE]),
                ..Goal::default()
            },
            _ => return None,
        })
    }
}

/// None while no ball is in play.
pub fn mission(ram: &[u8], rom: &[u8]) -> Option<Mission> {
    let level = ram.u16(LEVEL);
    let ball = ball(ram)?;
    if level > 9 || ram.u8(AWAY) != 0 || lost(ball) {
        return None;
    }
    let now = Now { ram, rom, all: things(ram), level };
    let signs = now.at(&SIGNS);
    let open = ram.u8(OPEN) != 0;
    let times = ram.u16(TIMES) + 1;
    let won = ram.u16(NEXT_BALL);
    Some(Mission {
        level: level + 1,
        gate: if level == 9 { "none" } else if open { "open" } else { "shut" },
        goals: if level == 9 || open { now.knob_goals() } else { now.gate_goals() },
        bonus: now.bonus_goal(),
        signs: (!signs.is_empty()).then(|| Goal {
            name: format!("{}X signs", times + 1),
            left: format!("{} of 4 left", signs.len()),
            how: Some(format!("All four: every point counts {} times.", times + 1)),
            spots: signs,
            ..Goal::default()
        }),
        times,
        extra_ball_at: (won <= 0x14).then(|| decimal(rom.u32(BALLS_AT + won))),
    })
}
