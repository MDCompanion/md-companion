// SPDX-License-Identifier: GPL-3.0-only
//! Maps controllers and keyboards to the console's buttons and the player's other actions.

use mdhost::pad;
use mdprogram::keys::{pad_name, Keymap, Pad, System, SystemButtons, ACTIONS, CONSOLE_BUTTONS, SELECT, START};

/// The host's buttons in the order of the standard gamepad layout. The player's layouts are stored as these numbers.
const NUMBERS: [u32; 16] = [
    pad::A, pad::B, pad::X, pad::Y, pad::L1, pad::R1, pad::L2, pad::R2, pad::SELECT, pad::START, pad::L3, pad::R3,
    pad::UP, pad::DOWN, pad::LEFT, pad::RIGHT,
];
/// The console's bits (`ControlPad::buttons`) of the first `ACTIONS`, in their order.
const CONSOLE: [u32; CONSOLE_BUTTONS] = [0, 1, 2, 3, 6, 4, 5, 7, 10, 9, 8, 11];
const UP_DOWN: u32 = 0b0011;
const LEFT_RIGHT: u32 = 0b1100;
/// Buttons that save, load and change the slot while Select is held.
const PARTNERS: u32 = 1 << 4 | 1 << 5 | 1 << 14 | 1 << 15;
/// How far the right stick is pushed for a flick, how near the middle it must return before the next, and the frames the
/// button is held.
const FLICK: f32 = 0.5;
const MIDDLE: f32 = 0.25;
const TAPPED: u8 = 2;
/// What the right stick does where the player has it change the tabs, in place of the game's own use.
const TABS: &[(&str, &str)] = &[("left", "panelPrev"), ("right", "panelNext")];

/// Y, which marks the moment with Select.
const MARK: u32 = 3;
/// The console's buttons in the order of its bits.
const CONSOLE_NAMES: [&str; CONSOLE_BUTTONS] = ["Up", "Down", "Left", "Right", "B", "C", "A", "Start", "Z", "Y", "X", "Mode"];

/// The controllers by their names, for the log and Input display.
#[derive(Default)]
pub struct Controllers {
    names: Vec<(i32, String)>,
    /// The one used last.
    last: Option<i32>,
    /// The keyboard or the on-screen controls, if they were used after that.
    other: Option<&'static str>,
    /// See `pad_name`.
    pub duo_letters: bool,
}

impl Controllers {
    pub fn name(&mut self, device: i32, name: Option<String>) {
        self.names.retain(|(d, _)| *d != device);
        self.names.extend(name.map(|name| (device, name)));
    }

    pub fn knows(&self, device: i32) -> bool {
        self.names.iter().any(|(d, _)| *d == device)
    }

    pub fn is_there(&self) -> bool {
        !self.names.is_empty()
    }

    /// The keyboard or the on-screen controls were used.
    pub fn used(&mut self, other: &'static str) {
        self.other = Some(other);
    }

    /// See `used`; None after a button of a controller.
    pub fn other(&self) -> Option<&'static str> {
        self.other
    }

    fn of(&self, device: Option<i32>) -> &str {
        self.names.iter().find(|(d, _)| Some(*d) == device).map_or("Controller", |(_, name)| name)
    }

    /// Notes a press, and returns its line for the log.
    pub fn press(&mut self, device: i32, button: u32, down: bool) -> String {
        (self.last, self.other) = (Some(device), None);
        let pressed = common(button);
        let code = if pressed.buttons != 0 { pad_name(&pressed.buttons.trailing_zeros().to_string(), self.duo_letters) } else { "left stick".into() };
        format!("{}: {code} {}", self.of(self.last), if down { "down" } else { "up" })
    }

    /// The line for Input display: the device used last, and the console's buttons that are held.
    pub fn words(&self, console: u32) -> String {
        let names: Vec<&str> = CONSOLE_NAMES.iter().enumerate().filter(|(n, _)| console >> n & 1 != 0).map(|(_, name)| *name).collect();
        format!("{}: {}", self.other.unwrap_or(self.of(self.last)), if names.is_empty() { "nothing pressed".into() } else { names.join(" ") })
    }
}

