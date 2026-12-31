// SPDX-License-Identifier: GPL-3.0-only
//! The case played with a finger. A tap brings the game's own pointer to the place, a second tap there acts, a long press
//! looks. The game reads Sega's mouse on the second port, beside the pad on the first: that mouse is what moves here, and
//! its left and right buttons are the pad's C and B. The game's memory is only read.
//!
//! Between two frames the program waits for the next one in a routine that reads mouse and pad as soon as it begins, and
//! returns to the loop that called it. So the return address on the stack tells which loop gets what is pressed now.
//! Anything else than the four loops of `Waits` gets nothing.

use mdengine::iochip::Mouse;
use shared::touch::{Change, Hand, Hands, Moment, Touch};
use shared::Bytes;
use widescreen::Spot;

pub static HANDS: Hands = Hands {
    label: "Tap to point and act",
    hint: "Tap to point, tap the same spot again to act, hold to look. Works from the next start of the game: save there, then Reset game.",
    controls: "After you turn on Tap to point and act, save in the game and choose Reset game: the game looks for its mouse only when it starts. Tap the game picture and the pointer goes there. Tap the same spot again to take, use, talk or leave. Hold a finger still to look, or on the station map to see how long the trip takes. Drag to move the pointer or what it holds; lifting the finger does nothing. Tap your picture in the corner twice to open the inventory, and outside its frame twice to close it. A tap closes a text or a close-up. Tap an answer to mark it, and again to give it. Saving, loading, the clock's buttons, the title screen and the arcade fights need the game's buttons. Any button ends what a finger began.",
    on_with_touch: false,
    changes: &[],
    open: |_| Some(Box::new(Pointing::default())),
};

const NO_MOUSE: &str = "Touch works from the next start of the game: save in the game, then choose Reset game.";
const BY_PAD: &str = "Use the game's buttons to save, load or change the clock.";

const UP: u32 = 1;
const DOWN: u32 = 2;
/// The mouse's buttons.
const ACT: u32 = 1;
const LOOK: u32 = 2;

/// Work RAM. Not 0 once the game found a mouse, which it looks for as it starts.
const MOUSE_FOUND: i32 = 0xc5e8;
/// The last packet: whether it came whole, the buttons held, the movement right and down.
const PACKET_CAME: i32 = 0xc5ec;
const PACKET_BUTTONS: i32 = 0xc5ee;
const PACKET_MOVED: [i32; 2] = [0xc5f2, 0xc5f4];
const THING_HELD: i32 = 0xeca8;
const CASE: i32 = 0xedae;
const SCROLLED: i32 = 0xec00;
/// The top bit: it holds a thing. Any other: the game shows a shape of its own choice and nothing lies under it.
const POINTER: i32 = 0xf1fa;
/// Not 0 while the pointer cannot be moved.
const LOCKED: i32 = 0xf1fc;
const POINTER_AT: [i32; 2] = [0xf1fe, 0xf200];
/// What lies under the pointer: its kind, then where its description is.
const UNDER: i32 = 0xf206;
/// The pointer's sprite; negative while there is none, and then the room's loop takes no button.
const POINTER_SPRITE: i32 = 0xf20c;
const ROOM: i32 = 0xf21a;
/// The handler of the picture's interrupt: the case has one, the arcade fights another.
const HANDLER: i32 = 0xfd08;
const CASE_HANDLER: u32 = 0xff06f2;

/// Where the wait for the next frame returns to, in the routine for one frame.
const IN_FRAME: u32 = 0xff1d42;
/// That routine keeps twelve registers between this address and its own return address.
const TO_CALLER: i32 = 4 + 12 * 4;

/// The start of the disc's first program, at $FF0004. It stands there before the game looks for a mouse.
const FIRST_PROGRAM: [u8; 8] = [0x4e, 0xb8, 0x03, 0x64, 0x60, 0x00, 0x05, 0x7a];

