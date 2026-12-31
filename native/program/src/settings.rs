// SPDX-License-Identifier: GPL-3.0-only
//! Every setting: its name, menu page, choices and default. `SETTINGS.txt` documents the same list.
//!
//! Values are stored as text in one file, under the names older versions use, so that a player's choices stay. A value
//! that is not among the choices counts as unset but is not removed, because another version may know it.

use crate::rom::Facts;
use crate::store::{Store, Trouble};
use std::collections::{BTreeMap, BTreeSet};

pub const FILE: &str = "settings.json";
/// Holds the time played, which is stored with the saves.
pub const RECORDS: &str = "records.json";
pub const TIME_PLAYED: &str = "psc.timePlayed";
const PLAYED_AT: &str = "psc.playedAt";

/// The menu pages that hold settings.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Page {
    Game,
    Speed,
    AllStates,
    Autosave,
    Display,
    SecondScreen,
    SingleScreen,
    Layout,
    Controls,
    Advanced,
    TestReport,
    Tweaks,
}

impl Page {
    /// The path to the page, as the player reads it.
    pub fn path(self) -> &'static str {
        match self {
            Page::Game => "Game",
            Page::Speed => "Game > Speed and rewind",
            Page::AllStates => "Game > All states",
            Page::Autosave => "Game > All states > Autosave",
            Page::Display => "Display",
            Page::SecondScreen => "Display > Second screen",
            Page::SingleScreen => "Display > Single screen",
            Page::Layout => "Display > Layout",
            Page::Controls => "Controls",
            Page::Advanced => "Advanced",
            Page::TestReport => "Advanced > Test report",
            Page::Tweaks => "Game > Tweaks",
        }
    }
}

/// The condition for a row to be shown.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum When {
    Always,
    /// The game has a widescreen picture.
    Wide,
    /// The game draws its status and speech itself in widescreen.
    OwnSizes,
    /// The widescreen picture can hide unexplored land.
    Unexplored,
    /// The game's status panel can go to the right edge.
    PanelAtRight,
    /// The game's status bars can go to the edges.
    MovesPanels,
    WorldMap,
    /// The game can tell when its title screen is ready.
    TitleReady,
    /// The game can detect danger. The label and the hint come from the game.
    SlowDown,
    /// The game's menus can be tapped or typed in. The label and the hint come from the game.
    MenuInput,
    /// The game lets the player choose between its own use of the right stick and the tabs.
    RightStick,
    /// A name can be typed.
    Typing,
    /// The device has a touch screen.
    Touch,
    Android,
    /// The companion has panels for this game.
    Panels,
    /// The companion has a dashboard to show beside the picture.
    Dashboard,
    TallTable,
}

pub type Choice = (&'static str, &'static str);

pub struct Setting {
    /// The name used in the program.
    pub key: &'static str,
    /// The storage key, if it is not `key`. "sfp." is added in front unless it begins with "psc."; `*` is the game's id.
    kept: &'static str,
    pub label: &'static str,
    pub page: Page,
    /// The heading above this row, if the row is the first of its group.
    pub group: Option<&'static str>,
    pub choices: &'static [Choice],
    pub(crate) normal: &'static str,
    /// Stored for each game instead of once for all.
    pub per_game: bool,
    /// Shown at the end of its page, under the game's name.
    pub under_game: bool,
    pub when: When,
    /// `{rewind}`, `{fast}` and `{panels}` are replaced by the player's own key or button.
    pub hint: &'static str,
}

const OFF_ON: &[Choice] = &[("off", "Off"), ("on", "On")];
const ZOOM: &[Choice] = &[
    ("0", "Auto"), ("1", "1x"), ("2", "2x"), ("3", "3x"), ("4", "4x"), ("5", "5x"), ("6", "6x"),
    ("7", "7x"), ("8", "8x"), ("9", "9x"), ("10", "10x"), ("11", "11x"), ("12", "12x"),
];
const SLOTS: &[Choice] = &[
    ("0", "0"), ("1", "1"), ("2", "2"), ("3", "3"), ("4", "4"), ("5", "5"),
    ("6", "6"), ("7", "7"), ("8", "8"), ("9", "9"), ("10", "10"), ("11", "11"),
];
const HINGE: &[Choice] = &[
    ("0", "None"), ("4", "4 lines"), ("8", "8 lines"), ("12", "12 lines"), ("16", "16 lines"), ("20", "20 lines"),
    ("24", "24 lines"), ("28", "28 lines"), ("32", "32 lines"), ("36", "36 lines"), ("40", "40 lines"), ("44", "44 lines"),
    ("48", "48 lines"), ("52", "52 lines"), ("56", "56 lines"), ("60", "60 lines"), ("64", "64 lines"),
];

