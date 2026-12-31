// SPDX-License-Identifier: GPL-3.0-only
//! Which key and which controller button does what: the default layout and the player's own.
//!
//! Keys are named as in web browsers ("KeyZ"), and controller buttons are numbered as in browsers' standard gamepad
//! layout ("5" is the right shoulder), so that layouts stored by older versions stay valid.

use std::collections::{BTreeMap, BTreeSet};

/// The settings that store the two layouts, for all games.
pub const KEPT_KEYS: &str = "sfp.keys";
pub const KEPT_PAD: &str = "sfp.pad";

/// Every action with its label, in the order of the Controls pages: the console's buttons, then the program's actions.
pub const ACTIONS: [(&str, &str); 23] = [
    ("Up", "Up"), ("Down", "Down"), ("Left", "Left"), ("Right", "Right"), ("A", "A"), ("B", "B"), ("C", "C"), ("Start", "Start"),
    ("X", "X"), ("Y", "Y"), ("Z", "Z"), ("Mode", "Mode"),
    ("menu", "Menu"), ("pause", "Pause"), ("fast", "Fast forward"), ("rewind", "Rewind"), ("save", "Save state"), ("load", "Load state"),
    ("fullscreen", "Full screen"), ("companion", "Open/close panels"), ("panelPrev", "Previous tab"), ("panelNext", "Next tab"), ("map", "Map"),
];
/// A click of the right stick.
const R3: &str = "11";
/// How many of them are the console's buttons.
pub const CONSOLE_BUTTONS: usize = 12;