/// Converts the host's button bits to the standard layout, with the left stick.
pub fn common(bits: u32) -> Pad {
    let side = |less: u32, more: u32| f32::from(bits & pad::LEFT_STICK * more != 0) - f32::from(bits & pad::LEFT_STICK * less != 0);
    Pad {
        buttons: (0..16).filter(|n| bits & NUMBERS[*n] != 0).fold(0, |out, n| out | 1 << n),
        left: (side(pad::LEFT, pad::RIGHT), side(pad::UP, pad::DOWN)),
        right: (0.0, 0.0),
    }
}

/// The side to which this button of the host is the right stick, as in `facts::Game::right_stick`.
pub fn right_side(button: u32) -> Option<&'static str> {
    let sides = [(pad::UP, "up"), (pad::DOWN, "down"), (pad::LEFT, "left"), (pad::RIGHT, "right")];
    sides.into_iter().find(|(way, _)| button == pad::RIGHT_STICK * way).map(|(_, side)| side)
}

fn is_near_middle((x, y): (f32, f32)) -> bool {
    x.abs().max(y.abs()) < MIDDLE
}

/// Whether nobody pushes a right stick.
pub fn right_sticks_rest(pads: &[mdhost::Pad]) -> bool {
    pads.iter().all(|pad| is_near_middle((pad.sticks[2], pad.sticks[3])))
}

/// All controllers merged into one, with presses that began and ended since the last frame.
fn merged(pads: &[mdhost::Pad]) -> Pad {
    let mut all = Pad::default();
    for from in pads {
        let bits = from.held | from.pressed;
        all.buttons |= common(bits).buttons;
        let [x, y, right_x, right_y] = from.sticks;
        for (stick, to) in [((x, y), &mut all.left), ((right_x, right_y), &mut all.right)] {
            if stick.0.abs().max(stick.1.abs()) > to.0.abs().max(to.1.abs()) {
                *to = stick;
            }
        }
    }
    all
}

/// What the player holds and asks for in a frame.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Held {
    /// For the console's first pad.
    pub console: u32,
    pub fast: bool,
    pub rewind: bool,
    pub asked: Option<System>,
    /// The controller's right stick, as `shared::touch::Hand::right_stick` takes it.
    pub right_stick: [f32; 2],
    pub left_stick: [f32; 2],
}

impl Held {
    /// Adds what is held elsewhere than on a controller.
    pub fn and(self, other: Held) -> Held {
        let mut console = self.console | other.console;
        // A real pad cannot press two opposite directions.
        for both in [UP_DOWN, LEFT_RIGHT] {
            if console & both == both {
                console &= !both;
            }
        }
        Held { console, fast: self.fast || other.fast, rewind: self.rewind || other.rewind, ..self }
    }
}

/// A keyboard's keys that are down.
#[derive(Default)]
pub struct Keys {
    down: Vec<&'static str>,
    /// Went down since the last frame, so that a press shorter than a frame still counts.
    pressed: Vec<&'static str>,
}

impl Keys {
    pub fn change(&mut self, name: &'static str, down: bool) {
        self.down.retain(|key| *key != name);
        if down {
            self.down.push(name);
            self.pressed.push(name);
        }
    }

    pub fn holds(&self, name: &str) -> bool {
        self.down.contains(&name)
    }

    pub fn release(&mut self) {
        self.down.clear();
        self.pressed.clear();
    }

    /// What the keys mean for the coming frame.
    pub fn read(&mut self, map: &Keymap) -> Held {
        let mut held = Held::default();
        for key in self.down.iter().copied().chain(self.pressed.drain(..)) {
            match map.action(key) {
                Some("fast") => held.fast = true,
                Some("rewind") => held.rewind = true,
                action => {
                    let at = ACTIONS.iter().take(CONSOLE_BUTTONS).position(|(name, _)| Some(*name) == action);
                    held.console |= at.map_or(0, |at| 1 << CONSOLE[at]);
                }
            }
        }
        held
    }
}