const ROW: Setting = Setting {
    key: "", kept: "", label: "", page: Page::Game, group: None, choices: OFF_ON, normal: "off",
    per_game: false, under_game: false, when: When::Always, hint: "",
};

/// In the order of the menu.
pub const ALL: &[Setting] = &[
    Setting { key: "slot", label: "State slot", choices: SLOTS, normal: "0", per_game: true, group: Some("Save states"),
        hint: "Slot for saving and loading.", ..ROW },
    Setting { key: "volume", label: "Volume", group: Some("Play"), normal: "0.5",
        choices: &[("0", "Off"), ("0.25", "Quiet"), ("0.5", "Normal"), ("1", "Loud")],
        hint: "The game's music and effects.", ..ROW },
    Setting { key: "slowdown", normal: "on", per_game: true, under_game: true, when: When::SlowDown, ..ROW },

    Setting { key: "exitsave", label: "Auto save state on exit", page: Page::AllStates, group: Some("Leaving and coming back"),
        hint: "Save on exit without using a slot.", ..ROW },
    Setting { key: "exitload", label: "Auto load state on start", page: Page::AllStates,
        hint: "Resume where you left off.", ..ROW },
    Setting { key: "autosave", label: "How often", page: Page::Autosave, normal: "5",
        choices: &[("0", "Off"), ("1", "Every minute"), ("5", "Every 5 minutes"), ("10", "Every 10 minutes")],
        hint: "Keeps the last 3 autosaves separate from your slots and in-game saves.", ..ROW },

    Setting { key: "rewind", label: "Rewind", page: Page::Speed, normal: "0.5",
        choices: &[("0", "Off"), ("0.25", "15 seconds"), ("0.5", "30 seconds"), ("1", "1 minute"), ("2", "2 minutes"), ("5", "5 minutes")],
        hint: "Hold {rewind} to rewind. Release to resume.", ..ROW },
    Setting { key: "gameSpeed", label: "Game speed", page: Page::Speed, normal: "1",
        choices: &[("0.5", "50%"), ("0.75", "75%"), ("1", "100%"), ("1.25", "125%"), ("1.5", "150%"), ("2", "200%")],
        hint: "100% is normal speed. Other speeds mute sound.", ..ROW },
    Setting { key: "fastButton", label: "Fast forward mode", page: Page::Speed, normal: "hold", per_game: true,
        choices: &[("hold", "Hold"), ("steps", "Steps")],
        hint: "Hold {fast} to speed up. In Steps, tap for 2x, 4x, 8x, 16x or normal. Hold to reset speed.", ..ROW },
    Setting { key: "fastSpeed", label: "Fast forward speed", page: Page::Speed, normal: "8",
        choices: &[("2", "2x"), ("4", "4x"), ("8", "8x"), ("16", "16x")],
        hint: "Hold mode only. Mutes sound.", ..ROW },
    Setting { key: "skipOpening", label: "Skip the opening", page: Page::Speed, per_game: true, when: When::TitleReady,
        hint: "Fast-forward to the title screen.", ..ROW },

    Setting { key: "view", label: "View", page: Page::Display, group: Some("How much you see"), normal: "fill", per_game: true,
        choices: &[("fill", "Fill"), ("original", "Original")], when: When::Wide,
        hint: "Fill shows more of the map and keeps menus centred. Original shows the console view.", ..ROW },
    Setting { key: "zoom", label: "Zoom", page: Page::Display, normal: "0", per_game: true, choices: ZOOM, when: When::Wide,
        hint: "Zoom out to see more.", ..ROW },
    Setting { key: "hudZoom", label: "Status and speech size", page: Page::Display, normal: "0", per_game: true, choices: ZOOM, when: When::OwnSizes,
        hint: "With Fill and At the edges, set one size for health, money and speech without changing Zoom. Auto goes one step above Auto zoom if it fits.", ..ROW },
    // The menu shows Second screen, Single screen and Layout here, under "Screens and panels", then Full screen under "Picture".
    Setting { key: "scaling", label: "Scaling", page: Page::Display, normal: "fit", choices: &[("fit", "Fit"), ("whole", "Whole pixels")],
        hint: "Fit keeps the image shape. Whole pixels give sharper edges but may leave a border.", ..ROW },
    Setting { key: "shape", label: "Pixel shape", page: Page::Display, normal: "tv", choices: &[("tv", "As on a TV"), ("square", "Square pixels")],
        hint: "TV keeps circles round. Square pixels look sharper but can stretch the image.", ..ROW },
    Setting { key: "filter", label: "Filter", page: Page::Display, normal: "sharp",
        choices: &[("sharp", "Sharp"), ("sharp-bilinear", "Sharp bilinear"), ("bilinear", "Bilinear"), ("scale2x", "Scale2x"), ("xbr", "xBR")], ..ROW },
    Setting { key: "effect", label: "Screen effect", page: Page::Display, normal: "none",
        choices: &[("none", "None"), ("scanlines", "Scanlines"), ("crt", "CRT")], ..ROW },
    Setting { key: "strength", label: "Effect strength", page: Page::Display, normal: "light", choices: &[("light", "Light"), ("strong", "Strong")],
        hint: "Strong makes the gaps between lines darker.", ..ROW },
    Setting { key: "sprites", label: "Sprite flicker", page: Page::Display, normal: "console", per_game: true,
        choices: &[("console", "As the console"), ("all", "Show all")],
        hint: "Show all can reduce flicker in crowded scenes.", ..ROW },
    Setting { key: "evenScroll", label: "Even scrolling", page: Page::Display,
        hint: "Smooths scrolling at 60 Hz and 100% speed. Game speed and sound stay the same.", ..ROW },
    Setting { key: "messages", label: "On-screen messages", page: Page::Display, normal: "all",
        choices: &[("all", "All"), ("problems", "Only problems and answers")],
        hint: "Hide routine messages like Autosaved. Problems always appear.", ..ROW },
    Setting { key: "unexplored", label: "Unexplored areas", page: Page::Display, normal: "on", per_game: true, under_game: true,
        choices: &[("on", "Shown"), ("off", "Hidden")], when: When::Unexplored,
        hint: "Hidden keeps unseen areas black. Shown reveals the surrounding map.", ..ROW },
    Setting { key: "panelright", label: "Status bars", page: Page::Display, per_game: true, under_game: true,
        choices: &[("off", "In the middle"), ("on", "At the right edge")], when: When::PanelAtRight,
        hint: "Move the bars right to see more map.", ..ROW },
    Setting { key: "worldZoom", label: "Auto zoom on world map", page: Page::Display, per_game: true, under_game: true, when: When::WorldMap,
        hint: "Switch zoom levels on the world map.", ..ROW },
    Setting { key: "worldZoomLevel", label: "World map zoom", page: Page::Display, normal: "3", per_game: true, under_game: true,
        choices: ZOOM.split_at(1).1, when: When::WorldMap,
        hint: "Applies only to the world map.", ..ROW },
    Setting { key: "panels", label: "Status bars", page: Page::Display, normal: "edges", under_game: true,
        choices: &[("edges", "At the edges"), ("middle", "In the middle")], when: When::MovesPanels,
        hint: "Position bars and boxes in widescreen.", ..ROW },
    Setting { key: "margin", kept: "psc.margin", label: "Dashboard beside the picture", page: Page::Display, normal: "on", under_game: true,
        when: When::Dashboard, hint: "On one screen, show available game details if there's room on the left.", ..ROW },
    Setting { key: "refreshRate", label: "Screen refresh", page: Page::Display, normal: "60", under_game: true,
        choices: &[("60", "60 Hz"), ("device", "Device default")], when: When::Android,
        hint: "Ask for 60 Hz or let your device choose. Game speed stays the same.", ..ROW },
    Setting { key: "screenSleep", label: "Screen sleep", page: Page::Display, normal: "auto", under_game: true,
        choices: &[("auto", "Auto"), ("device", "Device setting"), ("1", "1 minute"), ("3", "3 minutes"), ("5", "5 minutes"),
            ("10", "10 minutes"), ("15", "15 minutes"), ("30", "30 minutes"), ("never", "Never")], when: When::Android,
        hint: "Delay sleep after your last input. Auto adds 10 minutes during play only. Device setting adds none. Never keeps the screen on while the app is in front.", ..ROW },

    // The row Panels sets this together with the layout: see `Settings::panels_place`.
    Setting { key: "secondScreen", label: "Second screen", page: Page::SecondScreen, choices: &[("auto", "Auto"), ("off", "Off")], when: When::Android,
        hint: "Auto shows panels, saves and Tweaks on the second screen. Turning that screen off pauses its updates.", ..ROW },
    Setting { key: "tall", kept: "tall.*", label: "Table", page: Page::SecondScreen, normal: "whole", under_game: true,
        choices: &[("whole", "Whole table"), ("wide", "Full width"), ("one", "One screen")], when: When::TallTable,
        hint: "Whole table spans both screens. Full width follows the ball. One screen restores the original view.", ..ROW },
    Setting { key: "tallGap", kept: "tall.*.gap", label: "Table behind the hinge", page: Page::SecondScreen, normal: "0", under_game: true,
        choices: HINGE, when: When::TallTable,
        hint: "Increase until walls line up across the hinge. An arrow tracks the hidden ball.", ..ROW },
    Setting { key: "tallSize", kept: "tall.*.size", label: "Lower half's size", page: Page::SecondScreen, normal: "0", under_game: true,
        choices: &[("-15", "-15%"), ("-10", "-10%"), ("-5", "-5%"), ("0", "Measured"), ("5", "+5%"), ("10", "+10%"), ("15", "+15%")], when: When::TallTable,
        hint: "Match the table width on both screens.", ..ROW },

    Setting { key: "overPause", kept: "psc.over.pause", label: "Pause while panels are open", page: Page::SingleScreen, normal: "pause",
        choices: &[("pause", "On"), ("run", "Off")], hint: "Pause the game while panels are open ({panels}).", ..ROW },
    Setting { key: "overTabs", kept: "psc.over.tabs", label: "Panel shortcuts", page: Page::SingleScreen,
        choices: &[("on", "Squares"), ("off", "One button"), ("hidden", "Hidden")], when: When::Panels,
        hint: "Squares give each panel a button if space allows. {panels} works even when shortcuts are hidden.", ..ROW },

    Setting { key: "touch", label: "Touch buttons", page: Page::Controls, normal: "auto", choices: &[("auto", "Auto"), ("on", "On"), ("off", "Off")], when: When::Touch,
        hint: "Auto hides buttons on Flip 2 and Duo. Elsewhere, a controller hides them and a tap shows them. Applies to all games.", ..ROW },
    Setting { key: "typebar", label: "Type a name", page: Page::Controls, normal: "on", when: When::Typing,
        hint: "Select the name box to type. Done enters the name.", ..ROW },
    Setting { key: "menuinput", page: Page::Controls, per_game: true, under_game: true, when: When::MenuInput, ..ROW },
    Setting { key: "rightStick", label: "Right stick", page: Page::Controls, normal: "tabs", per_game: true, under_game: true,
        choices: &[("tabs", "Tabs"), ("aim", "Aim")], when: When::RightStick,
        hint: "Choose whether left and right switch tabs or fire.", ..ROW },

    Setting { key: "console", label: "Console region", page: Page::Advanced, group: Some("Console"), normal: "auto",
        choices: &[("auto", "Auto"), ("60", "60 Hz"), ("50", "50 Hz"), ("japan", "Japan")],
        hint: "Auto uses 50 Hz for Europe and 60 Hz elsewhere. Changing region resets the game.", ..ROW },
    Setting { key: "cpuSpeed", label: "Processor speed", page: Page::Advanced, normal: "1",
        choices: &[("1", "100%"), ("1.5", "150%"), ("2", "200%")],
        hint: "Increase to reduce slowdown. 100% is the original speed.", ..ROW },
    Setting { key: "log", label: "Log", page: Page::Advanced, group: Some("Diagnostics"), hint: "Show inputs and errors at the bottom.", ..ROW },
    Setting { key: "input", label: "Input display", page: Page::Advanced, hint: "Show button presses and controller name.", ..ROW },
    Setting { key: "fps", label: "Frame rate", page: Page::Advanced,
        hint: "Show frame rates, frame time and image size.", ..ROW },
    Setting { key: "gpu", label: "Widescreen on GPU", page: Page::Advanced, normal: "on", when: When::Wide,
        hint: "Speeds up Fill at 1x zoom. Turn off if edges look wrong.", ..ROW },
    Setting { key: "markbutton", label: "Mark button", page: Page::TestReport,
        hint: "Tap Mark or press Select + Y during play.", ..ROW },
    Setting { key: "secondScreenWay", label: "Second screen way", page: Page::Advanced, normal: "presentation",
        choices: &[("presentation", "Presentation"), ("activity", "Activity")], when: When::Android,
        hint: "Presentation keeps controller focus on the game. Android may switch to Activity if needed.", ..ROW },
    Setting { key: "secondScreenEdgeCheck", label: "Second screen edge check", page: Page::Advanced, when: When::Android,
        hint: "Colour each layer to spot gaps at the edges.", ..ROW },
];