/// Pixels from the first tap within which a second one is on the same spot: two taps of one finger differ by a few.
const SAME_SPOT: i32 = 8;
/// The pointer's limits, across and down.
const LIMITS: [(i32, i32); 2] = [(8, 312), (8, 216)];
/// A line of an answer, in pixels.
const LINE: i32 = 9;
/// The inventory's buttons Load, Save, an hour more and a minute more: left, right. All are from 181 to 194 down.
const PAD_ONLY: [(i32, i32); 4] = [(87, 130), (135, 178), (227, 241), (246, 260)];

/// Frames that a touch waits for the game to be at one of its loops.
const TOUCH_WAITS: u32 = 4;
/// Frames for the pointer to arrive, or for the mark to reach an answer.
const PATIENCE: u32 = 40;

/// The loop that gets the next buttons.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Waits {
    Room,
    Inventory,
    /// Answers to choose from, marked with Up and Down.
    Answers,
    /// A text box, or a thing seen close. A button closes it and does nothing else.
    Text,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Scene {
    waits: Waits,
    room: [u32; 2],
    pointer: i32,
    held: i32,
    scrolled: i32,
}

enum Seen {
    /// The game is not done with its frame, so it is not known what comes.
    Busy,
    Elsewhere,
    At(Scene),
}

fn address(ram: &[u8], at: i32) -> u32 {
    ram.u32(at) & 0xff_ffff
}

fn stack(now: &Moment) -> i32 {
    (now.cpu.r[15] & 0xffff) as i32
}

fn seen(now: &Moment) -> Seen {
    let ram = now.m.ram;
    if address(ram, HANDLER) != CASE_HANDLER {
        return Seen::Elsewhere;
    }
    if address(ram, stack(now)) != IN_FRAME {
        return Seen::Busy;
    }
    let free = ram.u16(LOCKED) == 0;
    let pointer = ram.u16(POINTER);
    let room = [ram.u32(ROOM), ram.u32(ROOM + 4)];
    let in_case = ram.u16(CASE) == 0xaaaa && room[0] != u32::from_be_bytes(*b"STAR");
    let waits = match address(ram, stack(now) + TO_CALLER) {
        0xff7db4 if in_case && free && pointer & 0x7fff == 0 && ram.s16(POINTER_SPRITE) >= 0 => Waits::Room,
        0xff607a if free => Waits::Inventory,
        0xff6f44 => Waits::Answers,
        0xff6d10 | 0xff5d04 => Waits::Text,
        _ => return Seen::Elsewhere,
    };
    Seen::At(Scene { waits, room, pointer, held: ram.s16(THING_HELD), scrolled: ram.s16(SCROLLED) })
}

fn pointer(ram: &[u8]) -> [i32; 2] {
    POINTER_AT.map(|at| ram.s16(at))
}

/// The last packet came whole and told nothing. The game moves the pointer before it reads the next packet, so every
/// movement is done, and what `UNDER` says is of the pointer's place now.
fn quiet(ram: &[u8]) -> bool {
    ram.u16(PACKET_CAME) != 0 && ram.u16(PACKET_BUTTONS) & 3 == 0 && PACKET_MOVED.iter().all(|&at| ram.s16(at) == 0)
}

/// The answers, from the registers that the loop keeps.
struct Answers {
    marked: i32,
    count: i32,
    /// The top of the box, and the foot of the marked answer, where the game puts the pointer. An answer begins at the
    /// foot of the one before it.
    top: i32,
    foot: i32,
}

fn answers(now: &Moment) -> Answers {
    let ram = now.m.ram;
    // The low word of D0 to D7.
    let data = |n: i32| ram.s16(stack(now) + 4 + n * 4 + 2);
    Answers { marked: data(2), count: data(5), top: data(3), foot: ram.s16(POINTER_AT[1]) }
}

fn under(now: &Moment, scene: Scene) -> (i32, u32) {
    match scene.waits {
        Waits::Answers => (answers(now).marked, 0),
        _ => (now.m.ram.u16(UNDER), now.m.ram.u32(UNDER + 2)),
    }
}

#[derive(Clone, Copy)]
enum Asked {
    Tap(Spot),
    Rest(Spot),
    Drag(Spot),
}

#[derive(Clone, Copy)]
enum Then {
    /// A second tap may act.
    Aim,
    Look,
    Stay,
}