pub type Places = BTreeMap<String, Vec<String>>;
type Row = (&'static str, &'static [&'static str]);

const KEYS: &[Row] = &[
    ("Up", &["ArrowUp"]), ("Down", &["ArrowDown"]), ("Left", &["ArrowLeft"]), ("Right", &["ArrowRight"]),
    ("A", &["KeyZ", "KeyA", "Space"]), ("B", &["KeyX", "KeyS"]), ("C", &["KeyC", "KeyD"]), ("Start", &["Enter"]),
    ("X", &[""]), ("Y", &[""]), ("Z", &[""]), ("Mode", &[""]),
    ("fast", &["Tab"]), ("rewind", &["Backspace"]), ("pause", &["KeyP"]), ("save", &["F5"]), ("load", &["F8"]),
    ("companion", &["KeyM"]), ("map", &[""]), ("panelPrev", &[""]), ("panelNext", &[""]),
];
/// With the six-button pad, the keys A, S and D are X, Y and Z, not a second A, B and C.
const SIX_BUTTON_KEYS: &[Row] = &[
    ("A", &["KeyZ", "", "Space"]), ("B", &["KeyX", ""]), ("C", &["KeyC", ""]), ("X", &["KeyA"]), ("Y", &["KeyS"]), ("Z", &["KeyD"]),
];
const PAD: &[Row] = &[
    ("Up", &["12"]), ("Down", &["13"]), ("Left", &["14"]), ("Right", &["15"]), ("A", &["2"]), ("B", &["0"]), ("C", &["1"]), ("Start", &["9"]),
    ("X", &[""]), ("Y", &[""]), ("Z", &[""]), ("Mode", &[""]),
    ("fast", &["5"]), ("rewind", &["4"]), ("save", &[""]), ("load", &[""]), ("companion", &[""]), ("map", &[""]),
    ("menu", &["8"]), ("pause", &[""]), ("panelPrev", &["6"]), ("panelNext", &["7"]),
];

const RESERVED_KEYS: &[(&str, &str)] = &[
    ("Escape", "it opens the menu (and cancels here)"), ("F11", "it is always full screen"), ("F9", "it opens the panels"),
    ("Delete", "it clears a binding on this page"),
    ("ControlLeft", "reserved by the system"), ("ControlRight", "reserved by the system"),
    ("AltLeft", "reserved by the system and Alt+Enter"), ("AltRight", "reserved by the system and Alt+Enter"),
    ("MetaLeft", "reserved by the system"), ("MetaRight", "reserved by the system"), ("ContextMenu", "reserved by the system"),
    ("PrintScreen", "reserved by the system"), ("CapsLock", "lock keys are not reliable"), ("NumLock", "lock keys are not reliable"),
    ("ScrollLock", "lock keys are not reliable"),
];
const RESERVED_PAD: &[(&str, &str)] = &[("8", "reserved for the menu and save states"), ("16", "it opens the menu")];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Device {
    Keys,
    Pad,
}

/// One layout: the keys or buttons of each action. "" is an empty place.
#[derive(Clone, Debug)]
pub struct Keymap {
    device: Device,
    normal: Places,
    now: Places,
    /// `loaded` is the layout as last loaded, `chosen` the actions that were in it. Those stay the player's choice even
    /// where they equal the default layout, because another game's default may differ.
    loaded: Places,
    chosen: BTreeSet<String>,
}

#[derive(Debug, PartialEq)]
pub enum Bound {
    Unchanged,
    /// The action that had it before, and what that action has now ("" for nothing).
    Done(Option<(String, String)>),
    /// The reason.
    Refused(&'static str),
}

/// The default layout with the rows that a game or a Tweak adds.
fn starting(rows: &[Row], own: &Places) -> Places {
    let mut out: Places = rows.iter().map(|(action, codes)| (action.to_string(), codes.iter().map(|c| c.to_string()).collect())).collect();
    out.extend(own.clone());
    out
}

impl Keymap {
    fn new(device: Device, normal: Places) -> Keymap {
        Keymap { device, now: normal.clone(), loaded: normal.clone(), normal, chosen: BTreeSet::new() }
    }

    pub fn keys(six_button: bool, own: &Places) -> Keymap {
        let rows = [KEYS, if six_button { SIX_BUTTON_KEYS } else { &[] }].concat();
        Keymap::new(Device::Keys, starting(&rows, own))
    }

    /// `a_right`: a pad with A at the right, B below, X above and Y at the left, whose button numbers follow its letters.
    /// The default layout goes by position, so each action stays under the same finger.
    pub fn pad(a_right: bool, own: &Places) -> Keymap {
        let mut normal = starting(PAD, own);
        if a_right {
            for code in normal.values_mut().flatten() {
                let other = match code.as_str() {
                    "0" => "1",
                    "1" => "0",
                    "2" => "3",
                    "3" => "2",
                    _ => continue,
                };
                *code = other.into();
            }
        }
        Keymap::new(Device::Pad, normal)
    }

    /// The same for this device. With one screen R3 opens and closes the panels, also where the game has something else on
    /// it. It is a default like the others: the player's own layout, loaded after this, wins.
    pub fn pad_on(device: crate::settings::Device, own: &Places) -> Keymap {
        let mut map = Keymap::pad(device.a_right, own);
        if !device.second_display {
            map.normal.values_mut().flatten().filter(|code| code.as_str() == R3).for_each(String::clear);
            map.normal.insert("companion".into(), vec![R3.into()]);
            map.reset();
        }
        map
    }

    /// Whether L2 with R2 opens the panels: only while neither has another use, such as a button of the game.
    pub fn triggers_open_panels(&self) -> bool {
        ["6", "7"].iter().all(|code| matches!(self.action(code), None | Some("panelPrev" | "panelNext")))
    }

    fn reserved(&self) -> &'static [(&'static str, &'static str)] {
        if self.device == Device::Keys { RESERVED_KEYS } else { RESERVED_PAD }
    }

    /// Why a key or button cannot be assigned.
    pub fn refusal(&self, code: &str) -> Option<&'static str> {
        if let Some((_, why)) = self.reserved().iter().find(|(c, _)| *c == code) {
            return Some(why);
        }
        let good = match self.device {
            Device::Keys => code.starts_with(|c: char| c.is_ascii_alphabetic()) && code.bytes().all(|b| b.is_ascii_alphanumeric()) && code != "Unidentified",
            Device::Pad => code.parse::<u8>().is_ok_and(|n| n < 32 && n.to_string() == code),
        };
        (!good).then_some("it cannot be used")
    }

    /// An action's places, including the empty ones.
    pub fn places(&self, action: &str) -> &[String] {
        self.now.get(action).map_or(&[], Vec::as_slice)
    }

    pub fn codes<'a>(&'a self, action: &str) -> impl Iterator<Item = &'a str> + use<'a> {
        self.places(action).iter().map(String::as_str).filter(|c| !c.is_empty())
    }

    pub fn action(&self, code: &str) -> Option<&str> {
        self.find(code).map(|(action, _)| action)
    }

    /// The default key or button of an action that has none now, and the action that has it instead.
    pub fn taken(&self, action: &str) -> Option<(&str, &str)> {
        if self.codes(action).next().is_some() {
            return None;
        }
        self.normal.get(action)?.iter().find_map(|code| Some((code.as_str(), self.action(code)?)))
    }

    fn find(&self, code: &str) -> Option<(&str, usize)> {
        let place = |(action, codes): (&'static str, &[String])| codes.iter().position(|c| c == code).map(|n| (action, n));
        ACTIONS.iter().map(|(action, _)| (*action, self.places(action))).find_map(place).filter(|_| !code.is_empty())
    }

    /// Assigns a key or button to a place. If another place had it, the two are swapped, so that no key does two things and
    /// the change is visible to the player.
    pub fn bind(&mut self, action: &str, place: usize, code: &str) -> Bound {
        if place >= self.places(action).len() {
            return Bound::Refused("there is no such place");
        }
        if let Some(why) = self.refusal(code) {
            return Bound::Refused(why);
        }
        let other = self.find(code).map(|(a, n)| (a.to_string(), n));
        if other.as_ref().is_some_and(|(a, n)| a == action && *n == place) {
            return Bound::Unchanged;
        }
        let before = std::mem::replace(&mut self.now.get_mut(action).unwrap()[place], code.into());
        Bound::Done(other.map(|(other, n)| {
            // Select belongs to the menu and is not handed to another action.
            let handed = if self.refusal(&before).is_some() { String::new() } else { before };
            self.now.get_mut(&other).unwrap()[n] = handed.clone();
            (other, handed)
        }))
    }

    /// Empties a place.
    pub fn clear(&mut self, action: &str, place: usize) {
        if let Some(code) = self.now.get_mut(action).and_then(|codes| codes.get_mut(place)) {
            code.clear();
        }
    }

    pub fn reset(&mut self) {
        self.now = self.normal.clone();
        self.loaded = self.normal.clone();
        self.chosen.clear();
    }

    pub fn is_normal(&self) -> bool {
        self.to_keep().is_none()
    }

    /// The player's choices as text to store, or `None` if there are none.
    pub fn to_keep(&self) -> Option<String> {
        let chosen = |action: &str, codes: &Vec<String>| {
            if self.loaded.get(action) != Some(codes) { self.normal.get(action) != Some(codes) } else { self.chosen.contains(action) }
        };
        let out: BTreeMap<_, _> = self.now.iter().filter(|(action, codes)| chosen(action, codes)).collect();
        (!out.is_empty()).then(|| serde_json::to_string(&out).unwrap_or_default())
    }

    /// Loads what `to_keep` returned or an older version stored. Entries that are not understood keep their default.
    pub fn load(&mut self, kept: Option<&str>) {
        self.reset();
        let Some(kept) = kept.and_then(|text| serde_json::from_str::<BTreeMap<String, serde_json::Value>>(text).ok()) else { return };
        for (action, codes) in &mut self.now {
            let Some(given) = kept.get(action).and_then(|v| v.as_array()) else { continue };
            for (n, code) in codes.iter_mut().enumerate() {
                let given = given.get(n).and_then(|v| v.as_str());
                if let Some(given) = given.filter(|g| g.is_empty() || Keymap::new(self.device, Places::new()).refusal(g).is_none()) {
                    *code = given.into();
                    self.chosen.insert(action.clone());
                }
            }
        }
        // The player's choices win over defaults that use the same key.
        let mut taken = BTreeSet::new();
        for theirs in [true, false] {
            for (action, _) in ACTIONS {
                if self.chosen.contains(action) != theirs {
                    continue;
                }
                for code in self.now.get_mut(action).into_iter().flatten() {
                    if !code.is_empty() && !taken.insert(code.clone()) {
                        code.clear();
                    }
                }
            }
        }
        self.loaded = self.now.clone();
    }

    /// Another default layout, for another game or a Tweak, with this layout's player choices.
    pub fn over(&self, mut other: Keymap) -> Keymap {
        other.load(self.to_keep().as_deref());
        other
    }
}

/// The label of a key, as on a keyboard.
pub fn key_name(code: &str) -> String {
    let name = match code {
        "ArrowUp" => "↑",
        "ArrowDown" => "↓",
        "ArrowLeft" => "←",
        "ArrowRight" => "→",
        "Escape" => "Esc",
        "NumpadEnter" => "Num Enter",
        "NumpadAdd" => "Num +",
        "NumpadSubtract" => "Num -",
        "NumpadMultiply" => "Num *",
        "NumpadDivide" => "Num /",
        "NumpadDecimal" => "Num .",
        "ShiftLeft" => "Left Shift",
        "ShiftRight" => "Right Shift",
        "ControlLeft" => "Left Ctrl",
        "ControlRight" => "Right Ctrl",
        "AltLeft" => "Left Alt",
        "AltRight" => "Right Alt",
        "MetaLeft" => "Left Windows",
        "MetaRight" => "Right Windows",
        "Minus" => "-",
        "Equal" => "=",
        "BracketLeft" => "[",
        "BracketRight" => "]",
        "Backslash" | "IntlBackslash" => "\\",
        "Semicolon" => ";",
        "Quote" => "'",
        "Comma" => ",",
        "Period" => ".",
        "Slash" => "/",
        "Backquote" => "`",
        "PageUp" => "Page Up",
        "PageDown" => "Page Down",
        "CapsLock" => "Caps Lock",
        "NumLock" => "Num Lock",
        "ScrollLock" => "Scroll Lock",
        "PrintScreen" => "Print Screen",
        "ContextMenu" => "Menu key",
        _ => match code.strip_prefix("Numpad") {
            Some(digit) => return format!("Num {digit}"),
            None => code.strip_prefix("Key").or(code.strip_prefix("Digit")).unwrap_or(code),
        },
    };
    name.into()
}

/// The label of a controller button, as on most controllers. With `duo_letters`, the one printed on a Retroid Pocket Duo:
/// it sends the codes by position, as an Xbox controller, with A and B, and X and Y, printed the other way round.
// An Xbox controller connected to a Duo is named by the Duo's letters too: Android shows no difference.
pub fn pad_name(code: &str, duo_letters: bool) -> String {
    const NAMES: [&str; 17] = [
        "A", "B", "X", "Y", "L1", "R1", "L2", "R2", "Select", "Start", "L3", "R3", "D-pad up", "D-pad down", "D-pad left", "D-pad right", "Guide",
    ];
    match code.parse::<usize>() {
        Ok(n) => NAMES.get(if duo_letters && n < 4 { n ^ 1 } else { n }).map_or_else(|| format!("Button {n}"), |name| name.to_string()),
        Err(_) => String::new(),
    }
}

pub const SELECT: u32 = 8;
pub const START: u32 = 9;
pub const GUIDE: u32 = 16;
/// How far a stick must be pushed to count as pressed.
const STICK: f32 = 0.5;

/// The state of a controller: a bit for each button, and the sticks from -1 to 1, positive to the right and down.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Pad {
    pub buttons: u32,
    pub left: (f32, f32),
    pub right: (f32, f32),
}