/// A row that a single game adds.
#[derive(Clone, Debug, PartialEq)]
pub struct OwnSetting {
    /// The full stored name.
    pub kept: String,
    pub label: String,
    pub choices: Vec<(String, String)>,
    pub normal: String,
    pub hint: String,
}

/// What a game says about its settings.
#[derive(Clone, Debug, Default)]
pub struct GameTraits {
    pub id: String,
    /// The first game the app supported. Its settings are stored without a game's id.
    pub first: bool,
    pub wide: bool,
    /// Fast forward mode defaults to Steps.
    pub speed_steps: bool,
    /// Tapping the game's menus defaults to on: `taps` always, `taps_with_touch` on a device used mainly by touch.
    pub taps: bool,
    pub taps_with_touch: bool,
    pub unexplored_hidden: bool,
    pub panel_at_right: bool,
    /// The game has a small button for each panel over a single screen.
    pub squares: bool,
    /// The game's own default values.
    pub defaults: Vec<(String, String)>,
}

/// Its settings are stored without a game's id.
const FIRST_GAME: &str = "phantasy-star-4";

impl GameTraits {
    /// `extras` and `version` are those of the copy.
    pub fn of(facts: &Facts, extras: bool, version: &str) -> GameTraits {
        let (game, listed) = (facts.game, facts.listed);
        GameTraits {
            id: game.id.into(),
            first: game.id == FIRST_GAME,
            wide: facts.wide(extras, version),
            speed_steps: game.speed_steps,
            taps: listed.typing,
            taps_with_touch: listed.taps,
            squares: listed.squares,
            defaults: game.settings.0.iter().map(|(key, value)| (key.to_string(), value.to_string())).collect(),
            ..GameTraits::default()
        }
    }