#[derive(Clone, Copy)]
enum Work {
    Point(Then),
    /// Marks the answer at the place. `down`: went down already, so it never goes up again. `pressed`: in the last frame.
    Mark { down: bool, pressed: bool },
}

struct Job {
    scene: Scene,
    spot: Spot,
    work: Work,
    left: u32,
}

/// The first tap is done: the pointer is `at` its place, or an answer is marked.
#[derive(Clone, Copy)]
struct Aim {
    scene: Scene,
    spot: Spot,
    at: [i32; 2],
    under: (i32, u32),
}

#[derive(Default)]
struct Pointing {
    /// The last touch, and the frames it may still wait.
    asked: Option<(Asked, u32)>,
    job: Option<Job>,
    aim: Option<Aim>,
    /// What the mouse tells in this frame alone: movement right and down, buttons.
    tells: ([i32; 2], u32),
    said: Option<&'static str>,
}

impl Pointing {
    /// A touch at a moment when the game waits. A button goes out here at once or not at all.
    fn begin(&mut self, now: &Moment, scene: Scene, asked: Asked) {
        let ram = now.m.ram;
        self.job = None;
        let aim = self.aim.take();
        if ram.u16(MOUSE_FOUND) == 0 {
            if !matches!(asked, Asked::Drag(_)) {
                self.said = Some(NO_MOUSE);
            }
            return;
        }
        let (spot, work) = match (asked, scene.waits) {
            (Asked::Tap(_), Waits::Text) => {
                if quiet(ram) {
                    self.tells.1 = LOOK;
                }
                return;
            }
            (Asked::Tap(spot), waits) => {
                let again = |aim: &Aim| {
                    let same = (spot.x - aim.spot.x).abs().max((spot.y - aim.spot.y).abs()) <= SAME_SPOT;
                    same && aim.at == pointer(ram) && aim.under == under(now, scene) && quiet(ram)
                };
                if let Some(aim) = aim.filter(again) {
                    let [x, y] = aim.at;
                    let on_button = (181..195).contains(&y) && PAD_ONLY.iter().any(|&(left, right)| (left..=right).contains(&x));
                    if waits == Waits::Inventory && on_button {
                        self.said = Some(BY_PAD);
                    } else {
                        self.tells.1 = ACT;
                    }
                    return;
                }
                match waits {
                    Waits::Answers if spot.y < answers(now).top => return,
                    Waits::Answers => (spot, Work::Mark { down: false, pressed: false }),
                    _ => (spot, Work::Point(Then::Aim)),
                }
            }
            (_, Waits::Text | Waits::Answers) => return,
            (Asked::Rest(spot), _) => (spot, Work::Point(Then::Look)),
            (Asked::Drag(spot), _) => (spot, Work::Point(Then::Stay)),
        };
        self.job = Some(Job { scene, spot, work, left: PATIENCE });
    }

    /// One frame of what is under way. Returns the pad's buttons.
    fn work(&mut self, now: &Moment) -> u32 {
        let ram = now.m.ram;
        let Some(mut job) = self.job.take() else { return 0 };
        if !quiet(ram) {
            self.job = Some(job);
            return 0;
        }
        let (scene, spot, at) = (job.scene, job.spot, pointer(ram));
        let aim = Aim { scene, spot, at, under: under(now, scene) };
        match job.work {
            Work::Point(then) => {
                let to = [spot.x.clamp(LIMITS[0].0, LIMITS[0].1), spot.y.clamp(LIMITS[1].0, LIMITS[1].1)];
                if at != to {
                    self.tells.0 = [to[0] - at[0], to[1] - at[1]];
                    self.job = Some(job);
                    return 0;
                }
                match then {
                    Then::Aim => self.aim = Some(aim),
                    Then::Look => self.tells.1 = LOOK,
                    Then::Stay => {}
                }
                0
            }
            Work::Mark { down, pressed } => {
                let a = answers(now);
                let press = if pressed {
                    0
                } else if spot.y > a.foot && a.marked + 1 < a.count {
                    DOWN
                } else if spot.y <= a.foot - LINE && a.marked > 0 && !down {
                    UP
                } else {
                    self.aim = Some(aim);
                    return 0;
                };
                job.work = Work::Mark { down: down || press == DOWN, pressed: press != 0 };
                self.job = Some(job);
                press
            }
        }
    }
}

