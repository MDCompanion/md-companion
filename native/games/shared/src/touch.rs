// SPDX-License-Identifier: GPL-3.0-only
//! Touch and mouse input for a game: on the picture, on the map of a page, and on a page's buttons.
//!
//! The host's touch events go through `Fingers`, which tells a tap from a drag. The game's touch controls, its `Hand`, receive
//! a `Touch`, and answer before each frame with buttons, held beside the player's own. Nearly every game is controlled so.
//!
//! A few features change the console's memory instead. A `Hand` cannot do that itself: it only reads the console, and returns
//! a list of `Change`s. `Playing` makes them, and only those that the game's `Hands::changes` lists, so that list shows what a
//! game's features may change.

use crate::nameentry::Prompt;
use mdengine::game::{Game, Watches};
use mdengine::genesis::{Board, Mem};
use mdengine::iochip::Mouse;
use mdengine::m68k::M68k;
use mdengine::renderer::{name_table_a, name_table_b, Image, PLANE_CELLS};
use mdengine::state::Stream;
use mdengine::vdp::Vdp;
use mdpages::Wish;
use widescreen::{Machine, Picture, Spot};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Touch<'a> {
    /// A short touch on the picture.
    Tap(Spot),
    /// A finger rests on the picture and is still down. If the hand takes it, it no longer counts as a tap.
    Rests(Spot),
    /// A finger moves over the picture, and began at `from`. Sent at each step.
    Drags { from: Spot, now: Spot },
    /// The finger of a drag, or of a press too long for a tap, was lifted. All its places, and whether it never moved.
    Lifted { way: &'a [Spot], still: bool },
    /// The finger of a `Rests` or `Drags` that was taken is gone, however it went. Comes before `Lifted`.
    Gone,
    /// The game's map on a page was tapped: a pixel of that map.
    Map { x: i32, y: i32 },
    /// Pressed something on a page of the game, which says what in its own words.
    Press { what: &'static str, numbers: [i32; 2] },
}

impl From<Wish> for Touch<'_> {
    fn from(wish: Wish) -> Self {
        match wish {
            Wish::Map { x, y } => Touch::Map { x, y },
            Wish::Press { what, numbers } => Touch::Press { what, numbers },
        }
    }
}

/// A game's console between two instructions.
#[derive(Clone, Copy)]
pub struct Moment<'a> {
    pub cpu: &'a M68k,
    pub m: Machine<'a>,
}

impl<'a> Moment<'a> {
    pub fn new(cpu: &'a M68k, board: &'a Board) -> Self {
        Moment { cpu, m: Machine::new(&board.mem, &board.vdp) }
    }
}

/// A word a feature puts into the console's memory.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Change {
    /// Work RAM, at $FF0000 + `at`.
    Work { at: i32, word: i32 },
    /// A cell of plane A (0) or B (1). Coordinates wrap at the plane's size.
    Cell { plane: usize, x: i32, y: i32, word: i32 },
}

/// The changes one feature may make.
pub struct Changes {
    /// What the player does to cause them, and what for.
    pub what: &'static str,
    /// The words of work RAM, by their offsets.
    pub work: &'static [i32],
    /// Whether it may change the planes' cells.
    pub cells: bool,
}

pub const ENTER: char = '\n';
pub const BACKSPACE: char = '\u{8}';

/// A game's touch controls.
pub trait Hand {
    /// The console was switched on. The moments asked for here come to `reached`.
    fn power_on(&mut self, _watches: &mut Watches) {}

    /// Between two frames. True when the game takes it, now or as soon as it can.
    fn touch(&mut self, now: &Moment, touch: Touch) -> bool;

    /// Before `frame`: where the player holds the pad's right stick, from -1 to 1 to the right and down.
    fn right_stick(&mut self, _at: [f32; 2]) {}

    /// The same for the left stick. Past half way it also counts as a direction in `held`: a game that uses the analogue value
    /// takes that direction out with `without`.
    fn left_stick(&mut self, _at: [f32; 2]) {}