    /// The game has the setting Right stick. It says so by a starting value for it in `facts::Game::settings`.
    pub fn chooses_right_stick(&self) -> bool {
        self.defaults.iter().any(|(key, _)| key == "rightStick")
    }
}

/// The properties of the device that affect default values.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Device {
    /// Android or the Steam Deck.
    pub handheld: bool,
    pub touch_first: bool,
    /// Its button A is the right one, and B the one below.
    pub a_right: bool,
    /// A second display was connected when the program started.
    pub second_display: bool,
}

#[derive(Default)]
pub struct Settings {
    values: BTreeMap<String, String>,
    /// The player's own default values (`portable`).
    starting: BTreeMap<String, String>,
    dirty: bool,
    records_dirty: bool,
    /// Files that could not be read, and whether they are damaged. They are never overwritten.
    locked: BTreeMap<&'static str, bool>,
}

pub fn setting(key: &str) -> &'static Setting {
    ALL.iter().find(|s| s.key == key).unwrap_or_else(|| panic!("no setting {key}"))
}

fn has(choices: &[Choice], value: &str) -> bool {
    choices.iter().any(|(v, _)| *v == value)
}

impl Settings {
    /// Reads both files. The second value lists the files that could not be read, so that the player is told once.
    pub fn load(store: &Store) -> (Settings, Vec<(&'static str, Trouble)>) {
        let mut settings = Settings::default();
        let mut troubles = Vec::new();
        for file in [FILE, RECORDS] {
            let read = store.get(file).and_then(|kept| match kept {
                None => Ok(BTreeMap::new()),
                Some(kept) => serde_json::from_slice(&kept.bytes).map_err(|_| Trouble::Damaged),
            });
            match read {
                Ok(values) => settings.values.extend(values),
                Err(trouble) => {
                    settings.locked.insert(file, matches!(trouble, Trouble::Damaged));
                    troubles.push((file, trouble));
                }
            }
        }
        (settings, troubles)
    }

    /// The files to write, if anything changed since the last call.
    pub fn to_write(&mut self) -> Vec<(&'static str, Vec<u8>)> {
        let mut out = Vec::new();
        for (file, dirty) in [(FILE, &mut self.dirty), (RECORDS, &mut self.records_dirty)] {
            if std::mem::take(dirty) && !self.locked.contains_key(file) {
                let part: BTreeMap<_, _> = self.values.iter().filter(|(key, _)| file_of(key) == file).collect();
                out.push((file, serde_json::to_vec_pretty(&part).unwrap_or_default()));
            }
        }
        out
    }

    /// A value by its full stored name.
    pub fn raw(&self, kept: &str) -> Option<&str> {
        self.values.get(kept).map(String::as_str)
    }

    pub fn set_raw(&mut self, kept: &str, value: Option<&str>) {
        if self.raw(kept) == value {
            return;
        }
        match value {
            Some(value) => self.values.insert(kept.into(), value.into()),
            None => self.values.remove(kept),
        };
        *(if kept == TIME_PLAYED { &mut self.records_dirty } else { &mut self.dirty }) = true;
    }

    /// Default values that apply where the player has chosen nothing.
    pub fn start_with(&mut self, starting: BTreeMap<String, String>) {
        self.starting = starting;
    }

    /// All stored values, for a backup.
    pub fn all(&self) -> &BTreeMap<String, String> {
        &self.values
    }

    /// The name under which a setting is stored for this game.
    pub fn kept_as(setting: &Setting, game: &GameTraits) -> String {
        match setting.kept {
            "" if setting.per_game => format!("sfp.{}{}", prefix(game), setting.key),
            "" => format!("sfp.{}", setting.key),
            kept if kept.starts_with("psc.") => kept.into(),
            kept => format!("sfp.{}", kept.replace('*', &game.id)),
        }
    }

    pub fn get(&self, key: &str, game: &GameTraits, device: Device) -> String {
        let setting = setting(key);
        if key == "view" && !game.wide {
            return "original".into();
        }
        let kept = Self::kept_as(setting, game);
        let mut chosen = self.raw(&kept).or(self.starting.get(&kept).map(String::as_str));
        match key {
            // Older versions stored one zoom for all games.
            "zoom" => chosen = chosen.or(self.raw("sfp.zoom")),
            // No longer offered: use the longest that is.
            "rewind" if chosen == Some("15") => chosen = Some("5"),
            _ => {}
        }
        let own = || game.defaults.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str());
        let normal = || match key {
            "fastButton" if game.speed_steps => "steps",
            "menuinput" if game.taps || (game.taps_with_touch && device.touch_first) => "on",
            "unexplored" if game.unexplored_hidden => "off",
            "panelright" if game.panel_at_right => "on",
            "shape" if device.handheld => "square",
            "filter" if self.get("shape", game, device) == "tv" => "sharp-bilinear",
            "secondScreen" if device.second_display => "auto",
            "tall" if !device.second_display => "one",
            // Only where the panels have no screen of their own.
            "overTabs" if game.squares && !(device.second_display && self.get("secondScreen", game, device) == "auto") => "on",
            _ => setting.normal,
        };
        match chosen {
            Some(value) if has(setting.choices, value) => value.into(),
            Some(_) => normal().into(),
            None => own().unwrap_or_else(normal).into(),
        }
    }