impl Hand for Pointing {
    fn touch(&mut self, now: &Moment, touch: Touch) -> bool {
        let on_picture = |spot: Spot| (0..320).contains(&spot.x) && (0..224).contains(&spot.y);
        let asked = match touch {
            Touch::Tap(spot) if on_picture(spot) => Asked::Tap(spot),
            Touch::Rests(spot) if on_picture(spot) => Asked::Rest(spot),
            Touch::Drags { now: spot, .. } => Asked::Drag(spot),
            // Lifted, lost, or a second finger came: these are not told apart, and none of them may do anything.
            Touch::Gone => {
                self.cancel();
                return true;
            }
            _ => return false,
        };
        if matches!(seen(now), Seen::Elsewhere) {
            return false;
        }
        self.asked = Some((asked, TOUCH_WAITS));
        true
    }

    fn frame(&mut self, now: &Moment, held: u32, _changes: &mut Vec<Change>) -> u32 {
        self.tells = Default::default();
        if held != 0 {
            self.cancel();
            return 0;
        }
        let late = |left: &mut u32| {
            let late = *left == 0;
            *left = left.saturating_sub(1);
            late
        };
        self.asked.take_if(|(_, left)| late(left));
        self.job.take_if(|job| late(&mut job.left));
        let scene = match seen(now) {
            Seen::Busy => return 0,
            Seen::Elsewhere => {
                self.cancel();
                return 0;
            }
            Seen::At(scene) => scene,
        };
        self.aim.take_if(|aim| aim.scene != scene);
        self.job.take_if(|job| job.scene != scene);
        if let Some((asked, _)) = self.asked.take() {
            self.begin(now, scene, asked);
        }
        self.work(now)
    }

    /// Plugged in from the disc's first program on, not while the console's own screens read both ports.
    fn mouse(&self, now: &Moment) -> Option<Mouse> {
        let there = now.m.ram.get(4..12).is_some_and(|start| *start == FIRST_PROGRAM);
        there.then(|| Mouse::new(self.tells.0, self.tells.1))
    }

    fn cancel(&mut self) {
        (self.asked, self.job, self.aim) = (None, None, None);
        self.tells = Default::default();
    }

    fn paused(&mut self) {
        self.cancel();
    }