pub struct PadReader {
    map: Keymap,
    system: SystemButtons,
    /// What is held now was meant for something else: the game gets nothing until all of it is released.
    stale: bool,
    /// The same after a time in which nothing was read, such as under a menu: until every button is released, nothing is
    /// asked for either, because what is held would look newly pressed.
    away: bool,
    /// The right stick was pushed for something else: the game gets nothing of it until it is back near the middle. Apart
    /// from the buttons, so that a stick that never rests does not keep them from the game.
    stick_away: bool,
    /// The right stick changes the tabs, and the game gets nothing of it.
    tabs: bool,
    /// Whether the buttons for Save state and Load state were held in the last frame.
    saves: [bool; 2],
    /// Select with Y marks the moment.
    pub marks: bool,
    /// What the game has a flick of the right stick do to each side, as in `facts::Game::right_stick`: tap a button of the
    /// console, or go to another tab, which the program does.
    pub flicks: &'static [(&'static str, &'static str)],
    flicked: bool,
    /// The button of the last flick, and the frames it is still held.
    tapped: (u32, u8),
}

impl PadReader {
    pub fn new(map: Keymap) -> PadReader {
        let system = SystemButtons::default();
        PadReader { map, system, stale: true, away: true, stick_away: true, tabs: false, saves: [false; 2], marks: false, flicks: &[], flicked: false, tapped: (0, 0) }
    }

    /// Changes the layout. What is held stays held.
    pub fn set_map(&mut self, map: Keymap) {
        self.map = map;
    }

    /// To be called when the game itself jumps, while the player holds buttons in play. Select stays in use, so that the slot
    /// can be changed and another state loaded without letting go of it.
    pub fn await_release(&mut self) {
        self.stale = true;
    }

    /// To be called when the game stops, when it gets the controller back, and when the system let go of what is held.
    pub fn start_over(&mut self) {
        (self.away, self.stick_away) = (true, true);
        (self.system, self.saves) = (SystemButtons::default(), [false; 2]);
    }

    /// Only these buttons are still held, by their numbers. The others were not released by the player.
    pub fn let_go(&mut self, held: u32) {
        self.system.let_go(held);
    }

    /// Whether the right stick changes the tabs instead of what it does in the game. The change waits for its middle.
    pub fn set_tabs(&mut self, tabs: bool) {
        if tabs != self.tabs {
            (self.tabs, self.stick_away, self.tapped.1) = (tabs, true, 0);
        }
    }

