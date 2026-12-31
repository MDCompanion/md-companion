// SPDX-License-Identifier: GPL-3.0-only
//! The program as the menus see it: its state, and what the player chose.

use mdprogram::keys::Keymap;
use mdprogram::saves::{Place, Saves, Undo};
use mdprogram::settings::{self, GameTraits, OwnSetting, Settings, Shape, When};
use mdprogram::tweaks::Tweak;

/// The program behind the menus. It keeps `Facts` up to date, and the menus read them whenever they draw. The menus write
/// the player's choices to the settings and button layouts themselves, and then call `chosen` so that the program applies
/// them.
pub trait Program {
    fn facts(&self) -> &Facts;
    fn settings(&self) -> &Settings;
    fn settings_mut(&mut self) -> &mut Settings;
    /// The layout of the keys, and that of the controller's buttons.
    fn maps(&self) -> (&Keymap, &Keymap);
    fn maps_mut(&mut self) -> (&mut Keymap, &mut Keymap);
    /// Milliseconds since 1970.
    fn now(&self) -> u64;
    /// The local date and time.
    fn local(&self, ms: u64) -> Local;
    fn chosen(&mut self, what: Chosen);
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Local {
    pub year: i32,
    /// 1 to 12.
    pub month: u32,
    pub day: u32,
    pub hour: u32,
    pub minute: u32,
}

#[derive(Default)]
pub struct Facts {
    pub device: Device,
    /// The game being played.
    pub game: Game,
    pub states: States,
    pub play: Play,
    pub list: List,
    pub folder: Folder,
    pub carry: Carry,
}

/// The device, as far as the menus depend on it.
#[derive(Clone, Debug)]
pub struct Device {
    pub starting: settings::Device,
    pub android: bool,
    /// It has a touch screen, on which buttons can be shown.
    pub touch: bool,
    /// It has a built-in controller: texts name buttons, never keys.
    pub own_pad: bool,
    /// That controller is the only input in use: no keyboard, no mouse.
    pub pad_only: bool,
    /// A Retroid Pocket Duo: texts name its face buttons by the letters printed on them (`keys::pad_name`).
    pub duo_letters: bool,
    /// Shape of the screen the game is on.
    pub shape: Shape,
    /// The panels can have a window of their own.
    pub windows: bool,
    pub full_screen: bool,
    /// The system has an on-screen keyboard, which `Chosen::Type` opens.
    pub types: bool,
    /// The system lets the player pick files and folders.
    pub picks: bool,
    /// The app can look for a newer version of itself.
    pub updates: bool,
    /// Keys of settings that do nothing on this device, whose rows are hidden. "fullScreen" stands for that row, and
    /// "beside" for the column beside the game.
    pub without: &'static [&'static str],
    /// The PC program's folders of ROMs, saves and settings, and the file that names them.
    pub places: Option<[String; 4]>,
    pub version: String,
    /// The line about a fault that ended the app last time, for About. Empty for none.
    pub stopped: String,
}

impl Default for Device {
    fn default() -> Self {
        Device {
            starting: Default::default(),
            android: false,
            touch: false,
            own_pad: false,
            pad_only: false,
            duo_letters: false,
            shape: Shape::Monitor,
            windows: false,
            full_screen: false,
            types: false,
            picks: true,
            updates: false,
            without: &[],
            places: None,
            version: String::new(),
            stopped: String::new(),
        }
    }
}