    /// A key of the keyboard that means nothing else to the program: a digit, the point, `ENTER` or `BACKSPACE`. True when
    /// the game takes it.
    fn key(&mut self, _now: &Moment, _key: char) -> bool {
        false
    }

    /// Before each frame: the buttons to be held in it beside the player's own, `held`.
    fn frame(&mut self, now: &Moment, held: u32, changes: &mut Vec<Change>) -> u32;

    /// The player's own buttons that the game is not to see in this frame. Asked after `frame`.
    fn without(&self) -> u32 {
        0
    }

    /// For a game that reads Sega's mouse on the second port: what the mouse there tells in this frame, or None while none
    /// is plugged in. Asked after `frame`, and only while the player lets touches go to the game.
    fn mouse(&self, _now: &Moment) -> Option<Mouse> {
        None
    }

    fn reached(&mut self, _now: &Moment, _changes: &mut Vec<Change>) {}

    /// Forgets what is under way: the option was switched off, or a saved state was loaded or a rewind ended.
    fn cancel(&mut self);

    /// The app stopped the game for its menu or a pause. Most games go on afterwards with what was under way.
    fn paused(&mut self) {}

    /// A line for the player, such as why a tap was not taken; the oldest first, each once.
    fn said(&mut self) -> Option<String>;

    /// Whether something that the player wrote or a page asked for is still under way.
    fn busy(&self) -> bool {
        false
    }

    /// Whether it types more than names on a naming screen.
    fn types_text(&self) -> bool {
        false
    }

    /// The text box the game would take now, for a name typed on a keyboard.
    fn prompt(&self, _now: &Moment) -> Option<Prompt> {
        None
    }

    /// The player typed this in it. Returns the letters that were left out.
    fn typed(&mut self, _now: &Moment, _text: &str) -> String {
        String::new()
    }
}

/// The touch controls of a game, for its `Module`.
pub struct Hands {
    /// The option to control the game by touches on the picture: its name, what it does, and a paragraph for the list of all
    /// controls. What a page asks for is done whether it is on or off. Empty: there is no such option.
    pub label: &'static str,
    pub hint: &'static str,
    pub controls: &'static str,
    /// On by default with a touch screen, otherwise off.
    pub on_with_touch: bool,
    /// Every change of the console's memory it may make. A game that only presses buttons has none, and nearly every feature
    /// can do with buttons. A new one is agreed with the project's maintainer first.
    pub changes: &'static [Changes],
    /// None for a cartridge whose addresses are not known.
    pub open: fn(rom: &[u8]) -> Option<Box<dyn Hand>>,
}

/// A game in the console: its picture and its hand.
pub struct Playing {
    pub picture: Box<dyn Picture>,
    hand: Option<Box<dyn Hand>>,
    may: &'static [Changes],
    changes: Vec<Change>,
    /// The player lets touches on the picture go to the game.
    touches: bool,
}

impl Playing {
    pub fn new(module: &crate::Module, rom: &[u8]) -> Self {
        let hands = module.hands;
        Playing {
            picture: (module.picture)(),
            hand: hands.and_then(|h| (h.open)(rom)),
            may: hands.map_or(&[], |h| h.changes),
            changes: Vec::new(),
            touches: false,
        }
    }

    /// A picture without a hand.
    pub fn plain(picture: Box<dyn Picture>) -> Self {
        Playing { picture, hand: None, may: &[], changes: Vec::new(), touches: false }
    }

    /// The player's choice whether touches on the picture go to the game. Off, what is under way is forgotten.
    pub fn let_touches(&mut self, on: bool) {
        self.touches = on;
        if !on {
            self.cancel();
        }
    }

    /// Whether there is a hand for this cartridge.
    pub fn has_hand(&self) -> bool {
        self.hand.is_some()
    }

    /// Between two frames. `Picture::spot` says what lies at a pixel of the picture.
    pub fn touch(&mut self, cpu: &M68k, board: &Board, touch: Touch) -> bool {
        self.hand.as_mut().is_some_and(|h| h.touch(&Moment::new(cpu, board), touch))
    }

