// SPDX-License-Identifier: GPL-3.0-only
//! Enhancements reads the running copy's options from their original pages.

use super::View;
use crate::layouts::Layout;
use crate::rows::{Block, Kind, Page, PageId, Row, RowId};
use mdprogram::settings::{setting, When};
use mdprogram::tweaks;

/// The settings of the Display page that depend on the game, in its order. All but the dashboard need a wider picture.
pub(crate) const PICTURE: [&str; 9] = ["view", "zoom", "hudZoom", "unexplored", "panelright", "worldZoom", "worldZoomLevel", "panels", "margin"];

/// A row of Enhancements in its parts. The tab, the page behind the row and the tables of the players' guides are all
/// made from these.
#[derive(Clone, Debug)]
pub struct Feature {
    /// Stable, and unique in its game: the kind (`tweak/`, `own/`, `setting/`, `panel/`, `added/`) and the source's name.
    pub id: String,
    pub label: String,
    /// When it applies, or that this copy cannot have it. Empty where the row shows only the present choice.
    pub when: String,
    /// What is chosen at this moment. It belongs to the player: a guide has it only from a first start, as the default.
    pub state: Option<String>,
    /// Why the choice does not count now. The row shows it in place of the choice.
    pub note: Option<String>,
    /// The labels of all the choices, in the menu's order.
    pub choices: Vec<String>,
    /// What it does.
    pub what: String,
    /// The row's help text, where that is not `what`.
    pub help: Option<String>,
    /// What the page about it says, where that is not `what` alone.
    about: Vec<String>,
    /// The owning page and its row; none for what has no page of its own or is not available.
    owner: Option<(PageId, RowId)>,
}

impl Feature {
    /// The text at the right of the row.
    pub fn value(&self) -> String {
        if let Some(note) = &self.note {
            return note.clone();
        }
        match &self.state {
            Some(state) if self.when.is_empty() => state.clone(),
            Some(state) => format!("{} · {state}", self.when),
            None => self.when.clone(),
        }
    }

    /// The paragraphs of the page about it.
    pub fn explained(&self) -> Vec<String> {
        if self.about.is_empty() { vec![self.what.clone()] } else { self.about.clone() }
    }
}