    fn said(&mut self) -> Option<String> {
        self.said.take().map(String::from)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdengine::m68k::M68k;
    use mdengine::vdp::Vdp;
    use widescreen::Machine;

    const STACK: i32 = 0xfcc4;
    const LOOP_ROOM: u32 = 0xff7db4;
    const LOOP_INVENTORY: u32 = 0xff607a;
    const LOOP_ANSWERS: u32 = 0xff6f44;
    const LOOP_TEXT: u32 = 0xff6d10;

    /// Made-up memory that does with the mouse and the pad what the program does in one frame.
    struct Made {
        cpu: M68k,
        vdp: Vdp,
        ram: Vec<u8>,
        hand: Pointing,
        /// Every button of the mouse newly pressed, and where the pointer was.
        clicks: Vec<(u32, [i32; 2])>,
        /// The feet of the answers.
        feet: Vec<i32>,
    }

    fn at(x: i32, y: i32) -> Spot {
        Spot { x, y, display: false }
    }

    impl Made {
        fn new(caller: u32) -> Made {
            let mut cpu = M68k::new();
            cpu.r[15] = 0xffff_0000 | STACK as u32;
            let mut m = Made { cpu, vdp: Vdp::new(false), ram: vec![0; 0x10000], hand: Pointing::default(), clicks: vec![], feet: vec![] };
            m.ram[4..12].copy_from_slice(&FIRST_PROGRAM);
            m.ram[ROOM as usize..][..8].copy_from_slice(b"BBEDROOM");
            m.long(HANDLER, 0xffff_06f2);
            m.long(STACK, IN_FRAME);
            m.long(STACK + TO_CALLER, caller);
            for (at, word) in [(CASE, 0xaaaa), (MOUSE_FOUND, 0xff00), (PACKET_CAME, 0xff00), (POINTER_AT[0], 160), (POINTER_AT[1], 112)] {
                m.word(at, word);
            }
            m
        }

        fn word(&mut self, at: i32, value: i32) {
            self.ram[at as usize..][..2].copy_from_slice(&(value as u16).to_be_bytes());
        }

        fn long(&mut self, at: i32, value: u32) {
            self.ram[at as usize..][..4].copy_from_slice(&value.to_be_bytes());
        }

        /// Answers whose last lines end at `feet`, the first one marked.
        fn answers(feet: &[i32]) -> Made {
            let mut m = Made::new(LOOP_ANSWERS);
            m.feet = feet.to_vec();
            m.word(LOCKED, 0xff00);
            m.word(STACK + 4 + 3 * 4 + 2, 80);
            m.word(STACK + 4 + 5 * 4 + 2, feet.len() as i32);
            m.word(POINTER_AT[1], feet[0]);
            m
        }

        fn marked(&self) -> i32 {
            self.ram.s16(STACK + 4 + 2 * 4 + 2)
        }

        fn touch(&mut self, touch: Touch) -> bool {
            let m = Machine { rom: &[], ram: &self.ram, vdp: &self.vdp };
            self.hand.touch(&Moment { cpu: &self.cpu, m }, touch)
        }

        fn frame(&mut self, held: u32) -> u32 {
            let m = Machine { rom: &[], ram: &self.ram, vdp: &self.vdp };
            let mut changes = Vec::new();
            let pad = self.hand.frame(&Moment { cpu: &self.cpu, m }, held, &mut changes);
            assert!(changes.is_empty(), "it only reads");
            if self.ram.u32(STACK) != IN_FRAME {
                assert_eq!((pad, self.hand.tells), (0, ([0, 0], 0)), "nothing goes to a game that does not wait");
                return pad;
            }
            let (moved, buttons) = self.hand.tells;
            assert!(moved == [0, 0] || buttons == 0, "never a move and a button together");
            if buttons & !(self.ram.u16(PACKET_BUTTONS) as u32) != 0 {
                self.clicks.push((buttons, pointer(&self.ram)));
            }
            self.word(PACKET_BUTTONS, buttons as i32);
            for n in 0..2 {
                let by = moved[n].clamp(-255, 255);
                self.word(PACKET_MOVED[n], by);
                if by != 0 {
                    let to = (pointer(&self.ram)[n] + by).clamp(LIMITS[n].0, LIMITS[n].1);
                    self.word(POINTER_AT[n], to);
                }
            }
            if pad != 0 {
                let to = self.marked() + if pad == DOWN { 1 } else { -1 };
                self.word(STACK + 4 + 2 * 4 + 2, to);
                self.word(POINTER_AT[1], self.feet[to as usize]);
            }
            pad
        }

        fn frames(&mut self, count: usize) {
            for _ in 0..count {
                self.frame(0);
            }
        }

        fn tap(&mut self, x: i32, y: i32) {
            self.touch(Touch::Tap(at(x, y)));
            self.frames(12);
        }
    }

    #[test]
    fn the_first_tap_points_and_the_second_there_acts_once() {
        let mut m = Made::new(LOOP_ROOM);
        m.tap(146, 195);
        assert_eq!((pointer(&m.ram), m.clicks.len()), ([146, 195], 0));
        m.frames(300);
        assert!(m.clicks.is_empty(), "time alone does nothing");
        m.tap(150, 189);
        assert_eq!(m.clicks, [(ACT, [146, 195])], "at the pointer, not beside it");
        m.tap(146, 195);
        assert_eq!(m.clicks.len(), 1, "the third is a first one again");
        m.tap(160, 195);
        assert_eq!((pointer(&m.ram), m.clicks.len()), ([160, 195], 1), "elsewhere only points");
    }

    #[test]
    fn from_corner_to_corner_the_pointer_stops_at_the_place() {
        let mut m = Made::new(LOOP_ROOM);
        m.tap(2, 1);
        assert_eq!(pointer(&m.ram), [8, 8]);
        m.tap(319, 223);
        assert_eq!(pointer(&m.ram), [312, 216]);
        assert!(m.clicks.is_empty());
    }

    #[test]
    fn a_long_press_looks_after_the_pointer_arrived_and_never_acts() {
        let mut m = Made::new(LOOP_ROOM);
        assert!(m.touch(Touch::Rests(at(207, 106))), "taken, so that no tap follows");
        m.frames(12);
        assert_eq!(m.clicks, [(LOOK, [207, 106])]);
        m.touch(Touch::Gone);
        m.touch(Touch::Lifted { way: &[at(207, 106)], still: true });
        m.frames(12);
        m.tap(207, 106);
        assert_eq!(m.clicks.len(), 1, "the tap after it is a first one");
    }

    #[test]
    fn a_drag_moves_and_lifting_does_nothing() {
        let mut m = Made::new(LOOP_ROOM);
        m.word(POINTER, 0x8000);
        for x in (100..200).step_by(5) {
            m.touch(Touch::Drags { from: at(100, 100), now: at(x, 100) });
            m.frame(0);
        }
        m.frames(3);
        assert_eq!(pointer(&m.ram), [195, 100]);
        m.touch(Touch::Gone);
        m.touch(Touch::Lifted { way: &[at(100, 100), at(195, 100)], still: false });
        m.frames(12);
        assert!(m.clicks.is_empty());
    }

    /// Everything that ends a touch, after a first tap and in the frame where the second one would act.
    #[test]
    fn whatever_comes_between_the_taps_the_second_one_does_not_act() {
        let between: [(&str, fn(&mut Made)); 10] = [
            ("a button", |m| {
                m.frame(8);
            }),
            ("another room", |m| m.ram[ROOM as usize..][..8].copy_from_slice(b"BELEVATR")),
            ("the inventory", |m| m.long(STACK + TO_CALLER, LOOP_INVENTORY)),
            ("the menu or a pause of the app", |m| m.hand.paused()),
            ("a state, a rewind, a restart or the setting", |m| m.hand.cancel()),
            ("a finger lost, or a second one", |m| {
                m.touch(Touch::Gone);
            }),
            ("the pointer elsewhere", |m| m.word(POINTER_AT[0], 170)),
            ("something else under it", |m| m.word(UNDER, 2)),
            ("a thing in hand", |m| m.word(POINTER, 0x8000)),
            ("a pause of the game and back", |m| {
                m.long(STACK + TO_CALLER, 0xff7d5a);
                m.frame(0);
                m.long(STACK + TO_CALLER, LOOP_ROOM);
            }),
        ];
        for (what, change) in between {
            let mut m = Made::new(LOOP_ROOM);
            m.tap(146, 195);
            change(&mut m);
            m.tap(146, 195);
            assert!(m.clicks.is_empty(), "{what}");

            // The same with the second tap already made.
            let mut m = Made::new(LOOP_ROOM);
            m.tap(146, 195);
            m.touch(Touch::Tap(at(146, 195)));
            change(&mut m);
            m.frames(12);
            assert!(m.clicks.is_empty(), "{what}, after the second tap");
        }
    }

    #[test]
    fn a_look_under_way_ends_with_the_finger_or_a_button() {
        let between: [fn(&mut Made); 3] = [
            |m| {
                m.touch(Touch::Gone);
            },
            |m| {
                m.frame(16);
            },
            |m| m.word(LOCKED, 0xff00),
        ];
        for change in between {
            let mut m = Made::new(LOOP_ROOM);
            m.touch(Touch::Rests(at(20, 20)));
            m.frame(0);
            change(&mut m);
            m.frames(60);
            assert!(m.clicks.is_empty());
        }
    }

    #[test]
    fn an_unknown_state_gets_nothing() {
        let states: [fn(&mut Made); 6] = [
            |m| m.long(HANDLER, 0xff65e4),
            |m| m.long(STACK + TO_CALLER, 0xff6dc0),
            |m| m.word(CASE, 0),
            |m| m.ram[ROOM as usize..][..8].copy_from_slice(b"START.CA"),
            |m| m.word(POINTER_SPRITE, -1),
            |m| m.word(LOCKED, 0xff00),
        ];
        for state in states {
            let mut m = Made::new(LOOP_ROOM);
            state(&mut m);
            assert!(!m.touch(Touch::Tap(at(50, 50))) && !m.touch(Touch::Rests(at(50, 50))));
            m.frames(60);
            assert_eq!((pointer(&m.ram), m.clicks.len()), ([160, 112], 0));
        }
    }

    #[test]
    fn a_tap_waits_a_little_for_a_busy_game_and_is_then_forgotten() {
        for (busy, acts) in [(2, 1), (9, 0)] {
            let mut m = Made::new(LOOP_ROOM);
            m.tap(146, 195);
            m.long(STACK, 0);
            m.touch(Touch::Tap(at(146, 195)));
            m.frames(busy);
            m.long(STACK, IN_FRAME);
            m.frames(12);
            assert_eq!(m.clicks.len(), acts);
        }
    }

    #[test]
    fn the_inventory_leaves_saving_and_the_clock_to_the_pad() {
        for (x, y, clicks) in [(52, 63, 1), (244, 110, 1), (46, 188, 1), (10, 10, 1), (100, 188, 0), (150, 188, 0), (230, 188, 0), (250, 188, 0)] {
            let mut m = Made::new(LOOP_INVENTORY);
            m.word(POINTER, 1);
            m.tap(x, y);
            assert!(m.clicks.is_empty());
            m.tap(x, y);
            assert_eq!((m.clicks.len(), m.hand.said().is_some()), (clicks, clicks == 0), "{x} {y}");
        }
    }

    #[test]
    fn a_tap_marks_an_answer_and_the_second_gives_it() {
        // One line, three lines, one line.
        for (y, marked) in [(85, 0), (93, 1), (105, 1), (118, 1), (125, 2), (200, 2)] {
            for first in 0..3 {
                let mut m = Made::answers(&[92, 119, 128]);
                m.word(STACK + 4 + 2 * 4 + 2, first);
                m.word(POINTER_AT[1], m.feet[first as usize]);
                m.tap(100, y);
                m.frames(12);
                assert_eq!((m.marked(), m.clicks.len()), (marked, 0), "{y} from {first}");
                m.tap(100, y);
                assert_eq!(m.clicks.len(), 1);
                assert_eq!((m.clicks[0].0, m.marked()), (ACT, marked));
            }
        }
        let mut m = Made::answers(&[92, 101]);
        assert!(m.touch(Touch::Rests(at(100, 100))));
        m.tap(100, 40);
        assert_eq!((m.marked(), m.clicks.len()), (0, 0), "neither a long press nor a tap above the box");
    }

    #[test]
    fn a_tap_closes_a_text() {
        let mut m = Made::new(LOOP_TEXT);
        m.word(LOCKED, 0xff00);
        m.tap(100, 100);
        assert_eq!(m.clicks, [(LOOK, [160, 112])]);
    }

    #[test]
    fn without_a_mouse_found_it_says_so_and_does_nothing() {
        let mut m = Made::new(LOOP_ROOM);
        m.word(MOUSE_FOUND, 0);
        m.tap(50, 50);
        assert_eq!(m.hand.said().as_deref(), Some(NO_MOUSE));
        assert_eq!((pointer(&m.ram), m.clicks.len()), ([160, 112], 0));
    }

    #[test]
    fn the_mouse_is_plugged_in_only_with_the_disc_in_place() {
        let mut m = Made::new(LOOP_ROOM);
        let there = |m: &Made| {
            let machine = Machine { rom: &[], ram: &m.ram, vdp: &m.vdp };
            m.hand.mouse(&Moment { cpu: &m.cpu, m: machine }).is_some()
        };
        assert!(there(&m));
        m.ram[4..12].fill(0);
        assert!(!there(&m));
    }
}