/// What does not change about the game being played.
#[derive(Clone, Default)]
pub struct Game {
    pub title: String,
    pub traits: GameTraits,
    /// Which optional rows it has. `Touch`, `Android`, `Wide` and `Panels` follow from other facts.
    pub has: Vec<When>,
    pub tweaks: &'static [Tweak],
    /// Ids of the Tweaks that do not work with this copy of the game.
    pub refused: Vec<&'static str>,
    /// Its own rows on Display > Second screen. The storage key of the one for the theme ends in ".panelStyle".
    pub own: Vec<OwnSetting>,
    /// Label and hint of its setting to slow down on danger.
    pub slow_down: Option<(String, String)>,
    /// Label and hint of the setting for tapping its menus, and a sentence for the list of controls.
    pub menu_input: Option<[String; 3]>,
    /// Text can be typed into the game directly, not only through its own naming screen.
    pub types_text: bool,
    pub six_button: bool,
    /// What some of the console's buttons do in it: button and description.
    pub button_names: Vec<(&'static str, String)>,
    /// The named buttons that are the app's own here: the game does not know them, or has another job on them.
    pub app_buttons: Vec<&'static str>,
    /// One sentence on its buttons.
    pub buttons_help: String,
    /// Directions of the right stick that also press a console button or go to another tab: "up" to "right", and the action.
    pub right_stick: Vec<(&'static str, &'static str)>,
    /// Its panels: id and title.
    pub panels: Vec<(String, String)>,
    /// What the game says of the panels this copy can have, in the order of its list. Some may not be up yet.
    pub panel_lines: Vec<PanelLine>,
    /// The panel of its one-press view.
    pub quick_panel: Option<String>,
    /// It has a map over the picture, with a button of its own.
    pub map: bool,
    /// What its pages do by themselves, as far as this copy has it.
    pub added: Vec<AddedRow>,
}

impl Game {
    /// Takes the names as a game lists them: a "+" before one says that the button is the app's own. It is not shown.
    pub fn name_buttons(&mut self, listed: &[(&'static str, &str)]) {
        (self.button_names, self.app_buttons) = Default::default();
        for &(button, does) in listed {
            let own = does.strip_prefix('+');
            self.app_buttons.extend(own.map(|_| button));
            self.button_names.push((button, own.unwrap_or(does).into()));
        }
    }
}

#[derive(Clone, Debug, Default)]
pub struct PanelLine {
    /// The panel's page id.
    pub id: String,
    pub label: String,
    /// One sentence on what it is good for.
    pub what: String,
    /// The condition.
    pub when: String,
}

#[derive(Clone, Debug, Default)]
pub struct AddedRow {
    /// Its stable name in the game.
    pub key: &'static str,
    pub label: String,
    /// One sentence on what the player sees.
    pub what: String,
    /// The condition.
    pub when: String,
    /// The present choice, where the pages can tell it.
    pub chosen: Option<String>,
}

/// What changes during play.
#[derive(Clone, Debug, Default)]
pub struct Play {
    pub at_title: bool,
    /// The zoom that Auto resolves to now.
    pub auto_zoom: u32,
    /// Leaving the game saves an Exit state.
    pub keeps_exit: bool,
    /// The game resumes where it was left, so leaving needs no question.
    pub comes_back: bool,
    /// Moments marked for the test report.
    pub marks: u32,
    pub paused: bool,
    /// Started from another program for this one game, so there is no list to go back to.
    pub launched: bool,
    /// The message about the last press on the panels, and whether it reports a problem.
    pub said: Option<(String, bool)>,
}

/// A saved state in the lists.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct State {
    pub time: u64,
    /// From another copy of the game.
    pub other: bool,
    /// A PNG, or empty.
    pub picture: Vec<u8>,
}

#[derive(Clone, Debug, Default)]
pub struct States {
    pub slots: [Option<State>; 12],
    pub newest: Option<u8>,
    /// The newest first, each with its number.
    pub autos: Vec<(u8, State)>,
    pub exit: Option<State>,
    /// The one undo that the menu shows, and which exist: of a load, of a save.
    pub undo: Option<Undo>,
    pub undos: (bool, bool),
    /// Autosaves are paused while another copy's state is played.
    pub paused: bool,
}

impl States {
    /// Call it again whenever a state was saved or loaded.
    pub fn of(saves: &Saves) -> States {
        let state = |place| {
            let shown = saves.shown(place)?;
            Some(State { time: shown.time, other: shown.other, picture: shown.picture.clone() })
        };
        let auto = |place| if let Place::Auto(n) = place { state(place).map(|s| (n, s)) } else { None };
        States {
            slots: std::array::from_fn(|n| state(Place::Slot(n as u8))),
            newest: saves.newest_slot(),
            autos: saves.autos().iter().filter_map(|s| auto(s.place)).collect(),
            exit: state(Place::Exit),
            undo: saves.undo(),
            undos: saves.undos(),
            paused: saves.paused(),
        }
    }

