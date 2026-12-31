// SPDX-License-Identifier: GPL-3.0-only
//! The on-screen controls, for a device without buttons: beside the picture where there is room, else over its corners.
//! A button for the menu goes with them and, if the player wants it, one for the test report. Where the controls are not
//! shown, the menu button appears for a moment after a touch. A touch on its place opens the menu at once, except in a game
//! that takes touches on the picture.

use crate::page::{screen_size, Brush};
use mdhost::{Area, Canvas, Size, Touch};
use mdui::{when, Atlas, List, Page, Screen, Ui};
use std::fmt::Write;

/// Seconds the menu button stays after a touch.
const STAYS: f64 = 3.0;
/// The smallest button. This and the three lengths below are in `px` of the styles.
const LEAST: f32 = 44.0;
/// The smallest direction pad beside the picture. If there is less room, it goes to the corner.
const LEAST_PAD: f32 = 90.0;
const APART: f32 = 8.0;
const CORNER: f32 = 12.0;

/// The bits of the console's buttons, as `Genesis::set_buttons` takes them.
const UP: u32 = 1;
const DOWN: u32 = 1 << 1;
const LEFT: u32 = 1 << 2;
const RIGHT: u32 = 1 << 3;
const START: u32 = 1 << 7;
/// The round buttons with their bits: those of the three-button pad, then the row above them on the larger one.
const FACE: [(&str, u32); 6] = [("A", 1 << 6), ("B", 1 << 4), ("C", 1 << 5), ("X", 1 << 10), ("Y", 1 << 9), ("Z", 1 << 8)];

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Pressed {
    Menu,
    Mark,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum What {
    Pad,
    Console(u32),
    Own(Pressed),
}

/// What the controls are laid out for.
#[derive(Clone, Debug, PartialEq)]
pub struct Setup {
    pub screen: Size,
    /// The area of the game's picture.
    pub picture: Area,
    pub six_button: bool,
    /// The console's buttons are shown.
    pub pad: bool,
    pub mark: bool,
    /// The game takes touches on its picture.
    pub touches: bool,
    /// The game's own words for the console's buttons.
    pub words: Vec<(&'static str, String)>,
}

#[derive(Debug)]
struct Button {
    what: What,
    words: String,
    /// Left, top, width and height, in pixels of the screen.
    at: [f32; 4],
}

pub struct Buttons {
    setup: Setup,
    all: Vec<Button>,
    ui: Ui<()>,
    brush: Brush,
    /// Each finger on the controls, what it is on and where.
    fingers: Vec<(i32, What, [f32; 2])>,
    held: u32,
    touched: f64,
    menu: bool,
    stale: bool,
}

fn lay_out(setup: &Setup) -> Vec<Button> {
    let Setup { screen, picture, .. } = setup;
    let ratio = screen_size(*screen).ratio;
    let (width, height) = (screen.width as f32 / ratio, screen.height as f32 / ratio);
    let mut out = Vec::new();
    let mut put = |what, words: &str, [x, y, w, h]: [f32; 4]| {
        out.push(Button { what, words: words.into(), at: [x, y, w, h].map(|n| (n * ratio).round()) });
    };
    put(What::Own(Pressed::Menu), "", [width - 10.0 - LEAST, 10.0, LEAST, LEAST]);
    if setup.mark {
        put(What::Own(Pressed::Mark), "Mark", [width - 114.0 - 60.0, 10.0, 60.0, LEAST]);
    }
    if !setup.pad {
        return out;
    }
    let left = picture.x as f32 / ratio;
    let right = width - (picture.x + picture.width) as f32 / ratio;
    let below = height - (picture.y + picture.height) as f32 / ratio;
    let wanted = (width.min(height) * 0.34).round().clamp(108.0, 168.0);
    let button = (wanted * 0.42).round().max(48.0);
    // A margin wide enough for a finger gets the buttons; else they go to the corner.
    let fits = |room: f32, count: f32, wanted: f32, least: f32| {
        let size = ((room - 2.0 * APART - APART * (count - 1.0)) / count).floor();
        if size < least { wanted } else { wanted.min(size) }
    };
    let side = fits(left, 1.0, wanted, LEAST_PAD);
    let beside = left >= side + 2.0 * APART;
    let (x, y) = if beside { ((left - side) / 2.0, (height - side) / 2.0) } else { (CORNER, height - side - CORNER) };
    put(What::Pad, "", [x, y, side, side]);

    let (columns, rows) = if setup.six_button { (3.0, 2.0) } else { (1.0, 3.0) };
    let face = fits(right, columns, button, LEAST);
    let (wide, high) = (face * columns + APART * (columns - 1.0), face * rows + APART * (rows - 1.0));
    let beside = right >= wide + 2.0 * APART;
    let (x, y) = if beside { (width - (right + wide) / 2.0, (height - high) / 2.0) } else { (width - wide - CORNER, height - high - CORNER) };
    for (n, (name, bit)) in FACE.iter().enumerate().take(if setup.six_button { 6 } else { 3 }) {
        let (column, row) = if setup.six_button { (n % 3, 1 - n / 3) } else { (0, n) };
        let words = setup.words.iter().find(|(button, _)| button == name).map_or(*name, |(_, words)| words);
        put(What::Console(*bit), words, [x + column as f32 * (face + APART), y + row as f32 * (face + APART), face, face]);
    }
    let start = (button * 1.35).round();
    let y = if below >= button + CORNER { height - (below + button) / 2.0 } else { height - button - APART };
    put(What::Console(START), "Start", [(width - start) / 2.0, y, start, button]);
    out
}

/// The directions that a finger on the D-pad holds: none near the middle, two on a diagonal.
fn directions([left, top, side, _]: [f32; 4], [x, y]: [f32; 2]) -> u32 {
    let (x, y) = (x - left - side / 2.0, y - top - side / 2.0);
    let dead = side * 0.18;
    if x.hypot(y) < dead {
        return 0;
    }
    let (across, down) = (x.abs(), y.abs());
    let mut out = 0;
    if down > dead * 0.65 && down > across * 0.4 {
        out |= if y < 0.0 { UP } else { DOWN };
    }
    if across > dead * 0.65 && across > down * 0.4 {
        out |= if x < 0.0 { LEFT } else { RIGHT };
    }
    out
}

impl Buttons {
    pub fn new(setup: Setup) -> Buttons {
        let all = lay_out(&setup);
        let ui = new_ui(setup.screen, &all);
        let (fingers, brush) = (Vec::new(), Brush::default());
        Buttons { setup, all, ui, brush, fingers, held: 0, touched: f64::NEG_INFINITY, menu: false, stale: true }
    }

    /// Where a finger presses one of the controls, shown or not: left, top, width and height.
    pub fn targets(&self) -> impl Iterator<Item = [f32; 4]> + '_ {
        self.all.iter().map(|button| button.at)
    }

    pub fn is_by(&self, picture: Area) -> bool {
        self.setup.picture == picture
    }

    pub fn update(&mut self, setup: Setup) {
        if setup != self.setup {
            self.all = lay_out(&setup);
            self.ui = new_ui(setup.screen, &self.all);
            self.setup = setup;
            // The buttons may have moved away from under the fingers.
            self.release();
            self.stale = true;
        }
    }

    /// Shows or hides the menu button for this time, in seconds.
    pub fn show(&mut self, now: f64) {
        let menu = self.setup.pad || now - self.touched < STAYS;
        self.stale |= menu != self.menu;
        self.menu = menu;
    }

    /// When the menu button disappears, on the clock of `show`.
    pub fn until(&self) -> Option<f64> {
        (self.menu && !self.setup.pad).then_some(self.touched + STAYS)
    }

    /// The console's buttons that are held.
    pub fn held(&self) -> u32 {
        self.held
    }

    pub fn release(&mut self) {
        self.fingers.clear();
        self.hold();
    }

    fn hold(&mut self) {
        let mut held = 0;
        for (_, what, at) in &self.fingers {
            held |= match what {
                What::Pad => self.all.iter().find(|b| b.what == What::Pad).map_or(0, |pad| directions(pad.at, *at)),
                What::Console(bit) => *bit,
                What::Own(_) => 0,
            };
        }
        self.stale |= held != self.held;
        self.held = held;
    }

    /// None when the finger is not on a button. The inner value is set when it pressed Menu or Mark.
    pub fn touch(&mut self, finger: i32, touch: Touch, x: f32, y: f32, now: f64) -> Option<Option<Pressed>> {
        let shown = self.menu;
        self.touched = now;
        if let Some(at) = self.fingers.iter().position(|(f, ..)| *f == finger) {
            match touch {
                Touch::Up | Touch::Cancel => drop(self.fingers.remove(at)),
                _ => self.fingers[at].2 = [x, y],
            }
            self.hold();
            return Some(None);
        }
        if touch != Touch::Down {
            return None;
        }
        let under = |b: &&Button| (b.at[0]..b.at[0] + b.at[2]).contains(&x) && (b.at[1]..b.at[1] + b.at[3]).contains(&y);
        let what = self.all.iter().find(under)?.what;
        match what {
            // The button is not visible yet.
            What::Own(own) if !shown && (own == Pressed::Mark || self.setup.touches) => None,
            What::Own(own) => Some(Some(own)),
            _ => {
                self.fingers.push((finger, what, [x, y]));
                self.hold();
                Some(None)
            }
        }
    }

    pub fn stale(&self) -> bool {
        self.stale
    }

    pub fn drawn(&mut self) -> (&List, &mut Atlas) {
        if std::mem::take(&mut self.stale) {
            let Buttons { ui, all, held, menu, .. } = self;
            ui.show(|p| if *menu { describe(p, all, *held) });
        }
        self.ui.drawn()
    }

    pub fn draw(&mut self, canvas: &mut dyn Canvas) {
        self.drawn();
        if !self.ui.list().shapes.is_empty() {
            self.brush.over(self.ui.drawn(), canvas);
        }
    }

    pub fn ready(&mut self, canvas: &dyn Canvas) {
        self.drawn();
        self.brush.ready(self.ui.drawn().1, canvas);
    }
}

fn describe(p: &mut Page<()>, all: &[Button], held: u32) {
    p.el("div", &["buttons"], |p| {
        for (n, button) in all.iter().enumerate() {
            let place = format!("b{n}");
            match button.what {
                What::Pad => p.el("div", &["pad", &place, when(held & (UP | DOWN | LEFT | RIGHT) != 0, "down")], |p| {
                    p.el("div", &["bar", "high"], |_| {});
                    p.el("div", &["bar", "wide"], |_| {});
                }),
                What::Console(bit) => {
                    let long = when(button.words.chars().count() > 3 && bit != START, "long");
                    p.say("div", &["round", &place, long, when(held & bit != 0, "down")], &button.words);
                }
                What::Own(Pressed::Menu) => p.el("div", &["own", &place], |p| {
                    p.ornament(&["lines"], |pen| {
                        let thick = (pen.height / 7.0).round().max(1.0);
                        for part in [0.0, 0.5, 1.0] {
                            let y = thick / 2.0 + part * (pen.height - thick);
                            pen.line([0.0, y], [pen.width, y], thick, pen.colour);
                        }
                    });
                }),
                What::Own(Pressed::Mark) => p.say("div", &["own", &place], &button.words),
            }
        }
    });
}

fn new_ui(screen: Size, all: &[Button]) -> Ui<()> {
    let view = screen_size(screen);
    let mut style = String::from(
        "
.buttons { position: relative; width: 100%; height: 100%; color: #fff; font-size: 16px; font-weight: 700; line-height: 1.1; }
.pad, .round, .own { position: absolute; box-sizing: border-box; background: rgba(11,13,18,0.45); border: 2px solid rgba(255,255,255,0.45); }
.round, .own { display: flex; align-items: center; justify-content: center; text-align: center; }
.own { border-radius: 10px; font-size: 14px; }
.buttons .down { background: rgba(232,193,112,0.55); }
.bar { position: absolute; background: rgba(255,255,255,0.8); border-radius: 2px; }
.lines { width: 16px; height: 12px; }
",
    );
    for (n, Button { what, at: [x, y, w, h], .. }) in all.iter().enumerate() {
        let _ = writeln!(style, ".b{n} {{ left: {x}dot; top: {y}dot; width: {w}dot; height: {h}dot; }}");
        match what {
            What::Pad => {
                // Positions count from inside the pad's border.
                let (long, thick, line) = ((w * 0.72).round(), (w * 0.28).round(), 2.0 * view.ratio);
                let (from, across) = ((w - long) / 2.0 - line, (w - thick) / 2.0 - line);
                let _ = write!(
                    style,
                    ".pad {{ border-radius: {round}dot; }}
.high {{ left: {across}dot; top: {from}dot; width: {thick}dot; height: {long}dot; }}
.wide {{ left: {from}dot; top: {across}dot; width: {long}dot; height: {thick}dot; }}
",
                    round = w / 2.0,
                );
            }
            What::Console(_) => {
                let _ = writeln!(style, ".b{n} {{ border-radius: {}dot; }}\n.b{n}.long {{ font-size: {}dot; }}", h / 2.0, (w * 0.27).round());
            }
            What::Own(_) => {}
        }
    }
    let screen = Screen { width: view.width, height: view.height, unit: 3.0 * view.ratio, ratio: view.ratio };
    Ui::new(screen, None, &[&style], (0.0, 0.0, "")).expect("the styles are our own")
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Size = Size { width: 2340, height: 1080, per_mm: 15.75 };

    fn setup(picture: Area) -> Setup {
        Setup { screen: SCREEN, picture, six_button: false, pad: true, mark: false, touches: false, words: vec![("A", "Talk".into())] }
    }

    #[test]
    fn one_touch_opens_the_menu_but_not_in_a_game_with_touches() {
        for touches in [false, true] {
            let whole = Area { x: 0, y: 0, width: 2340, height: 1080 };
            let mut buttons = Buttons::new(Setup { pad: false, mark: true, touches, ..setup(whole) });
            let at = |buttons: &Buttons, what| buttons.all.iter().find(|b| b.what == What::Own(what)).unwrap().at;
            let ([x, y, ..], [mx, my, ..]) = (at(&buttons, Pressed::Menu), at(&buttons, Pressed::Mark));
            assert_eq!(buttons.touch(0, Touch::Down, mx + 5.0, my + 5.0, 0.0), None);
            assert_eq!(buttons.touch(0, Touch::Down, x + 5.0, y + 5.0, 9.0), (!touches).then_some(Some(Pressed::Menu)));
            buttons.show(9.0);
            assert_eq!(buttons.touch(0, Touch::Down, x + 5.0, y + 5.0, 9.0), Some(Some(Pressed::Menu)));
        }
    }

    #[test]
    fn hidden_controls_are_targets_still() {
        let whole = Area { x: 0, y: 0, width: 2340, height: 1080 };
        let buttons = Buttons::new(Setup { pad: false, ..setup(whole) });
        assert!(!buttons.menu);
        assert_eq!(buttons.targets().collect::<Vec<_>>(), [buttons.all[0].at]);
    }

    #[test]
    fn they_stand_beside_the_picture_or_in_the_corners() {
        let all = lay_out(&setup(Area { x: 450, y: 0, width: 1440, height: 1080 }));
        let ends = |b: &Button| b.at[0] + b.at[2];
        assert!(all.iter().filter(|b| b.what == What::Pad).all(|b| ends(b) <= 450.0));
        assert!(all.iter().filter(|b| matches!(b.what, What::Console(bit) if bit != START)).all(|b| b.at[0] >= 1890.0 && ends(b) <= 2340.0));
        for whole in [false, true] {
            let mut setup = setup(Area { x: 0, y: 0, width: 2340, height: 1080 });
            setup.six_button = whole;
            let all = lay_out(&setup);
            // None over another, and all on the screen.
            for (n, a) in all.iter().enumerate() {
                assert!(a.at[0] >= 0.0 && a.at[1] >= 0.0 && ends(a) <= 2340.0 && a.at[1] + a.at[3] <= 1080.0, "{a:?}");
                for b in &all[..n] {
                    let clear = ends(a) <= b.at[0] || ends(b) <= a.at[0] || a.at[1] + a.at[3] <= b.at[1] || b.at[1] + b.at[3] <= a.at[1];
                    assert!(clear, "{a:?} {b:?}");
                }
            }
        }
    }

    #[test]
    fn two_fingers_hold_a_way_and_a_button() {
        let mut buttons = Buttons::new(setup(Area { x: 450, y: 0, width: 1440, height: 1080 }));
        let middle = |b: &Button| [b.at[0] + b.at[2] / 2.0, b.at[1] + b.at[3] / 2.0];
        let of = |buttons: &Buttons, what| middle(buttons.all.iter().find(|b| b.what == what).unwrap());
        let ([x, y], [ax, ay]) = (of(&buttons, What::Pad), of(&buttons, What::Console(1 << 6)));
        assert_eq!(buttons.touch(0, Touch::Down, x, y, 0.0), Some(None));
        assert_eq!(buttons.held(), 0);
        buttons.touch(0, Touch::Move, x + 90.0, y + 80.0, 0.0);
        buttons.touch(1, Touch::Down, ax, ay, 0.0);
        assert_eq!(buttons.held(), RIGHT | DOWN | 1 << 6);
        // A finger that has left the pad still holds a direction.
        buttons.touch(0, Touch::Move, x - 400.0, y, 0.0);
        buttons.touch(1, Touch::Up, ax, ay, 0.0);
        assert_eq!(buttons.held(), LEFT);
        assert_eq!(buttons.touch(2, Touch::Down, 1000.0, 400.0, 0.0), None);
    }
}