    /// False if the value is not a choice of this setting.
    pub fn set(&mut self, key: &str, value: &str, game: &GameTraits) -> bool {
        let setting = setting(key);
        let known = has(setting.choices, value);
        if known {
            self.set_raw(&Self::kept_as(setting, game), Some(value));
        }
        known
    }

    pub fn get_own(&self, own: &OwnSetting) -> String {
        let chosen = self.raw(&own.kept).filter(|value| own.choices.iter().any(|(v, _)| v == value));
        chosen.unwrap_or(&own.normal).into()
    }

    pub fn set_own(&mut self, own: &OwnSetting, value: &str) {
        if own.choices.iter().any(|(v, _)| v == value) {
            self.set_raw(&own.kept, Some(value));
        }
    }

    /// On the first start, stores the defaults that depend on the screens present, so that they do not change when a screen
    /// is added or removed. Never replaces a choice.
    pub fn first_start(&mut self, device: Device, android: bool) {
        let game = GameTraits { squares: true, ..Default::default() };
        for key in ["secondScreen", "overTabs"] {
            let kept = Self::kept_as(setting(key), &game);
            if self.raw(&kept).is_none() && (android || key != "secondScreen") {
                let value = self.get(key, &game, device);
                self.set_raw(&kept, Some(&value));
            }
        }
    }