    /// Before `buttons`: the pad's right stick, for a game that aims with it.
    pub fn right_stick(&mut self, at: [f32; 2]) {
        if let Some(hand) = &mut self.hand {
            hand.right_stick(at);
        }
    }

    /// Before `buttons`: the pad's left stick, for a game that uses its analogue value.
    pub fn left_stick(&mut self, at: [f32; 2]) {
        if let Some(hand) = &mut self.hand {
            hand.left_stick(at);
        }
    }

    /// See `Hand::key`.
    pub fn key(&mut self, cpu: &M68k, board: &Board, key: char) -> bool {
        self.hand.as_mut().is_some_and(|h| h.key(&Moment::new(cpu, board), key))
    }

    /// See `Hand::types_text`.
    pub fn types_text(&self) -> bool {
        self.hand.as_ref().is_some_and(|h| h.types_text())
    }

    /// Before each frame of play: all buttons to be held in it.
    pub fn buttons(&mut self, cpu: &M68k, board: &mut Board, held: u32) -> u32 {
        let Some(hand) = &mut self.hand else { return held };
        let more = hand.frame(&Moment::new(cpu, board), held, &mut self.changes);
        let own = held & !hand.without();
        let mouse = if self.touches { hand.mouse(&Moment::new(cpu, board)) } else { None };
        board.io.mouse = mouse;
        self.change(board);
        own | more
    }

    /// See `Hand::prompt`.
    pub fn prompt(&self, cpu: &M68k, board: &Board) -> Option<Prompt> {
        self.hand.as_ref()?.prompt(&Moment::new(cpu, board))
    }

    /// See `Hand::typed`.
    pub fn typed(&mut self, cpu: &M68k, board: &Board, text: &str) -> String {
        self.hand.as_mut().map_or(String::new(), |h| h.typed(&Moment::new(cpu, board), text))
    }

    pub fn cancel(&mut self) {
        if let Some(hand) = &mut self.hand {
            hand.cancel();
        }
    }

    /// See `Hand::paused`.
    pub fn paused(&mut self) {
        if let Some(hand) = &mut self.hand {
            hand.paused();
        }
    }

    pub fn said(&mut self) -> Option<String> {
        self.hand.as_mut()?.said()
    }

    pub fn busy(&self) -> bool {
        self.hand.as_ref().is_some_and(|h| h.busy())
    }

    fn may(&self, change: &Change) -> bool {
        self.may.iter().any(|c| match change {
            Change::Work { at, .. } => c.work.contains(at),
            Change::Cell { .. } => c.cells,
        })
    }
}

impl Game for Playing {
    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        self.picture.power_on(mem, watches);
        if let Some(hand) = &mut self.hand {
            hand.cancel();
            hand.power_on(watches);
        }
    }

    fn reached(&mut self, cpu: &M68k, board: &Board) {
        self.picture.reached(cpu, board);
        if let Some(hand) = &mut self.hand {
            hand.reached(&Moment::new(cpu, board), &mut self.changes);
        }
    }

    /// Makes the changes the hand asked for: all of them, or none when one is not on the game's list.
    fn change(&mut self, board: &mut Board) {
        if self.changes.is_empty() {
            return;
        }
        let allowed = self.changes.iter().all(|c| self.may(c));
        debug_assert!(allowed, "a change of memory that the game does not name");
        for change in self.changes.drain(..).filter(|_| allowed) {
            match change {
                Change::Work { at, word } => {
                    board.mem.ram[at as usize..][..2].copy_from_slice(&(word as u16).to_be_bytes());
                }
                Change::Cell { plane, x, y, word } => {
                    let vdp = &mut board.vdp;
                    let size = vdp.reg[16] as usize;
                    let (width, height) = (PLANE_CELLS[size & 3], PLANE_CELLS[size >> 4 & 3]);
                    let table = if plane == 0 { name_table_a(vdp) } else { name_table_b(vdp) };
                    let at = table + ((y & (height - 1)) * width + (x & (width - 1))) * 2;
                    vdp.put(at as u32, word as u16);
                }
            }
        }
    }

    fn before_frame(&mut self, vdp: &mut Vdp, mem: &Mem) {
        self.picture.before_frame(vdp, mem);
    }
    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        self.picture.render_line(vdp, mem, y);
    }
    fn image(&self) -> Image<'_> {
        self.picture.image()
    }
    fn keep(&mut self, s: &mut Stream) {
        self.picture.keep(s);
        // A state was loaded: what the hand was doing belongs to another moment.
        if s.reading() {
            self.cancel();
        }
    }
}