impl Pad {
    pub fn down(&self, button: u32) -> bool {
        self.buttons >> button & 1 != 0
    }

    /// The buttons, with the left stick counted as the D-pad.
    pub fn with_stick(&self) -> u32 {
        let (x, y) = self.left;
        let stick = [y < -STICK, y > STICK, x < -STICK, x > STICK];
        self.buttons | stick.iter().enumerate().map(|(n, &on)| u32::from(on) << (12 + n)).sum::<u32>()
    }

    /// Whether an action is held, by its buttons or, for a direction, by the left stick.
    pub fn holds(&self, action: &str, map: &Keymap) -> bool {
        let (x, y) = self.left;
        let stick = match action {
            "Up" => y < -STICK,
            "Down" => y > STICK,
            "Left" => x < -STICK,
            "Right" => x > STICK,
            _ => false,
        };
        stick || map.codes(action).any(|code| code.parse().is_ok_and(|n| self.down(n)))
    }
}

/// What the player asked for with Select, alone or with another button.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum System {
    /// Select with Start, or Guide.
    Menu,
    /// Select alone, when released: the action it is bound to, by default the menu.
    Select,
    SaveState,
    LoadState,
    SlotBack,
    SlotOn,
    Mark,
}

/// Detects Select with another button, which must be pressed while Select is held.
#[derive(Default)]
pub struct SystemButtons {
    was: u32,
    /// Select was used with another button, so releasing it does nothing.
    used: bool,
    hide_start: bool,
}