    /// Time played, in seconds, by game.
    pub fn time_played(&self) -> BTreeMap<String, f64> {
        self.table(TIME_PLAYED)
    }

    /// When each game was last played, in milliseconds since 1970.
    pub fn played_at(&self) -> BTreeMap<String, f64> {
        self.table(PLAYED_AT)
    }

    fn table(&self, kept: &str) -> BTreeMap<String, f64> {
        self.raw(kept).and_then(|text| serde_json::from_str(text).ok()).unwrap_or_default()
    }

    fn set_table(&mut self, kept: &str, table: &BTreeMap<String, f64>) {
        let text = serde_json::to_string(table).unwrap_or_default();
        self.set_raw(kept, Some(&text));
    }

    pub fn add_played(&mut self, game: &str, seconds: f64) {
        let mut time = self.time_played();
        *time.entry(game.into()).or_default() += seconds;
        self.set_table(TIME_PLAYED, &time);
    }

    /// Records that the game was started, now the one played last.
    pub fn started(&mut self, game: &str, now: u64) {
        let mut at = self.played_at();
        at.insert(game.into(), now as f64);
        self.set_table(PLAYED_AT, &at);
        self.set_raw("psc.lastGame", Some(game));
    }

    /// Takes over what the player chose while the program did not know this cartridge, stored under its checksum id `old`,
    /// where nothing is stored for `game` yet. Only the settings that every game has. The old ones stay for older versions.
    /// Nothing if the game was played here before or has `other_states`: another copy was known already, and its slot is the
    /// default if none is stored.
    pub fn become_known(&mut self, old: &str, game: &str, other_states: impl FnOnce() -> bool) {
        if self.played_at().contains_key(game) || self.time_played().contains_key(game) || other_states() {
            return;
        }
        let traits = |id: &str| GameTraits { id: id.into(), first: id == FIRST_GAME, ..Default::default() };
        let (old, game) = (traits(old), traits(game));
        for setting in ALL.iter().filter(|s| s.per_game && s.when == When::Always) {
            let chosen = self.raw(&Self::kept_as(setting, &old)).filter(|value| has(setting.choices, value)).map(String::from);
            let kept = Self::kept_as(setting, &game);
            if chosen.is_some() && self.raw(&kept).is_none() {
                self.set_raw(&kept, chosen.as_deref());
            }
        }
    }