    /// The saved slots, then one empty slot: the current one if it is empty, else the first.
    pub fn gallery(&self, current: u8) -> Vec<u8> {
        let saved = |n: &u8| self.slots[*n as usize].is_some();
        let mut out: Vec<u8> = (0..12).filter(saved).collect();
        out.extend(if current < 12 && !saved(&current) { Some(current) } else { (0..12).find(|n| !saved(n)) });
        out
    }
}

#[derive(Clone, Default)]
pub struct List {
    /// Sorted by title.
    pub games: Vec<mdprogram::gamelist::Entry>,
    /// The games with more than one copy: the id, and a line for each copy, the best first.
    pub copies: Vec<(String, Vec<String>)>,
    /// Status line under the games, such as the progress of a scan.
    pub line: String,
}

/// The ROM folder, and the result of adding games from it.
#[derive(Clone, Debug, Default)]
pub struct Folder {
    /// Its name for the player; empty while none is chosen.
    pub name: String,
    /// Waiting for the first list after choosing a folder.
    pub reading: bool,
    pub files: Vec<File>,
    /// While files are being added: how many are done, how many there are, and the name of the current one.
    pub adding: Option<(usize, usize, String)>,
    /// The result: a summary, then messages about single files. The flag is false for a problem.
    pub report: Vec<(String, bool)>,
    /// A single game file can be opened without adding it.
    pub opens_files: bool,
    /// The folders chosen for the BIOS of the Sega CD, in words. None where the player cannot choose one.
    pub bios: Option<String>,
    /// A BIOS search can finish while games are being added. Keep its result separate from the import.
    pub bios_notice: Option<(String, bool)>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct File {
    /// Relative to the ROM folder, with forward slashes.
    pub path: String,
    pub size: u64,
    /// Its name looks like a game this app has extras for.
    pub likely: bool,
    /// Not looked at yet.
    pub fresh: bool,
}

/// Moving saves to other devices.
#[derive(Clone, Debug, Default)]
pub struct Carry {
    /// Only the native Windows desktop can read an older installation.
    pub older: bool,
    /// The folder that saves are also kept in: `None` where that is not offered, "" while it is off.
    pub folder: Option<String>,
    /// The result of the last export, import or sync.
    pub said: String,
    /// An export, import or sync is running.
    pub working: bool,
    /// The last import replaced saves that can be restored.
    pub undo: bool,
}

/// What the player chose.
#[derive(Clone, Debug, PartialEq)]
pub enum Chosen {
    /// The program's setting with this key has changed.
    Setting(&'static str),
    /// A setting of the game's own, or a Tweak, has changed: its storage key.
    Own(String),
    /// Where the panels are, what a place shows, or the panels' side or text size.
    Layout,
    /// The layout of the keys or of the controller's buttons.
    Buttons,
    FullScreen(bool),
    /// Open the system's keyboard with this text in it; `Menus::typed` takes the result.
    Type(String),
    /// The menu was closed, and the game goes on.
    Resume,
    /// Save to the current slot; `LoadState` loads from it. The menu closes before it sends any of the state actions.
    SaveState,
    LoadState,
    LoadAuto(u8),
    LoadExit,
    UndoLoad,
    UndoSave,
    ResetGame,
    /// Leave the game and open the list, or the page that exports and imports saves.
    ChangeGame,
    CarrySaves,
    Quit,
    Mark,
    SaveReport,
    /// Move one of the PC program's folders, by its index in `Device::places`.
    MovePlace(usize),
    OpenPlaces,
    /// From the panels of a second screen.
    Pause(bool),
    /// Start the game with this id, from the copy with this index.
    Play(String, usize),
    Remove { game: String, saves_too: bool },
    ChooseFolder,
    /// Choose a folder for the BIOS of the Sega CD.
    BiosFolder,
    /// Add games from these files of the ROM folder.
    Add(Vec<String>),
    StopAdding,
    PlayOnce,
    ExportSaves,
    ImportSaves,
    #[cfg(windows)]
    CopyOlder,
    /// Restore what the last import replaced.
    UndoImport,
    /// Also keep the saves in a folder, which the player then chooses, or stop doing so.
    SavesFolder(bool),
    CheckUpdates,
    /// The answer to `Menus::ask`, with the number it was asked with.
    Answer(u32, bool),
}