    /// What the right stick does now to each side; see `flicks`.
    pub fn right_stick(&self) -> &'static [(&'static str, &'static str)] {
        if self.tabs { TABS } else { self.flicks }
    }

    fn flick(&mut self, (x, y): (f32, f32)) -> u32 {
        let far = x.abs().max(y.abs());
        self.flicked &= !is_near_middle((x, y));
        if far > FLICK && !self.flicked {
            let side = if x.abs() >= y.abs() { if x < 0.0 { "left" } else { "right" } } else if y < 0.0 { "up" } else { "down" };
            let button = self.flicks.iter().find(|(to, _)| *to == side).map(|(_, button)| *button);
            let at = ACTIONS.iter().position(|(action, _)| Some(*action) == button);
            let bit = at.and_then(|at| CONSOLE.get(at));
            (self.flicked, self.tapped) = (true, (bit.map_or(0, |bit| 1 << bit), TAPPED));
        }
        let (button, left) = self.tapped;
        self.tapped.1 = left.saturating_sub(1);
        if left > 0 { button } else { 0 }
    }

    pub fn read(&mut self, pads: &[mdhost::Pad]) -> Held {
        let mut pad = merged(pads);
        self.stick_away &= !is_near_middle(pad.right);
        if self.stick_away || self.tabs {
            pad.right = (0.0, 0.0);
        }
        // Also while the rest is ignored, so that a stick held since then does not count as a flick.
        let flick = self.flick(pad.right);
        if self.away {
            self.tapped.1 = 0;
            self.away = pad.with_stick() != 0;
            self.stale = self.away;
            return Held::default();
        }
        let (mut asked, hide_start) = self.system.update(pad.buttons, self.marks);
        let all = pad;
        // Select alone opens the menu, unless the player assigned something else to it.
        if asked == Some(System::Select) {
            asked = (self.map.action(&SELECT.to_string()) == Some("menu")).then_some(System::Menu);
        }
        if pad.down(SELECT) {
            pad.buttons &= !PARTNERS;
        }
        if pad.down(SELECT) && self.marks {
            pad.buttons &= !(1 << MARK);
        }
        if hide_start {
            pad.buttons &= !(1 << START);
        }
        let holds = |action: &str| pad.holds(action, &self.map);
        // Also those that are hidden: a button pressed for a combination with Select is no new press once Select is released.
        let before = std::mem::replace(&mut self.saves, ["save", "load"].map(|action| all.holds(action, &self.map)));
        if self.stale {
            self.tapped.1 = 0;
            self.stale = ACTIONS.iter().any(|(action, _)| holds(action));
            return Held { asked, ..Default::default() };
        }
        for (n, (action, ask)) in [("save", System::SaveState), ("load", System::LoadState)].into_iter().enumerate() {
            if holds(action) && !before[n] {
                asked = Some(ask);
            }
        }
        let held = ACTIONS.iter().zip(CONSOLE).filter(|((action, _), _)| holds(action));
        let console = held.fold(flick, |out, (_, bit)| out | 1 << bit);
        let sticks = (pad.right.into(), pad.left.into());
        Held { console, fast: holds("fast"), rewind: holds("rewind"), asked, right_stick: sticks.0, left_stick: sticks.1 }.and(Held::default())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdprogram::keys::Places;

    fn read(reader: &mut PadReader, held: u32) -> Held {
        reader.read(&[mdhost::Pad { held, ..Default::default() }])
    }

    #[test]
    fn buttons_stand_where_the_hand_expects_them() {
        let mut reader = PadReader::new(Keymap::pad(false, &Places::new()));
        assert_eq!(read(&mut reader, pad::START), Held::default(), "held since before the game");
        read(&mut reader, 0);
        // A, B and C in a row from left to right, as X, A and B on the controller.
        for (button, bit) in [(pad::X, 6), (pad::A, 4), (pad::B, 5), (pad::START, 7), (pad::UP, 0), (pad::RIGHT, 3)] {
            assert_eq!(read(&mut reader, button).console, 1 << bit);
        }
        assert_eq!(read(&mut reader, pad::UP | pad::DOWN).console, 0);
        assert!(read(&mut reader, pad::R1).fast && read(&mut reader, pad::L1).rewind);
        // With Select held the shoulders are not fast forward and rewind.
        read(&mut reader, pad::SELECT);
        let save = read(&mut reader, pad::SELECT | pad::R1);
        assert_eq!(save, Held { asked: Some(System::SaveState), ..Default::default() });
        assert_eq!(read(&mut reader, 0).asked, None);
        read(&mut reader, pad::SELECT);
        assert_eq!(read(&mut reader, 0).asked, Some(System::Menu));
    }

    #[test]
    fn the_left_stick_is_told_with_its_amount_too() {
        let mut reader = PadReader::new(Keymap::pad(false, &Places::new()));
        let mut read = |x| {
            let held = reader.read(&[mdhost::Pad { sticks: [x, 0.0, 0.0, 0.0], ..Default::default() }]);
            (held.console, held.left_stick)
        };
        assert_eq!([read(0.0), read(0.3), read(1.0)], [(0, [0.0; 2]), (0, [0.3, 0.0]), (1 << 3, [1.0, 0.0])]);
    }

    #[test]
    fn a_flick_of_the_right_stick_is_one_tap() {
        let mut reader = PadReader::new(Keymap::pad(false, &Places::new()));
        reader.flicks = &[("left", "X"), ("up", "Y")];
        let mut read = |x, y| reader.read(&[mdhost::Pad { sticks: [0.0, 0.0, x, y], ..Default::default() }]).console;
        assert_eq!([read(-1.0, 0.0), read(-1.0, 0.0)], [0, 0], "held since before the game");
        assert_eq!(read(0.0, 0.0), 0);
        let (x, y) = (1 << 10, 1 << 9);
        assert_eq!([read(-0.9, 0.3), read(-0.4, 0.0), read(-0.9, 0.0), read(0.1, 0.0), read(0.2, -0.8)], [x, x, 0, 0, y]);
    }

    #[test]
    fn what_is_held_as_the_pages_close_asks_for_nothing() {
        for (shoulder, ask) in [(pad::R1, System::SaveState), (pad::L1, System::LoadState)] {
            let both = pad::SELECT | shoulder;
            let mut reader = PadReader::new(Keymap::pad(false, &Places::new()));
            read(&mut reader, 0);
            reader.start_over();
            // The focus goes, frames without a controller are played, and it comes back with both held.
            for held in [both, shoulder, both] {
                assert_eq!(read(&mut reader, held), Held::default());
            }
            reader.start_over();
            read(&mut reader, 0);
            read(&mut reader, 0);
            reader.start_over();
            for held in [both, both, pad::SELECT, both, shoulder, 0] {
                assert_eq!(read(&mut reader, held), Held::default());
            }
            let asked = [pad::SELECT, both, both, pad::SELECT, 0].map(|held| read(&mut reader, held).asked);
            assert_eq!(asked, [None, Some(ask), None, None, None]);
        }
    }

    #[test]
    fn a_button_used_with_select_does_not_save_or_load_again_without_it() {
        let partners = [(pad::R1, "5", System::SaveState), (pad::L1, "4", System::LoadState), (pad::LEFT, "14", System::SlotBack), (pad::RIGHT, "15", System::SlotOn)];
        for (button, code, ask) in partners {
            for (action, own) in [("save", System::SaveState), ("load", System::LoadState)] {
                let mut reader = PadReader::new(Keymap::pad(false, &Places::from([(action.to_string(), vec![code.to_string()])])));
                read(&mut reader, 0);
                let asked = [pad::SELECT, pad::SELECT | button, button, button, 0, button].map(|held| read(&mut reader, held).asked);
                assert_eq!(asked, [None, Some(ask), None, None, None, Some(own)], "{action} on {code}");
            }
        }
    }

    #[test]
    fn after_a_load_the_slot_changes_with_select_still_held() {
        let mut reader = PadReader::new(Keymap::pad(false, &Places::new()));
        read(&mut reader, 0);
        read(&mut reader, pad::SELECT);
        assert_eq!(read(&mut reader, pad::SELECT | pad::L1).asked, Some(System::LoadState));
        reader.await_release();
        let next = pad::SELECT | pad::RIGHT;
        let asked = [pad::SELECT, next, pad::SELECT, next].map(|held| read(&mut reader, held).asked);
        assert_eq!(asked, [None, Some(System::SlotOn), None, Some(System::SlotOn)]);
    }

    #[test]
    fn a_right_stick_pushed_for_the_tabs_does_not_reach_the_game() {
        let mut reader = PadReader::new(Keymap::pad(false, &Places::new()));
        reader.flicks = &[("left", "panelPrev"), ("right", "C")];
        let push = |reader: &mut PadReader, x| {
            let held = reader.read(&[mdhost::Pad { sticks: [0.0, 0.0, x, 0.0], ..Default::default() }]);
            (held.console, held.right_stick[0])
        };
        let (none, shot) = ((0, 0.0), (1 << 5, 1.0));
        push(&mut reader, 0.0);
        assert_eq!([-1.0, 0.0, 1.0].map(|x| push(&mut reader, x)), [(0, -1.0), none, shot]);
        // The pages open and close with the stick held; then the player has it change the tabs, and back.
        reader.start_over();
        assert_eq!([1.0, 0.6, 0.0, 1.0].map(|x| push(&mut reader, x)), [none, none, none, shot]);
        reader.set_tabs(true);
        assert_eq!([1.0, 0.0, 1.0].map(|x| push(&mut reader, x)), [none; 3]);
        reader.set_tabs(false);
        assert_eq!([1.0, 0.0, 1.0].map(|x| push(&mut reader, x)), [none, none, shot]);
    }
}
