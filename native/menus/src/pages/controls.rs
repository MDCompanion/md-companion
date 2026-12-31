// SPDX-License-Identifier: GPL-3.0-only
//! The Controls pages: touch, the keys and buttons, the list of all controls, and the help.

use super::{View, OFF_ON, UNASSIGNED};
use crate::rows::{under_game, Block, Cell, Do, Kind, Page, PageId, Row, RowId};
use crate::words::{action_name, does_here, key, keys_for, marked, pad_for, stick_for, strong};
use mdprogram::keys::{key_name, pad_name};
use mdprogram::settings::When;

const DIRECTIONS: [&str; 4] = ["Up", "Down", "Left", "Right"];
const THREE_BUTTONS: [&str; 4] = ["A", "B", "C", "Start"];
const SIX_BUTTONS: [&str; 4] = ["X", "Y", "Z", "Mode"];

const MENU_KEY: &str = "Esc always opens the menu.";
const FULL_KEY: &str = "F11 and Alt+Enter always toggle full screen.";
const FULL_PAD: &str = "For full screen, use Display > Full screen.";
const DUO_LETTERS: &str =
    "Controller letters match the Duo's built-in pad (B bottom, A right, X top, Y left). If your pad has different letters, compare button positions.";

/// Why this key or button of an action cannot be changed.
pub fn fixed_note(action: &str, pad: bool) -> Option<&'static str> {
    match (action, pad) {
        ("menu", false) => Some(MENU_KEY),
        ("fullscreen", false) => Some(FULL_KEY),
        ("fullscreen", true) => Some(FULL_PAD),
        _ => None,
    }
}