impl View<'_> {
    /// A row of another page, listed here too.
    fn feature(&self, page: PageId, row: &Row) -> Feature {
        let game = &self.facts.game;
        let id = match &row.id {
            RowId::Tweak(n) => format!("tweak/{}", game.tweaks[*n].id),
            RowId::Own(n) => format!("own/{}", game.own[*n].kept),
            RowId::Setting(key) => format!("setting/{key}"),
            // None of these is listed.
            other => format!("{other:?}"),
        };
        let (choices, state): (Vec<String>, Option<String>) = match &row.kind {
            Kind::Choice(all, at) => (all.iter().map(|(_, words)| words.clone()).collect(), all.get(*at).map(|(_, words)| words.clone())),
            _ => (Vec::new(), None),
        };
        Feature {
            id,
            label: row.label.clone(),
            when: String::new(),
            state,
            note: None,
            choices,
            what: row.hint.clone(),
            help: None,
            about: Vec::new(),
            owner: Some((page, row.id.clone())),
        }
    }

    /// The features by kind. A row's place in the whole list is its id on the page.
    pub(crate) fn listed(&self) -> [Vec<Feature>; 6] {
        let game = &self.facts.game;
        let gameplay = self.tweaks().rows.into_iter().map(|row| {
            let mut feature = self.feature(PageId::Tweaks, &row);
            // A greyed Tweak does not fit this copy, whatever is chosen.
            if let (true, RowId::Tweak(n)) = (row.greyed, &row.id) {
                feature.when = tweaks::REFUSED.into();
                feature.state = None;
                feature.choices.clear();
                feature.what = self.tweak_hint(game.tweaks[*n].hint);
                feature.help = Some(tweaks::REFUSED.into());
                feature.about = vec![feature.what.clone(), tweaks::REFUSED.into()];
                feature.owner = None;
            }
            feature
        });
        // The game's own rows, and the general ones that stand there only for some games.
        let own = self.second_screen().rows.into_iter().filter(|row| match row.id {
            RowId::Own(_) => true,
            RowId::Setting(key) => setting(key).when == When::TallTable,
            _ => false,
        });
        let mut own: Vec<Feature> = own.map(|row| self.feature(PageId::SecondScreen, &row)).collect();
        own.extend(self.slow_down_row().map(|row| self.feature(PageId::Game, &row)));
        own.extend(self.setting_if("skipOpening").map(|row| self.feature(PageId::Speed, &row)));
        own.extend(self.setting_if("rightStick").map(|row| self.feature(PageId::Controls, &row)));
        let place = self.where_panels_show();
        // In the game's words and order, whether they are up or not: a page's title can change with the scene.
        let told = game.panel_lines.iter().map(|line| Feature {
            id: format!("panel/{}", line.id),
            label: line.label.clone(),
            when: line.when.clone(),
            state: None,
            note: None,
            choices: Vec::new(),
            what: line.what.clone(),
            help: None,
            about: vec![line.what.clone(), format!("When: {}.", line.when), place.clone()],
            owner: None,
        });
        // Those that are up and of which the game says nothing.
        let untold = game.panels.iter().filter(|(id, _)| !game.panel_lines.iter().any(|line| line.id == *id));
        let untold = untold.map(|(id, title)| Feature {
            id: format!("panel/{id}"),
            label: title.clone(),
            when: "Panel".into(),
            state: None,
            note: None,
            choices: Vec::new(),
            what: place.clone(),
            help: None,
            about: Vec::new(),
            owner: None,
        });
        let wide = self.has(When::Wide);
        let keys = PICTURE.into_iter().filter(|key| wide || *key == "margin");
        let picture = keys.filter_map(|key| self.setting_if(key)).map(|row| {
            let mut feature = self.feature(PageId::Display, &row);
            if row.id == RowId::Setting("worldZoomLevel") && self.value("worldZoom") != "on" {
                feature.note = Some("Auto zoom is off".into());
                feature.about = vec![row.hint.clone(), "Applies when Auto zoom on world map is on.".into()];
                feature.owner = None;
            }
            feature
        });
        // These have no page to open, so they get one about them.
        let input = self.tap_row().into_iter().chain(self.typing_row());
        let input = input.map(|row| Feature { owner: None, ..self.feature(PageId::Enhancements, &row) });
        let added = game.added.iter().map(|added| Feature {
            id: format!("added/{}", added.key),
            label: added.label.clone(),
            when: added.when.clone(),
            state: added.chosen.clone(),
            note: None,
            choices: Vec::new(),
            what: added.what.clone(),
            help: None,
            about: vec![added.what.clone(), format!("When: {}.", added.when)],
            owner: None,
        });
        [gameplay.collect(), own, told.chain(untold).collect(), picture.collect(), input.collect(), added.collect()]
    }

    /// Where panels appear on this device. It does not say that they are on, and names no buttons: a player can change them.
    fn where_panels_show(&self) -> String {
        let device = &self.facts.device;
        if device.starting.second_display {
            return "Panels can show on the second screen (Display > Second screen) or open over the game.".into();
        }
        let over = "Panels open over the game.";
        let column = Layout::offered(device.shape, self.screen.0, self.screen.1).len() > 1 && !self.without("beside");
        if column { format!("{over} Display > Layout can put them beside it.") } else { over.into() }
    }

    pub(super) fn enhancements(&self) -> Page {
        let mut rows: Vec<Row> = Vec::new();
        for kind in self.listed() {
            let first = rows.len();
            for feature in kind {
                let n = rows.len();
                let (page, on) = match &feature.owner {
                    Some((page, on)) => (*page, Some(on.clone())),
                    None => (PageId::FeatureInfo(n), None),
                };
                let help = feature.help.as_ref().unwrap_or(&feature.what);
                let mut row = Row::new(RowId::Feature(n), &feature.label, Kind::Open(page), help).with(feature.value());
                row.opens_on = on;
                rows.push(row);
            }
            // Draws a divider above each kind.
            if let Some(row) = rows.get_mut(first) {
                row.group = Some(String::new());
            }
        }
        let title = &self.facts.game.title;
        if rows.is_empty() {
            let none = Block::Words("No enhancements listed for this copy.".into());
            return Page::new(title, vec![Row::back()]).says(vec![none]);
        }
        Page::new(title, rows)
    }

    pub(super) fn feature_info(&self, n: usize) -> Page {
        let Some(feature) = self.listed().into_iter().flatten().nth(n) else {
            return Page::new("Enhancements", vec![Row::back()]);
        };
        Page::new(&feature.label, vec![Row::back()]).says(feature.explained().into_iter().map(Block::Words).collect())
    }
}