impl SystemButtons {
    /// Forgets the buttons that are not among these, as if they had never been held.
    pub fn let_go(&mut self, held: u32) {
        self.was &= held;
    }

    /// Call once per frame. The second value is true if Start must be hidden from the game.
    pub fn update(&mut self, buttons: u32, mark_button: bool) -> (Option<System>, bool) {
        let down = |n: u32| buttons >> n & 1 != 0;
        let fresh = |n: u32| down(n) && self.was >> n & 1 == 0;
        let mut out = fresh(GUIDE).then_some(System::Menu);
        if down(SELECT) {
            let partner = [(5, System::SaveState), (4, System::LoadState), (14, System::SlotBack), (15, System::SlotOn)];
            if down(START) {
                if !self.used {
                    out = Some(System::Menu);
                }
                self.used = true;
                self.hide_start = true;
            } else if let Some((_, asked)) = partner.into_iter().find(|(n, _)| fresh(*n)) {
                out = Some(asked);
                self.used = true;
            } else if mark_button && fresh(3) {
                out = Some(System::Mark);
                self.used = true;
            }
        } else {
            if self.was >> SELECT & 1 != 0 && !self.used {
                out = Some(System::Select);
            }
            self.used = false;
        }
        if !down(START) {
            self.hide_start = false;
        }
        self.was = buttons;
        (out, self.hide_start || down(SELECT))
    }
}

