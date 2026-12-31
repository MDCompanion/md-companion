// SPDX-License-Identifier: GPL-3.0-only
//! The contents of each page of the menu, built from the facts whenever it is drawn. A game's own rows are last on their
//! page, under the game's name.

mod advanced;
mod controls;
mod display;
mod features;
#[cfg(test)]
pub(crate) use features::PICTURE;

pub use advanced::about;
pub use controls::fixed_note;
pub use display::fills_of;
pub use features::Feature;

use crate::facts::{Facts, Program, State};
use crate::menu::{Asking, Waiting};
use crate::rows::{under_game, Block, Do, Kind, Page, PageId, Row, RowId};
use crate::words::{action_name, has_letter, pad_for, saved_when, stick_for};
use mdprogram::keys::pad_name;
use mdprogram::keys;
use mdprogram::saves::{Place, Undo, OTHER_COPY_PAUSED, OTHER_COPY_TAG};
use mdprogram::settings::{setting, When};
use mdprogram::tweaks::{self, Choosing as _};

/// What the pages are made from.
pub struct View<'a> {
    pub program: &'a dyn Program,
    pub facts: &'a Facts,
    pub asking: Option<&'a Asking>,
    pub waiting: Option<&'a Waiting>,
    /// Size in pixels of the screen the game is on.
    pub screen: (i32, i32),
}

const OFF_ON: [(&str, &str); 2] = [("off", "Off"), ("on", "On")];
/// Stands for the key or button of an action that has none.
const UNASSIGNED: &str = "Unassigned";

