// SPDX-License-Identifier: GPL-3.0-only
//! The Display pages: view, screens and panels, the picture, then the game's own rows.

use super::{View, OFF_ON, UNASSIGNED};
use crate::facts::Program;
use crate::layouts::{fill, Fill, Layout, CYCLE, PLACES};
use crate::rows::{under_game, Block, Do, Kind, Page, PageId, Row, RowId};
use mdprogram::settings::{LayoutKeys, When};

/// What the two places show.
pub fn fills_of(program: &dyn Program) -> [Option<Fill>; 2] {
    let facts = program.facts();
    let keys = LayoutKeys::of(&facts.game.traits.id, facts.device.shape);
    let kept = program.settings().raw(&keys.places).unwrap_or("");
    let mut chosen = kept.split(',');
    let chosen = [chosen.next().unwrap_or(""), chosen.next().unwrap_or("")];
    let panels: Vec<&str> = facts.game.panels.iter().map(|(id, _)| id.as_str()).collect();
    fill(&panels, facts.game.quick_panel.as_deref(), chosen)
}

impl View<'_> {
    pub(super) fn display(&self) -> Page {
        let game = &self.facts.game;
        let mut rows: Vec<Row> = ["view", "zoom", "hudZoom"].into_iter().filter_map(|key| self.setting_if(key)).collect();
        // Read the choice the submenu can actually show, including its fallback on this screen.
        let panels = self.second_screen();
        let location = match panels.rows.first() {
            Some(Row { id: RowId::Panels, kind: Kind::Choice(choices, at), .. }) => choices.get(*at),
            _ => None,
        };
        let (place, hint) = match location {
            Some((value, _)) if value == "second" => ("Auto", "Auto uses the second screen when available."),
            Some((_, label)) => (label.as_str(), "Choose panel location and style."),
            None if panels.rows.is_empty() => ("No panels yet", ""),
            None => ("", "Choose panel style."),
        };
        let mut second = Row::open(PageId::SecondScreen, "Second screen", hint).with(place).greyed(panels.rows.is_empty());
        second.group = (!rows.is_empty()).then(|| "Screens and panels".into());
        rows.push(second);
        let pause = if self.value("overPause") == "run" { "Play with panels" } else { "Pause with panels" };
        rows.push(Row::open(PageId::SingleScreen, "Single screen", "Panel shortcuts and pause options.").with(pause));
        rows.extend(self.layout_row());
        let full = if self.pad_words() { "" } else { "Press F11, Alt+Enter or double-click the game." };
        let on = if self.facts.device.full_screen { "on" } else { "off" };
        let mut picture = Vec::new();
        if !self.without("fullScreen") {
            picture.push(Row::choice(RowId::FullScreen, "Full screen", &OFF_ON, on, full));
        }
        picture.extend(["scaling", "shape", "filter", "effect"].map(|key| self.setting(key)));
        picture[0].group = Some("Picture".into());
        rows.append(&mut picture);
        rows.push(self.setting("strength").greyed(self.value("effect") == "none"));
        rows.extend(["sprites", "evenScroll", "messages"].into_iter().filter_map(|key| self.setting_if(key)));
        let own = ["unexplored", "panelright", "worldZoom", "worldZoomLevel", "panels", "margin", "refreshRate", "screenSleep"];
        let wide = self.has(When::Wide);
        let own = own.into_iter().filter(|key| wide || matches!(*key, "margin" | "refreshRate" | "screenSleep"));
        let own = own.filter_map(|key| {
            let row = self.setting_if(key)?;
            Some(row.greyed(key == "worldZoomLevel" && self.value("worldZoom") != "on"))
        });
        rows.extend(under_game(own.collect(), &game.title));
        Page::new("Display", rows)
    }

    fn offered(&self) -> Vec<Layout> {
        Layout::offered(self.facts.device.shape, self.screen.0, self.screen.1)
    }

    /// The layout in effect: Game alone where the screen does not offer the one stored for the game. Also returns the stored
    /// value of a column that the screen does not offer but the Second screen page does.
    fn layout_now(&self, offered: &[Layout]) -> (Layout, Option<String>) {
        let kept = self.program.settings().layout(&self.facts.game.traits.id, self.facts.device.shape);
        let layout = Layout::of(kept);
        if offered.contains(&layout) {
            return (layout, None);
        }
        (Layout::Alone, (!self.without("beside")).then(|| kept.to_string()))
    }

    /// The Layout row; none when its page would have nothing to choose or to reset.
    fn layout_row(&self) -> Option<Row> {
        if !self.has(When::Panels) {
            return None;
        }
        let offered = self.offered();
        let (shown, beside) = self.layout_now(&offered);
        if offered.len() < 2 && beside.is_none() {
            return None;
        }
        let hint = "Show panels beside the game or over it.";
        Some(Row::open(PageId::Layout, "Layout", hint).with(if beside.is_some() { "Beside the game" } else { shown.name() }))
    }

    pub(super) fn single_screen(&self) -> Vec<Row> {
        let mut pause = self.setting("overPause");
        pause.hint.push_str(" If a panel over the game pauses play, close it after choosing a game command.");
        let mut rows = vec![pause];
        rows.extend(self.setting_if("overTabs").map(|mut row| {
            // "on" stands for a small button per panel, which not every game has.
            if let (false, Kind::Choice(choices, at)) = (self.facts.game.traits.squares, &mut row.kind) {
                choices.retain(|(value, _)| value != "on");
                *at = at.saturating_sub(1);
            }
            row
        }));
        rows
    }

    pub(super) fn second_screen(&self) -> Page {
        let device = &self.facts.device;
        let game = &self.facts.game;
        let panels = self.has(When::Panels);
        let third = self.offered().contains(&Layout::Third) && !self.without("beside");
        let mut places = vec![("hidden", "Hidden")];
        let mut hints = vec!["Show the game alone.".to_string()];
        if panels && !self.without("beside") {
            places.push(("beside", "Beside the game"));
            let key = self.key("companion").map_or(String::new(), |key| format!(" ({key} shows or hides it)"));
            hints.push(format!("Show a column beside the game{key}."));
        }
        if panels && third {
            places.push(("third", "Wide column"));
            hints.push("Stack two panels in a third of the screen. The game shrinks to fit.".into());
        }
        if panels && device.windows {
            places.push(("window", "In its own window"));
            hints.push("Move the panel window to another monitor. Close it to bring panels back.".into());
        }
        if device.android {
            places.push(("second", "On the second screen"));
            hints.push("Show panels, saves and Tweaks on the smaller screen. Hidden on single screens.".into());
        }
        let mut rows = Vec::new();
        if places.len() > 1 {
            let kept = self.program.settings().panels_place(&game.traits, device.shape, device.starting, device.android);
            let selected = places.iter().position(|(value, _)| *value == kept).unwrap_or(0);
            rows.push(Row::choice(RowId::Panels, "Panels", &places, places[selected].0, &hints[selected]));
        }
        let own = |(n, own): (usize, &mdprogram::settings::OwnSetting)| {
            Row::choice(RowId::Own(n), &own.label, &own.choices, &self.program.settings().get_own(own), &own.hint)
        };
        let (themes, others): (Vec<_>, Vec<_>) = game.own.iter().enumerate().partition(|(_, s)| s.kept.ends_with(".panelStyle"));
        rows.extend(themes.into_iter().map(own));
        let mut others: Vec<Row> = others.into_iter().map(own).collect();
        if device.starting.second_display {
            others.extend(["tall", "tallGap", "tallSize"].into_iter().filter_map(|key| self.setting_if(key)));
        }
        rows.extend(under_game(others, &game.title));
        Page::new("Second screen", rows)
    }

    pub(super) fn layout(&self) -> Page {
        let game = &self.facts.game;
        let settings = self.program.settings();
        let keys = LayoutKeys::of(&game.traits.id, self.facts.device.shape);
        let offered = self.offered();
        let (shown, beside) = self.layout_now(&offered);
        let mut choices: Vec<(&str, &str)> = offered.iter().map(|l| (l.kept(), l.name())).collect();
        if let Some(kept) = &beside {
            choices.push((kept, "Beside the game"));
        }
        let hint = "Choose a column to keep panels visible beside the game.";
        let mut rows = vec![Row::choice(RowId::Layout, "Layout", &choices, beside.as_deref().unwrap_or(shown.kept()), hint)];
        if shown != Layout::Alone {
            let mut panels = game.panels.clone();
            panels.push((CYCLE.into(), "Cycling".into()));
            let mut first = true;
            for (n, fill) in fills_of(self.program).iter().enumerate() {
                let Some(fill) = fill else { continue };
                let hint = "Pin a panel or cycle through unpinned panels. Only one place can cycle.";
                let mut row = Row::choice(RowId::LayoutPlace(n), PLACES[n], &panels, fill.kept(), hint);
                row.group = std::mem::take(&mut first).then(|| "Places".into());
                rows.push(row);
            }
            let side = settings.raw(&keys.side).unwrap_or("right");
            let letters = settings.raw(&keys.letters).unwrap_or("normal");
            rows.push(Row::choice(
                RowId::LayoutSide,
                "Panels side",
                &[("right", "Right"), ("left", "Left")],
                side,
                "Move the panel column.",
            ));
            let sizes = [("small", "Small"), ("normal", "Normal"), ("large", "Large")];
            let hint = "Applies to all games on this screen shape. Normal matches a handheld's second screen.";
            let letters = if sizes.iter().any(|(v, _)| *v == letters) { letters } else { "normal" };
            rows.push(Row::choice(RowId::LayoutLetters, "Panel text size", &sizes, letters, hint));
        }
        rows.push(Row::action(Do::ResetLayout, "Reset this game's layout", "Restore the default for this screen shape."));
        let [before, after] = ["panelPrev", "panelNext"].map(|action| self.on_pad(action));
        let cycle = if [&before, &after].iter().any(|way| *way == UNASSIGNED) { String::new() } else { format!("{before} and {after} cycle through unpinned panels. ") };
        let text = format!("{cycle}{}", self.panels_how());
        Page::new("Layout", rows).says(vec![Block::Words(text)])
    }
}