/// Panel left and Panel right act when released, unless both were held together, which opens the panels over the game.
#[derive(Default)]
pub struct PanelButtons {
    was: (bool, bool),
    both: bool,
}

impl PanelButtons {
    /// What is held now does nothing any more, not even when it is released.
    pub fn use_up(&mut self, left: bool, right: bool) {
        (self.was, self.both) = ((left, right), left || right);
    }

    /// Only these are still held. The others were not released by the player.
    pub fn let_go(&mut self, left: bool, right: bool) {
        self.was = (left, right);
        self.both &= left || right;
    }

    /// -1 for left, 1 for right, else 0.
    pub fn update(&mut self, left: bool, right: bool) -> i32 {
        self.both |= left && right;
        let step = if self.both { 0 } else { i32::from(self.was.1 && !right) - i32::from(self.was.0 && !left) };
        self.both &= left || right;
        self.was = (left, right);
        step
    }
}

/// What a press does in the menu. These buttons are fixed, so that any change to the game's layout can be undone.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Nav {
    Up,
    Down,
    Left,
    Right,
    Choose,
    Back,
    Close,
    Clear,
    PreviousTab,
    NextTab,
}

const NAV: [(u32, Nav); 10] = [
    (12, Nav::Up), (13, Nav::Down), (14, Nav::Left), (15, Nav::Right), (0, Nav::Choose), (1, Nav::Back),
    (START, Nav::Close), (3, Nav::Clear), (4, Nav::PreviousTab), (5, Nav::NextTab),
];
const DIRECTIONS: u32 = 0b1111 << 12;
const FIRST_REPEAT_MS: u64 = 380;
const NEXT_REPEAT_MS: u64 = 110;

/// Presses in the menu. A held direction repeats; the other buttons count once.
#[derive(Default)]
pub struct Navigator {
    was: u32,
    ignored: u32,
    next_at: u64,
}

impl Navigator {
    /// Ignores what is held now until it is released, so that the press that opened the menu does nothing in it.
    pub fn reset(&mut self, pad: &Pad) {
        self.was = pad.with_stick();
        self.ignored = self.was;
    }

    pub fn update(&mut self, pad: &Pad, now_ms: u64) -> Vec<Nav> {
        let bits = pad.with_stick();
        self.ignored &= bits;
        let bits = bits & !self.ignored;
        let mut fire = bits & !self.was;
        if fire & DIRECTIONS != 0 {
            self.next_at = now_ms + FIRST_REPEAT_MS;
        } else if bits & DIRECTIONS != 0 && now_ms >= self.next_at {
            fire |= bits & DIRECTIONS;
            self.next_at = now_ms + NEXT_REPEAT_MS;
        }
        self.was = bits;
        NAV.iter().filter(|(n, _)| fire >> n & 1 != 0).map(|(_, nav)| *nav).collect()
    }
}