impl View<'_> {
    pub fn page(&self, id: PageId) -> Page {
        let mut page = match id {
            PageId::Game => self.game(),
            PageId::Enhancements => self.enhancements(),
            PageId::Display => self.display(),
            PageId::Controls => self.controls(),
            PageId::Advanced => self.advanced(),
            PageId::States => self.states(),
            PageId::Slot => self.slot_page(),
            PageId::Autosave => self.autosaves(),
            PageId::Speed => self.speed(),
            PageId::Tweaks => self.tweaks(),
            PageId::FeatureInfo(n) => self.feature_info(n),
            PageId::SecondScreen => self.second_screen(),
            PageId::SingleScreen => Page::new("Single screen", self.single_screen()),
            PageId::Layout => self.layout(),
            PageId::GameButtons => self.game_buttons(),
            PageId::Shortcuts => self.shortcuts(),
            PageId::AllControls => self.all_controls(),
            PageId::Help => self.help(),
            PageId::Welcome => return self.welcome(),
            PageId::About => self.about(),
            PageId::Licences => self.licences(),
            PageId::Licence(n) => self.licence(n),
            PageId::Folders => self.folders(),
            PageId::TestReport => self.test_report(),
            PageId::Confirm => return self.question(),
        };
        page.leave = self.leave();
        page
    }

    /// The buttons at the foot of every page.
    fn leave(&self) -> Vec<Row> {
        let change = Row::action(Do::ChangeGame, "Change game", "Return to the game list.");
        let quit = Row::action(Do::Quit, "Quit app", "");
        if self.facts.play.launched { vec![quit] } else { vec![change, quit] }
    }

    fn has(&self, when: When) -> bool {
        let device = &self.facts.device;
        match when {
            When::Always => true,
            When::Wide => self.facts.game.traits.wide,
            When::Touch => device.touch,
            When::Android => device.android,
            When::Panels => !self.facts.game.panels.is_empty(),
            When::RightStick => self.facts.game.traits.chooses_right_stick(),
            _ => self.facts.game.has.contains(&when),
        }
    }

    pub fn value(&self, key: &str) -> String {
        self.program.settings().get(key, &self.facts.game.traits, self.facts.device.starting)
    }

    /// The row of a setting, with its label and choices from the settings table.
    fn setting(&self, key: &'static str) -> Row {
        let s = setting(key);
        Row::choice(RowId::Setting(s.key), s.label, s.choices, &self.value(key), &self.hint(key, s.hint))
    }

    fn setting_if(&self, key: &'static str) -> Option<Row> {
        (self.has(setting(key).when) && !self.without(key)).then(|| self.setting(key))
    }

    /// The setting or feature does nothing on this device.
    fn without(&self, what: &str) -> bool {
        self.facts.device.without.contains(&what)
    }

    /// Texts for a device with a built-in controller name buttons only, never a key.
    fn pad_words(&self) -> bool {
        self.facts.device.own_pad
    }

    /// The first key of an action, where texts name keys.
    fn key(&self, action: &str) -> Option<String> {
        self.program.maps().0.codes(action).next().map(keys::key_name).filter(|_| !self.pad_words())
    }

    fn button(&self, action: &str) -> String {
        pad_for(action, self.program.maps().1, self.facts.device.duo_letters)
    }

    /// The controller's button of an action, else the way of the right stick that does it, else `UNASSIGNED`.
    fn on_pad(&self, action: &str) -> String {
        let ways = [self.button(action), stick_for(action, &self.facts.game), UNASSIGNED.into()];
        ways.into_iter().find(|way| !way.is_empty()).unwrap_or_default()
    }

    /// Everything on the controller that does it: its button and the way of the right stick, else `UNASSIGNED`.
    fn all_on_pad(&self, action: &str) -> String {
        match (self.button(action), stick_for(action, &self.facts.game)) {
            (button, stick) if !button.is_empty() && !stick.is_empty() => format!("{button} or {stick}"),
            _ => self.on_pad(action),
        }
    }

    /// The key and the controller's button of an action, for "Press ...". None while it has neither, so that no text asks
    /// for a press that does nothing.
    fn ways(&self, action: &str) -> Option<String> {
        let ways: Vec<String> = self.key(action).into_iter().chain(Some(self.button(action)).filter(|b| !b.is_empty())).collect();
        (!ways.is_empty()).then(|| ways.join(" or "))
    }

    /// The panels are on a second screen.
    fn on_second(&self) -> bool {
        self.facts.device.starting.second_display && self.value("secondScreen") == "auto"
    }

    /// On one screen, the panels have a column beside the game. The key of Open/close panels then hides it, the button does not.
    fn has_column(&self) -> bool {
        let layout = self.program.settings().layout(&self.facts.game.traits.id, self.facts.device.shape);
        !self.on_second() && matches!(layout, "beside" | "third")
    }

    /// There is a tab to switch to: a game with one panel gets no words about switching.
    fn several_panels(&self) -> bool {
        self.facts.game.panels.len() > 1
    }

    /// The buttons or keys that open the panels over the game, or give the controller to the column beside it.
    fn panel_keys(&self) -> Option<String> {
        let mut ways = vec![self.button("companion")];
        ways.extend(self.program.maps().1.triggers_open_panels().then(|| "L2 + R2".into()));
        ways.extend((!self.pad_words()).then(|| "F9".into()));
        ways.retain(|way| !way.is_empty());
        let last = ways.pop()?;
        Some(if ways.is_empty() { last } else { format!("{} or {last}", ways.join(", ")) })
    }

    /// How to use the panels on one screen.
    fn panels_how(&self) -> String {
        let Some(open) = self.panel_keys() else { return "Assign Open/close panels in Controls > Shortcuts.".into() };
        if !self.has_column() {
            let tabs = if self.several_panels() { " Move the right stick left or right to switch tabs." } else { "" };
            return format!("Press {open} to open panels.{tabs} Press {open} again or Back to close.");
        }
        let fold = self.key("companion").map_or(String::new(), |key| format!(" {key} shows or hides the column."));
        format!("Press {open} to control panels. Press {open} again or Back to return to play.{fold}")
    }

    /// How fast forward works in the mode chosen.
    fn fast_words(&self) -> String {
        let Some(way) = self.ways("fast") else { return "Assign Fast forward in Controls > Shortcuts.".into() };
        let key = self.key("fast");
        if self.value("fastButton") == "steps" {
            let or = key.map_or(String::new(), |key| format!(" or press Shift+{key}"));
            let slower = self.ways("rewind").map_or(String::new(), |way| format!(" {way} lowers the speed one step."));
            format!("Tap {way} to cycle speeds. Hold{or} to reset.{slower}")
        } else {
            format!("Hold {way} to fast forward.{}", key.map_or(String::new(), |key| format!(" Shift+{key} toggles it.")))
        }
    }

    /// The help text of a setting. Most are the same on every device; these depend on the input device or on the current
    /// value.
    fn hint(&self, key: &str, usual: &str) -> String {
        match key {
            "slot" => format!(
                "Use {} during play to switch slots.",
                if self.pad_words() { "Select + D-pad left/right" } else { "F7 and Shift+F7" }
            ),
            "rewind" => match self.ways("rewind") {
                Some(way) => format!("Hold {way} to rewind. Release to resume."),
                None => "Assign Rewind in Controls > Shortcuts.".into(),
            },
            "fastButton" => {
                let normal = if self.facts.game.traits.speed_steps { " Steps is this game's default." } else { "" };
                format!("{}{normal}", self.fast_words())
            }
            "view" if self.value("view") == "fill" => "See more of the game. Menus stay centred.".into(),
            "view" => "Show the original console picture.".into(),
            "zoom" if self.value("view") == "fill" => format!(
                "Zoom out to see more. Auto uses {}x for regular gameplay.",
                self.facts.play.auto_zoom.max(1)
            ),
            "zoom" => "Auto fits the screen using Scaling.".into(),
            "filter" => match self.value("filter").as_str() {
                "sharp-bilinear" => "Softens edges to reduce shimmer.",
                "bilinear" => "Softens the whole image.",
                "scale2x" => "Rounds jagged corners while keeping pixels sharp.",
                "xbr" => "Smooths curves and slopes. May blur small text.",
                _ => "Crisp pixels. Fit may make them uneven.",
            }
            .into(),
            "effect" => match self.value("effect").as_str() {
                "scanlines" => "Adds dark lines between rows of pixels.",
                "crt" => "Adds scanlines, fine coloured stripes and a faint glow.",
                _ => "Choose Scanlines or CRT to adjust effect strength.",
            }
            .into(),
            "overTabs" => {
                let squares = if self.facts.game.traits.squares { "Squares give each panel a button if space allows. " } else { "" };
                match self.panel_keys() {
                    Some(open) => format!("{squares}{open} opens panels even with shortcuts hidden."),
                    None => format!("{squares}Assign Open/close panels in Controls > Shortcuts."),
                }
            }
            "typebar" if self.facts.game.types_text => "Tap the box to type a name or amount. Done enters it. Cancel sends nothing.".into(),
            "markbutton" => format!(
                "During play, {}press Select + {}.",
                if self.facts.device.touch { "tap Mark or " } else { "" },
                // The fourth button, which `pads` takes as the mark.
                pad_name("3", self.facts.device.duo_letters)
            ),
            _ => usual.replace(" ({panels})", &self.panel_keys().map_or(String::new(), |open| format!(" ({open})"))),
        }
    }

    fn slot(&self) -> u8 {
        self.value("slot").parse().unwrap_or(0)
    }

    fn when(&self, state: &State) -> String {
        saved_when(self.program, state.time)
    }

    fn game(&self) -> Page {
        let Facts { game, states, play, .. } = self.facts;
        let mut rows = vec![Row::action(Do::Resume, "Resume", "")];
        // On the title screen, offer to continue from the latest autosave.
        if let Some((n, last)) = states.autos.iter().find(|(_, s)| !s.other).filter(|_| play.at_title) {
            let row = Row::action(Do::Continue, "Continue from autosave", "Loads the latest autosave for this game version.");
            rows.push(row.with(self.when(last)).shows(Place::Auto(*n)));
        }
        let slot = self.slot();
        let held = states.slots[usize::from(slot.min(11))].is_some();
        let over = if held { "Overwrites this slot. Undo save state restores it. " } else { "" };
        let while_playing = |action: &str, with_select: &str| self.ways(action).unwrap_or(format!("Select + {with_select}"));
        let save = format!("{over}Shortcut: {}.", while_playing("save", "R1"));
        let load = format!("Undo load state returns here. Shortcut: {}.", while_playing("load", "L1"));
        let words = |n: usize| states.slots[n].as_ref().map_or("Empty".into(), |s| self.when(s));
        let slots: Vec<(String, String)> = (0..12).map(|n| (n.to_string(), format!("{n} · {}", words(n)))).collect();
        rows.extend([
            Row::action(Do::SaveState, "Save state", &save).with(format!("Slot {slot}")).under("Save states"),
            Row::action(Do::LoadState, "Load state", &load).with(format!("Slot {slot}")),
            Row::choice(RowId::Setting("slot"), "State slot", &slots, &slot.to_string(), &self.hint("slot", "")).shows(Place::Slot(slot)),
            Row::open(PageId::States, "All states", "Browse slots, exit state and autosaves."),
        ]);
        rows.extend(states.undo.map(|undo| match undo {
            Undo::Load => Row::action(Do::UndoLoad, "Undo load state", "Return to the moment before loading."),
            Undo::Save => Row::action(Do::UndoSave, "Undo save state", "Restore the overwritten state."),
        }));
        let speed = self.value("gameSpeed");
        let speed = setting("gameSpeed").choices.iter().find(|(v, _)| *v == speed).map_or("", |(_, words)| words);
        let no_tweaks = game.tweaks.is_empty();
        rows.extend([
            Row::open(PageId::Speed, "Speed and rewind", "Set play speed, fast forward and rewind.").with(speed).under("Play"),
            self.setting("volume"),
            Row::action(Do::ResetGame, "Reset game", "Restart and lose unsaved progress. Saves and states stay."),
            Row::open(PageId::Tweaks, "Tweaks", "Optional changes to gameplay.")
                .with(if no_tweaks { "None yet" } else { "" })
                .greyed(no_tweaks),
        ]);
        if let Some(row) = self.slow_down_row() {
            rows.extend(under_game(vec![row], &game.title));
        }
        Page::new(&game.title, rows)
    }

    fn slow_down_row(&self) -> Option<Row> {
        let (label, hint) = self.facts.game.slow_down.as_ref()?;
        Some(Row::choice(RowId::Setting("slowdown"), label, &OFF_ON, &self.value("slowdown"), hint))
    }

    fn states(&self) -> Page {
        let states = &self.facts.states;
        let current = self.slot();
        let tag = |marks: &[(bool, &str)]| marks.iter().filter(|(on, _)| *on).map(|(_, words)| *words).collect::<Vec<_>>().join(" · ");
        let mut rows = Vec::new();
        for n in states.gallery(current) {
            let state = states.slots[usize::from(n)].as_ref();
            let hint = if state.is_some() { "Save over this slot or load it." } else { "Save to this slot." };
            let mut row = Row::new(RowId::State(Place::Slot(n)), &format!("Slot {n}"), Kind::Do, hint).shows(Place::Slot(n));
            row.detail = state.map_or("Empty".into(), |s| self.when(s));
            row.tag = tag(&[(n == current, "Current"), (states.newest == Some(n), "Newest"), (state.is_some_and(|s| s.other), OTHER_COPY_TAG)]);
            rows.push(row);
        }
        let hint = "Saved on exit when enabled.";
        let mut exit = Row::new(RowId::State(Place::Exit), "Exit state", Kind::Do, hint).shows(Place::Exit).greyed(states.exit.is_none());
        exit.detail = states.exit.as_ref().map_or("Empty".into(), |s| self.when(s));
        exit.tag = tag(&[(states.exit.as_ref().is_some_and(|s| s.other), OTHER_COPY_TAG)]);
        let autosave = "Set the interval or load one of the last 3 autosaves.";
        rows.extend([
            exit,
            Row::open(PageId::Autosave, "Autosave", autosave).with(states.autos.first().map_or(String::new(), |(_, s)| self.when(s))),
            self.setting("exitsave").under("Leaving and coming back"),
            self.setting("exitload"),
        ]);
        if !self.facts.play.launched && self.facts.device.picks {
            let hint = "Leaves this game to manage backups. Save first to avoid losing progress.";
            rows.push(Row::action(Do::CarrySaves, "Export or import saves", hint));
        }
        Page::new("All states", rows)
    }

    fn slot_page(&self) -> Page {
        let slot = self.slot();
        let state = self.facts.states.slots[usize::from(slot.min(11))].as_ref();
        let when = state.map(|s| self.when(s));
        let save_hint = if state.is_some() { "Overwrites this slot. Undo save state restores it." } else { "Save to this empty slot." };
        let save = Row::action(Do::SaveState, "Save state", save_hint).shows(Place::Slot(slot));
        let load = Row::action(Do::LoadState, "Load state", "Undo load state returns here.");
        let rows = vec![
            save.with(when.as_ref().map_or(String::new(), |w| format!("over {w}"))),
            load.greyed(state.is_none()).with(when.unwrap_or("Empty".into())),
            Row::back(),
        ];
        Page::new(&format!("Slot {slot}"), rows)
    }

    fn autosaves(&self) -> Page {
        let states = &self.facts.states;
        let paused = states.paused && self.value("autosave") != "0";
        let mut rows: Vec<Row> = (!paused).then(|| self.setting("autosave")).into_iter().collect();
        for (n, state) in &states.autos {
            let hint = "Undo load state returns here.";
            let mut row = Row::new(RowId::State(Place::Auto(*n)), "Load autosave", Kind::Do, hint).shows(Place::Auto(*n));
            row.detail = self.when(state);
            row.tag = if state.other { OTHER_COPY_TAG.into() } else { String::new() };
            rows.push(row);
        }
        let mut text = Vec::new();
        if paused {
            text.push(Block::Words(OTHER_COPY_PAUSED.into()));
        }
        if states.autos.is_empty() {
            text.push(Block::Words("No autosave yet.".into()));
        }
        Page::new("Autosave", rows).says(text)
    }

    fn speed(&self) -> Page {
        let mut rows = ["rewind", "gameSpeed", "fastButton", "fastSpeed"].map(|key| self.setting(key)).to_vec();
        rows.extend(self.setting_if("skipOpening"));
        Page::new("Speed and rewind", rows)
    }

    fn tweaks(&self) -> Page {
        let game = &self.facts.game;
        if game.tweaks.is_empty() {
            return Page::new("Tweaks", Vec::new()).says(vec![Block::Words(tweaks::NONE_YET.into())]);
        }
        let mut rows = Vec::new();
        let mut refused = Vec::new();
        for (n, tweak) in game.tweaks.iter().enumerate() {
            let unfit = game.refused.contains(&tweak.id);
            if unfit {
                refused.push(tweak.label);
            }
            let value = if unfit { "off" } else { tweak.value(self.program.settings(), &game.traits) };
            let choices = tweak.choices();
            let mut hint: String = if unfit { tweaks::REFUSED.into() } else { self.tweak_hint(tweak.hint) };
            // Off, with one alternative: the text is about that choice, so it is named. A text with a key in it stays.
            if let [_, (_, label)] = choices[..] {
                if !unfit && value == "off" && !tweak.hint.contains('{') && !hint.starts_with(&format!("{label}:")) {
                    hint = format!("{label}: {hint}");
                }
            }
            rows.push(Row::choice(RowId::Tweak(n), tweak.label, &choices, value, &hint).greyed(unfit));
        }
        let mut text = vec![Block::Words(tweaks::ABOUT.into())];
        if !refused.is_empty() {
            // Greyed rows cannot have the focus, which would show their help, so the reason is given here.
            let why = tweaks::REFUSED.trim_end_matches('.');
            text.push(Block::Words(format!("{why}: {}.", refused.join(", "))));
        }
        Page::new("Tweaks", under_game(rows, &game.title)).says(text)
    }

    /// A Tweak's hint with each "{X}" replaced by the key or button for X.
    fn tweak_hint(&self, hint: &str) -> String {
        let mut out = String::new();
        let mut rest = hint;
        while let Some((before, after)) = rest.split_once('{') {
            let Some((name, after)) = after.split_once('}') else { break };
            out += before;
            let game = &self.facts.game;
            // By the name it has in that list.
            let listed = if has_letter(name, game) { format!("MD {name}") } else { action_name(name, game) };
            out += &self.ways(name).unwrap_or_else(|| format!("{UNASSIGNED} ({listed} in Controls > Game buttons)"));
            rest = after;
        }
        out + rest
    }

    /// The open question, with the answer that changes nothing first.
    fn question(&self) -> Page {
        let Some(asking) = self.asking else { return Page::default() };
        let rows = vec![Row::action(Do::Cancel, &asking.no, ""), Row::action(Do::Yes, &asking.yes, "")];
        let text = if asking.body.is_empty() { Vec::new() } else { vec![Block::Words(asking.body.clone())] };
        Page::new(&asking.title, rows).says(text)
    }
}