impl View<'_> {
    pub(super) fn controls(&self) -> Page {
        let game = &self.facts.game;
        let (keys, pad) = self.program.maps();
        let changed = !keys.is_normal() || !pad.is_normal();
        let mut rows: Vec<Row> = self.setting_if("touch").into_iter().collect();
        rows.extend(self.typing_row());
        let reset = if changed { "Restore all default keys and buttons." } else { "Already using defaults." };
        rows.extend([
            Row::open(PageId::GameButtons, "Game buttons", "Choose what each button does."),
            Row::open(PageId::Shortcuts, "Shortcuts", "Remap menu, pause, speed and save controls."),
            Row::action(Do::ResetButtons, "Reset to defaults", reset).greyed(!changed),
            Row::open(PageId::AllControls, "All controls", "View all current assignments."),
        ]);
        rows.extend(under_game(self.tap_row().into_iter().chain(self.setting_if("rightStick")).collect(), &game.title));
        Page { below: self.buttons_here(), ..Page::new("Controls", rows) }
    }

    pub(super) fn typing_row(&self) -> Option<Row> {
        let mut row = self.setting_if("typebar")?;
        if self.facts.game.types_text {
            row.label = "Type with the on-screen keyboard".into();
        }
        Some(row)
    }

    /// Tapping the game's menus, where the game has it.
    pub(super) fn tap_row(&self) -> Option<Row> {
        let [label, hint, _] = self.facts.game.menu_input.as_ref()?;
        Some(Row::choice(RowId::Setting("menuinput"), label, &OFF_ON, &self.value("menuinput"), hint))
    }

    /// What each controller button does in this game, if the game has descriptions.
    fn buttons_here(&self) -> Option<(String, Vec<(String, String)>)> {
        let game = &self.facts.game;
        let buttons = THREE_BUTTONS.iter().chain(&SIX_BUTTONS).filter_map(|b| {
            Some((self.all_on_pad(b), does_here(b, game)?.to_string()))
        });
        let buttons: Vec<_> = buttons.collect();
        let whose = if self.facts.device.pad_only { "The buttons" } else { "The controller's buttons" };
        (!buttons.is_empty()).then(|| (format!("{whose} in {}", game.title), buttons))
    }

    pub(super) fn game_buttons(&self) -> Page {
        // Without a keyboard the action buttons come first, and the directions last.
        let order: Vec<&'static str> = if self.facts.device.pad_only {
            [THREE_BUTTONS, SIX_BUTTONS, DIRECTIONS].concat()
        } else {
            [DIRECTIONS, THREE_BUTTONS, SIX_BUTTONS].concat()
        };
        self.bindings("Game buttons", &order)
    }

    pub(super) fn shortcuts(&self) -> Page {
        let mut order = vec!["menu", "pause", "fast", "rewind", "save", "load"];
        if !self.without("fullScreen") {
            order.push("fullscreen");
        }
        if self.has(When::Panels) {
            order.extend(["companion", "panelPrev", "panelNext"]);
        }
        if self.facts.game.map {
            order.push("map");
        }
        self.bindings("Shortcuts", &order)
    }

    fn bindings(&self, title: &str, order: &[&'static str]) -> Page {
        let mut rows: Vec<Row> = order.iter().map(|action| self.binding(action)).collect();
        rows.push(Row::back());
        Page::new(title, rows)
    }

    pub fn row_name(&self, action: &str) -> String {
        action_name(action, &self.facts.game)
    }

    /// A button of the six-button pad that this game has no use for.
    fn unused(&self, action: &str) -> bool {
        let game = &self.facts.game;
        SIX_BUTTONS.contains(&action) && !game.six_button && does_here(action, game).is_none() && stick_for(action, game).is_empty()
    }

    fn rewind_is_off(&self) -> bool {
        self.value("rewind") == "0"
    }

    /// The row of an action, with its keys and its controller button.
    fn binding(&self, action: &'static str) -> Row {
        let game = &self.facts.game;
        let (keys, pad) = self.program.maps();
        let pad_only = self.facts.device.pad_only;
        let waits = |on_pad, place| self.waiting.is_some_and(|w| w.action == action && w.pad == on_pad && w.place == place);
        let cell = |on_pad: bool, place: usize, words: String| {
            let waiting = waits(on_pad, place);
            let words = match (waiting, on_pad) {
                (true, true) => "Press a button".into(),
                (true, false) => "Press a key".into(),
                _ if words.is_empty() => UNASSIGNED.into(),
                _ => words,
            };
            Cell { pad: on_pad, place, words, waiting, fixed: fixed_note(action, on_pad) }
        };
        let stick = stick_for(action, game);
        let button = pad_for(action, pad, self.facts.device.duo_letters);
        let mut cells: Vec<Cell> = match action {
            _ if pad_only => Vec::new(),
            "menu" => vec![cell(false, 0, "Esc".into())],
            "fullscreen" => vec![cell(false, 0, "F11".into())],
            _ => keys.places(action).iter().enumerate().map(|(n, code)| cell(false, n, if code.is_empty() { String::new() } else { key_name(code) })).collect(),
        };
        cells.push(match action {
            "fullscreen" => cell(true, 0, "in the menu".into()),
            _ => cell(true, 0, if button.is_empty() { stick.clone() } else { button.clone() }),
        });
        let tall = game.has.contains(&When::TallTable);
        let what = match action {
            "menu" if pad_only => "pause and open the menu. Select + Start always works",
            "menu" => "pause and open the menu. Select + Start and Guide always work",
            "pause" => "pause and resume",
            "fast" => "fast forward (Game > Speed and rewind)",
            "rewind" if self.rewind_is_off() => "hold to rewind. Turn on Rewind in Game > Speed and rewind",
            "rewind" => "hold to rewind",
            "save" => "save to the current slot, replacing what it holds without asking. During play, Select + R1 saves too",
            "load" => "load the current slot. During play, Select + L1 loads too",
            "fullscreen" => "turn full screen on or off",
            "companion" if self.without("beside") => "toggle panels over the game on one screen",
            "companion" if pad_only => "toggle panels over the game on one screen, or control the column beside it",
            "companion" => "toggle panels over the game on one screen. The key hides a column beside it, the button controls it",
            "panelPrev" if tall => "previous panel. With two screens, next table view",
            "panelPrev" => "show the previous panel",
            "panelNext" if tall => "next panel. With two screens, previous table view",
            "panelNext" => "show the next panel",
            "map" => "toggle the map. Opening it pauses play",
            _ => "",
        };
        let name = self.row_name(action);
        let by_stick = match action {
            _ if !stick.is_empty() => format!("{stick} does this{}. ", if button.is_empty() { "" } else { " too" }),
            // Over the game it does so in every game, and that is where one screen shows them.
            "panelPrev" if !self.on_second() && self.several_panels() => "With panels open, Right stick left does this too. ".into(),
            "panelNext" if !self.on_second() && self.several_panels() => "With panels open, Right stick right does this too. ".into(),
            _ => String::new(),
        };
        let taken = pad.taken(action).filter(|_| stick.is_empty());
        let about = if let Some((code, by)) = taken {
            format!("{} is assigned to {}. Choose another button for {name}. ", pad_name(code, self.facts.device.duo_letters), self.row_name(by))
        } else if !what.is_empty() {
            format!("{name}: {what}. {by_stick}")
        } else if self.unused(action) {
            "Unused in this game. ".into()
        } else {
            by_stick
        };
        // By code: 0 chooses, 1 goes back, 3 clears.
        let [choose, clear] = ["0", "3"].map(|code| pad_name(code, self.facts.device.duo_letters));
        let how = if !pad_only {
            "Enter: change · Delete: clear.".to_string()
        } else if !stick.is_empty() && button.is_empty() {
            format!("Press {choose}, then a button to add it.")
        } else {
            format!("Press {choose}, then the new button. {clear} clears it.")
        };
        let how = if cells.iter().all(|c| c.fixed.is_some()) { String::new() } else { how };
        let first = if pad_only { "A" } else { "Up" };
        let mut row = Row::new(RowId::Bind(action), &name, Kind::Bind(cells), format!("{about}{how}").trim());
        row.group = match action {
            _ if action == first => Some("Three-button pad".into()),
            // The app's own additions stand on these too, and need no six-button pad.
            "X" if SIX_BUTTONS.iter().any(|b| does_here(b, game).is_some()) => Some("Extra buttons".into()),
            "X" => Some("Six-button pad only".into()),
            "Up" => Some("Directions".into()),
            _ => None,
        };
        row
    }

    /// The game's buttons and the app's shortcuts, each with its name, its keys and its controller button.
    fn table(&self) -> [Vec<[String; 3]>; 2] {
        let game = &self.facts.game;
        let (keys, pad) = self.program.maps();
        let own = |action: &str| {
            let names = keys_for(action, keys);
            if names.is_empty() { UNASSIGNED.into() } else { names.iter().map(|k| self::key(k)).collect::<Vec<_>>().join(" ") }
        };
        let or = |words: String, other: &str| if words.is_empty() { other.to_string() } else { words };
        let button = |action: &str, other: &str| or(pad_for(action, pad, self.facts.device.duo_letters), other);
        let ways = ["Left", "Up", "Down", "Right"];
        let usual = ways.iter().zip(["14", "12", "13", "15"]).all(|(way, code)| pad.codes(way).eq([code]));
        let ways_pad = if usual {
            "D-pad or left stick".into()
        } else {
            format!("{}, or left stick", ways.map(|w| self.on_pad(w)).join(", "))
        };
        let ways_keys = ways.map(|w| keys_for(w, keys).first().map_or(UNASSIGNED.into(), |k| self::key(k))).join(" ");
        let mut buttons = vec![["D-pad".into(), ways_keys, ways_pad]];
        let extra = SIX_BUTTONS.into_iter().filter(|b| does_here(b, game).is_some() || !self.unused(b) && keys.codes(b).chain(pad.codes(b)).next().is_some());
        for b in THREE_BUTTONS.into_iter().chain(extra) {
            buttons.push([self.row_name(b), own(b), self.all_on_pad(b)]);
        }
        let menu = pad_for("menu", pad, self.facts.device.duo_letters);
        let mut menus = vec![or(menu.clone(), UNASSIGNED)];
        menus.extend((menu != pad_name("8", self.facts.device.duo_letters)).then(|| "Select + Start".into()));
        menus.extend((!self.pad_words()).then(|| pad_name("16", self.facts.device.duo_letters)));
        let held = |words: String, how: &str| if words == UNASSIGNED { words } else { words + how };
        let mut app: Vec<[String; 3]> = vec![
            ["Menu".into(), self::key("Esc"), menus.join(", ")],
            ["Pause".into(), own("pause"), button("pause", "Unassigned (the menu pauses)")],
            ["Fast forward".into(), own("fast"), self.on_pad("fast")],
            ["Rewind".into(), held(own("rewind"), " hold, when on"), held(self.on_pad("rewind"), " (hold)")],
            ["Save state".into(), own("save"), button("save", "Select + R1")],
            ["Load state".into(), own("load"), button("load", "Select + L1")],
            ["State slot".into(), format!("{0} next, Shift+{0} previous", self::key("F7")), "Select + D-pad left/right".into()],
        ];
        if !self.without("fullScreen") {
            app.push(["Full screen".into(), self::key("F11"), "in the menu".into()]);
        }
        if self.has(When::Panels) {
            app.push(["Open/close panels".into(), own("companion"), self.on_pad("companion")]);
            for action in ["panelPrev", "panelNext"] {
                app.push([self.row_name(action), own(action), self.all_on_pad(action)]);
            }
        }
        if game.map && keys.codes("map").chain(pad.codes("map")).next().is_some() {
            app.push(["Map".into(), own("map"), self.on_pad("map")]);
        }
        [buttons, app]
    }

    pub(super) fn all_controls(&self) -> Page {
        let [mut buttons, mut app] = self.table();
        let with_keys = !self.pad_words();
        buttons.insert(0, ["The game's buttons".into(), "Keyboard".into(), "Controller".into()]);
        app.insert(0, ["The app".into(), "Keyboard".into(), "Controller".into()]);
        let fast = self.fast_words();
        let tabs = if self.several_panels() && !self.on_second() { "With panels open, the right stick switches tabs. " } else { "" };
        let full = if with_keys { "Alt+Enter or double-click for full screen. " } else { "" };
        let [choose, back] = ["0", "1"].map(|code| pad_name(code, self.facts.device.duo_letters));
        let mut text = vec![
            Block::Table(buttons, with_keys),
            Block::Table(app, with_keys),
            Block::Small(format!("{fast} Set speed and rewind in Game > Speed and rewind. {tabs}{full}In menus, {choose} selects and {back} goes back.")),
        ];
        if self.facts.device.duo_letters {
            text.insert(0, Block::Small(DUO_LETTERS.into()));
        }
        if let Some([.., controls]) = &self.facts.game.menu_input {
            text.push(Block::Small(controls.clone()));
        }
        Page::new("All controls", vec![Row::back()]).says(text)
    }

    /// The game's buttons, and how to open the menu.
    pub(super) fn welcome(&self) -> Page {
        let game = &self.facts.game;
        let [mut table, app] = self.table();
        let with_keys = !self.pad_words();
        table.insert(0, [String::new(), "Keyboard".into(), "Controller".into()]);
        table.extend(app.into_iter().take(1));
        let both = format!("{} + {}", key("Select"), key("Start"));
        let opens = if with_keys { format!("{} or {both}", key("Esc")) } else { both };
        let mut about = marked(&game.buttons_help);
        if ["A", "B", "C", "X"].iter().any(|b| about.contains(&strong(b))) {
            about += " These letters are the Mega Drive's own buttons.";
        }
        if !about.is_empty() {
            about.push(' ');
        }
        let wide = if self.has(When::Wide) { " Choose Display > View for widescreen." } else { "" };
        let text = vec![
            Block::Table(table, with_keys),
            Block::Words(format!("{about}Press {opens} for the menu. Find this page in Advanced > Help.{wide}")),
        ];
        Page::new(&format!("{}: buttons", game.title), vec![Row::action(Do::Resume, "Resume", "")]).says(text)
    }

    pub(super) fn help(&self) -> Page {
        let device = &self.facts.device;
        let pad = self.pad_words();
        let both = format!("{} + {}", key("Select"), key("Start"));
        let opens = if pad {
            both
        } else {
            format!("{} or {both}", key("Esc"))
        };
        let tabs = if pad { "L1 and R1".into() } else { format!("{} and {} (L1 and R1 on a controller)", key("PgUp"), key("PgDn")) };
        let b = pad_name("1", device.duo_letters);
        let back = if pad { b } else { format!("{} ({b})", key("Esc")) };
        let bar = if self.facts.play.launched { "Quit app" } else { "Change game and Quit app" };
        let by_keys = if pad {
            String::new()
        } else {
            let own = [("save", "saves"), ("load", "loads")].map(|(a, does)| self.key(a).map_or(String::new(), |k| format!("{} {does}, ", key(&k)))).concat();
            format!("{own}{} selects the next slot and {}+{} the previous one. ", key("F7"), key("Shift"), key("F7"))
        };
        let fast = self.fast_words();
        let opening = if self.has(When::TitleReady) { " and lets you skip the opening" } else { "" };
        let off = if self.rewind_is_off() { "Turn on Rewind in Game > Speed and rewind. " } else { "" };
        let rewind = format!("{off}{}", self.hint("rewind", ""));
        let full = if pad { String::new() } else { format!(" and full screen ({})", key("F11")) };
        let picture = if self.has(When::Wide) {
            format!("Choose Fill in Display > View to see more. Zoom out for a wider view. Display also has filters and effects{full}.")
        } else {
            format!("Use Display for scaling, pixel shape, filters and effects{full}.")
        };
        let mut text = vec![
            Block::Words(format!("{} Press {opens} to pause and open the menu. Change tabs with {tabs}. Go back with {back}. Find {bar} at the bottom.", strong("The menu."))),
            Block::Words(format!("{} Game > All states has 12 slots and autosaves, separate from in-game saves. {by_keys}During play, hold {} and press {} to save or {} to load. Left or right switches slots. Saving can replace the current slot without asking. Undo your last save or load under Game.", strong("Saving."), key("Select"), key("R1"), key("L1"))),
            Block::Words(format!("{} {fast} Game > Speed and rewind sets the mode and speed{opening}.", strong("Speed."))),
            Block::Words(format!("{} {rewind}", strong("Rewind."))),
            Block::Words(format!("{} {picture}", strong("Picture."))),
        ];
        if device.duo_letters {
            text.insert(1, Block::Words(DUO_LETTERS.into()));
        }
        if self.has(When::Panels) {
            let mut panels = if self.on_second() && !self.several_panels() {
                "The second screen shows the panel.".into()
            } else if self.on_second() {
                let [before, after] = ["panelPrev", "panelNext"].map(|action| self.on_pad(action));
                let or = if [&before, &after].iter().any(|way| *way == UNASSIGNED) { String::new() } else { format!(", or use {before} and {after}") };
                format!("The second screen shows the panels. Tap the arrows there to switch tabs{or}.")
            } else {
                format!("{} Set shortcuts and pause in Display > Single screen.", self.panels_how())
            };
            if !self.on_second() && crate::layouts::Layout::offered(device.shape, self.screen.0, self.screen.1).len() > 1 {
                let window = if device.windows { ". For another window, choose Display > Second screen > Panels > In its own window" } else { "" };
                panels += &format!(" Display > Layout adds a column{window}.");
            }
            text.push(Block::Words(format!("{} {panels}", strong("Panels."))));
        }
        if device.touch {
            text.push(Block::Words(format!("{} Controls > Touch buttons sets the on-screen pad and menu. Auto hides them on Flip 2 and Duo. Panels and name boxes still accept taps.", strong("Touch."))));
        }
        let rows = vec![
            Row::open(PageId::Controls, "Controls", "View or remap keys and buttons."),
            Row::open(PageId::Welcome, "The game's buttons", ""),
            Row::back(),
        ];
        Page::new("Help", rows).says(text)
    }
}