    /// Takes over the settings that older versions stored on this device. A choice already made here is newer and stays.
    pub fn bring(&mut self, from: &BTreeMap<String, String>) {
        let new = from.iter().filter(|(key, _)| [TIME_PLAYED, PLAYED_AT].contains(&key.as_str()) || self.raw(key).is_none());
        self.take_in(&new.map(|(key, value)| (key.clone(), value.clone())).collect());
        // The new values replace a damaged file, which the store puts aside.
        let there: BTreeSet<_> = self.values.keys().map(|key| file_of(key)).collect();
        self.locked.retain(|file, damaged| !(*damaged && there.contains(file)));
    }

    /// True for a file that could not be read and is not written.
    pub fn locked(&self, file: &str) -> bool {
        self.locked.contains_key(file)
    }

    /// Takes settings from a backup. The time played and the time of the last play never decrease.
    pub fn take_in(&mut self, from: &BTreeMap<String, String>) {
        for (key, value) in from.iter().filter(|(key, _)| key.starts_with("sfp.") || key.starts_with("psc.")) {
            if key == TIME_PLAYED || key == PLAYED_AT {
                let mut table = self.table(key);
                for (game, theirs) in serde_json::from_str::<BTreeMap<String, f64>>(value).unwrap_or_default() {
                    let ours = table.entry(game).or_default();
                    *ours = ours.max(theirs);
                }
                self.set_table(key, &table);
            } else {
                self.set_raw(key, Some(value));
            }
        }
    }
}