/// A touch event, as the host reports it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Finger {
    /// The position on the screen in millimetres, and what lies there; outside the picture, the nearest place on its edge.
    Down((f32, f32), Spot),
    Move((f32, f32), Spot),
    Up((f32, f32), Spot),
    /// The system cancelled the touch.
    Cancel,
}

/// A finger that moved more than this drags.
const TAP_MM: f32 = 2.0;
/// Milliseconds: the longest tap, and when a finger rests.
const TAP: u64 = 600;
const REST: u64 = 250;
/// Places kept of one drag.
const MOST: usize = 2048;

struct Stroke {
    finger: i32,
    since: u64,
    from: (f32, f32),
    way: Vec<Spot>,
    moved: bool,
    /// `Rests` was sent.
    rested: bool,
    /// The game took it.
    taken: bool,
}

/// Makes `Touch`es of the fingers on the picture. Two at once mean something to the program, not to the game.
#[derive(Default)]
pub struct Fingers {
    down: Vec<i32>,
    stroke: Option<Stroke>,
}

impl Fingers {
    /// `now` in milliseconds. `tell` is `Playing::touch`.
    pub fn event(&mut self, finger: i32, event: Finger, now: u64, tell: &mut dyn FnMut(Touch) -> bool) {
        let mine = self.stroke.as_ref().is_some_and(|s| s.finger == finger);
        match event {
            Finger::Down(from, spot) => {
                self.down.push(finger);
                self.end(tell);
                if self.down.len() == 1 {
                    let way = vec![spot];
                    self.stroke = Some(Stroke { finger, since: now, from, way, moved: false, rested: false, taken: false });
                }
            }
            Finger::Move(at, spot) => {
                let Some(stroke) = self.stroke.as_mut().filter(|_| mine) else { return };
                stroke.go(at, spot);
                if stroke.moved {
                    stroke.taken |= tell(Touch::Drags { from: stroke.way[0], now: spot });
                }
            }
            Finger::Up(at, spot) => {
                self.down.retain(|&f| f != finger);
                let Some(mut stroke) = self.stroke.take_if(|_| mine) else { return };
                stroke.go(at, spot);
                if stroke.taken {
                    tell(Touch::Gone);
                }
                if stroke.moved || stroke.taken || now - stroke.since > TAP {
                    tell(Touch::Lifted { way: &stroke.way, still: !stroke.moved });
                } else {
                    tell(Touch::Tap(spot));
                }
            }
            Finger::Cancel => {
                self.down.retain(|&f| f != finger);
                if mine {
                    self.end(tell);
                }
            }
        }
    }

    /// To be called with every frame.
    pub fn time(&mut self, now: u64, tell: &mut dyn FnMut(Touch) -> bool) {
        if let Some(stroke) = self.stroke.as_mut().filter(|s| !s.moved && !s.rested && now - s.since >= REST) {
            stroke.rested = true;
            stroke.taken = tell(Touch::Rests(stroke.way[stroke.way.len() - 1]));
        }
    }

    /// Forgets all fingers, because the program will not pass on how they end.
    pub fn let_go(&mut self, tell: &mut dyn FnMut(Touch) -> bool) {
        self.down.clear();
        self.end(tell);
    }

    fn end(&mut self, tell: &mut dyn FnMut(Touch) -> bool) {
        if self.stroke.take().is_some_and(|s| s.taken) {
            tell(Touch::Gone);
        }
    }
}