fn file_of(kept: &str) -> &'static str {
    if kept == TIME_PLAYED { RECORDS } else { FILE }
}

fn prefix(game: &GameTraits) -> String {
    if game.first { String::new() } else { format!("{}.", game.id) }
}

/// The name under which a game's Tweak is stored.
pub fn tweak_kept_as(id: &str, game: &GameTraits) -> String {
    format!("sfp.{}house.{id}", prefix(game))
}

/// The shape of a screen. Layouts are stored for each.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    Handheld,
    Monitor,
    Ultrawide,
}

impl Shape {
    fn name(self) -> &'static str {
        match self {
            Shape::Handheld => "handheld",
            Shape::Monitor => "monitor",
            Shape::Ultrawide => "ultrawide",
        }
    }
}

/// The stored names of the rows on Display > Layout.
pub struct LayoutKeys {
    /// "hidden" Game alone (the default), "beside" Quarter column, "third" Third column, "window" In its own window.
    pub layout: String,
    /// The panel in each place, or "cycle", separated by commas.
    pub places: String,
    /// "right" (the default) or "left".
    pub side: String,
    /// Panel text size: "small", "normal" (the default) or "large"; for every game.
    pub letters: String,
}

impl LayoutKeys {
    pub fn of(game: &str, shape: Shape) -> LayoutKeys {
        let shape = shape.name();
        LayoutKeys {
            layout: format!("psc.layout.{game}.{shape}"),
            places: format!("psc.places.{game}.{shape}"),
            side: format!("psc.side.{game}.{shape}"),
            letters: format!("psc.letters.{shape}"),
        }
    }
}

impl Settings {
    /// The layout of a game on a screen: "hidden", "beside", "third" or "window".
    pub fn layout(&self, game: &str, shape: Shape) -> &str {
        let kept = self.raw(&LayoutKeys::of(game, shape).layout);
        // Older versions stored one layout for all games, when only handhelds had one.
        let kept = kept.or_else(|| self.raw("sfp.companion").filter(|_| shape == Shape::Handheld));
        kept.filter(|v| ["beside", "third", "window"].contains(v)).unwrap_or("hidden")
    }

    /// The row Panels of Display > Second screen: "second" for On the second screen, else as `layout`.
    pub fn panels_place(&self, game: &GameTraits, shape: Shape, device: Device, android: bool) -> String {
        if android && self.get("secondScreen", game, device) == "auto" { "second".into() } else { self.layout(&game.id, shape).into() }
    }

    pub fn set_panels_place(&mut self, place: &str, game: &GameTraits, shape: Shape, android: bool) {
        if android {
            self.set("secondScreen", if place == "second" { "auto" } else { "off" }, game);
        }
        let layout = if place == "second" { "hidden" } else { place };
        self.set_raw(&LayoutKeys::of(&game.id, shape).layout, Some(layout));
    }
}