impl Stroke {
    fn go(&mut self, at: (f32, f32), spot: Spot) {
        self.moved |= (at.0 - self.from.0).hypot(at.1 - self.from.1) > TAP_MM;
        if self.way.len() < MOST {
            self.way.push(spot);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What a game that takes nothing, or everything, is told.
    fn told(takes: bool, events: &[(u64, i32, Finger)]) -> Vec<String> {
        let (mut fingers, mut said) = (Fingers::default(), Vec::new());
        for &(now, finger, event) in events {
            let mut tell = |t: Touch| {
                said.push(format!("{t:?}").split([' ', '(']).next().unwrap().to_string());
                takes
            };
            fingers.time(now, &mut tell);
            fingers.event(finger, event, now, &mut tell);
        }
        said
    }

    #[test]
    fn a_tap_is_short_still_and_of_one_finger() {
        let spot = |x| Spot { x, ..Spot::default() };
        let (down, near, far) = (Finger::Down((9.0, 9.0), spot(9)), (10.0, 9.5), (20.0, 9.0));
        assert_eq!(told(false, &[(0, 1, down), (90, 1, Finger::Up(near, spot(10)))]), ["Tap"]);
        assert_eq!(told(false, &[(0, 1, down), (400, 1, Finger::Up(near, spot(10)))]), ["Rests", "Tap"]);
        assert_eq!(told(true, &[(0, 1, down), (400, 1, Finger::Up(near, spot(10)))]), ["Rests", "Gone", "Lifted"]);
        assert_eq!(told(false, &[(0, 1, down), (900, 1, Finger::Up(near, spot(10)))]), ["Rests", "Lifted"]);
        let drag = [(0, 1, down), (50, 1, Finger::Move(far, spot(20))), (90, 1, Finger::Up(near, spot(10)))];
        assert_eq!(told(true, &drag), ["Drags", "Gone", "Lifted"]);
        let pinch = [(0, 1, down), (20, 2, down), (90, 1, Finger::Up(near, spot(10))), (95, 2, Finger::Up(near, spot(10)))];
        assert!(told(true, &pinch).is_empty());
    }

    #[test]
    fn a_mouse_is_plugged_in_only_for_a_game_that_reads_one_and_while_touches_are_on() {
        use mdengine::genesis::{Genesis, Settings};
        use mdengine::renderer::Renderer;

        struct Still(bool);
        impl Hand for Still {
            fn touch(&mut self, _: &Moment, _: Touch) -> bool {
                false
            }
            fn frame(&mut self, _: &Moment, _: u32, _: &mut Vec<Change>) -> u32 {
                0
            }
            fn mouse(&self, _: &Moment) -> Option<Mouse> {
                self.0.then(|| Mouse::new([0, 0], 0))
            }
            fn cancel(&mut self) {}
            fn said(&mut self) -> Option<String> {
                None
            }
        }
        for reads_one in [false, true] {
            let game = Playing { hand: Some(Box::new(Still(reads_one))), ..Playing::plain(Box::new(Renderer::new())) };
            let mut m = Genesis::new(vec![0; 0x1000], Settings::default(), game);
            for on in [false, true, false] {
                m.game.let_touches(on);
                assert_eq!(m.game.buttons(&m.cpu, &mut m.board, 32), 32);
                assert_eq!(m.board.io.mouse.is_some(), reads_one && on);
            }
        }
    }

    #[test]
    fn a_finger_let_go_leaves_nothing_behind() {
        let (mut fingers, mut said) = (Fingers::default(), Vec::new());
        let mut tell = |t: Touch| {
            said.push(format!("{t:?}").split([' ', '(']).next().unwrap().to_string());
            true
        };
        let [down, up] = [Finger::Down, Finger::Up].map(|event| event((9.0, 9.0), Spot::default()));
        fingers.event(1, down, 0, &mut tell);
        fingers.time(300, &mut tell);
        fingers.let_go(&mut tell);
        fingers.event(2, down, 900, &mut tell);
        fingers.event(2, up, 950, &mut tell);
        assert_eq!(said, ["Rests", "Gone", "Tap"]);
    }
}
