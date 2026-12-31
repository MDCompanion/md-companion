// SPDX-License-Identifier: GPL-3.0-only
//! The Advanced pages: help, About, folders, the console and diagnostics.

use super::View;
use crate::facts::Facts;
use crate::licences::WORKS;
use crate::rows::{Block, Do, Page, PageId, Row};
use crate::words::strong;

/// The text of the About page.
pub fn about(facts: &Facts) -> Vec<Block> {
    let device = &facts.device;
    #[cfg(target_os = "android")]
    let or_else = if facts.folder.bios.is_some() { ", which is checked first, or choose another under Add games > BIOS folder" } else { "" };
    [
        format!("{} · Version {}", strong("MD Companion"), device.version),
        device.stopped.clone(),
        "Use your own Mega Drive / Genesis ROMs. No games included.".into(),
        "The in-game Enhancements tab lists extras for your copy, such as widescreen, companion panels or optional Tweaks.".into(),
        #[cfg(target_os = "android")]
        format!("For Sega CD, use a .cue and all its tracks, loose or in one ZIP. Put your unzipped 128 KB BIOS (.bin) for the disc's region in the ROM folder{or_else}."),
        "Licence: GNU General Public License, version 3 (GPLv3). See Licences for the full terms and third-party notices.".into(),
    ]
    .into_iter()
    .filter(|words| !words.is_empty())
    .map(Block::Words)
    .collect()
}

impl View<'_> {
    pub(super) fn advanced(&self) -> Page {
        let mut rows = vec![Row::open(PageId::Help, "Help", "Menu, controls, saves and display."), Row::open(PageId::About, "About", "Version and licences.")];
        if self.facts.device.places.is_some() {
            rows.push(Row::open(PageId::Folders, "Folders", "ROM, save and settings locations."));
        }
        rows.extend([
            self.setting("console").under("Console"),
            self.setting("cpuSpeed"),
            self.setting("log").under("Diagnostics"),
            self.setting("input"),
            self.setting("fps"),
        ]);
        rows.extend(self.setting_if("gpu"));
        rows.push(Row::open(PageId::TestReport, "Test report", "Mark glitches and save a report."));
        rows.extend(["secondScreenWay", "secondScreenEdgeCheck"].into_iter().filter_map(|key| self.setting_if(key)));
        Page::new("Advanced", rows)
    }

    pub(super) fn about(&self) -> Page {
        let licences = Row::open(PageId::Licences, "Licences", "");
        Page::new("About", vec![licences, Row::back()]).says(about(self.facts))
    }

    pub(super) fn licences(&self) -> Page {
        let row = |(n, work): (usize, &crate::licences::Work)| Row::open(PageId::Licence(n), work.name, "").with(work.licence);
        Page::new("Licences", WORKS.iter().enumerate().map(row).chain([Row::back()]).collect())
    }

    pub(super) fn licence(&self, n: usize) -> Page {
        WORKS.get(n).map_or_else(Page::default, |work| Page::new(work.name, vec![Row::back()]).says(work.words()))
    }

    pub(super) fn folders(&self) -> Page {
        let empty = Default::default();
        let places = self.facts.device.places.as_ref().unwrap_or(&empty);
        let fixed = self.pad_words();
        let names = [
            ("ROMs", "Game files."),
            ("Saves", "Saves, save states, autosaves and panel records."),
            ("Settings", "Settings, window position and layouts."),
        ];
        let mut rows: Vec<Row> = Vec::new();
        for (n, (name, what)) in names.into_iter().enumerate() {
            let move_it = ". Copy to an empty folder. The originals stay here.";
            let hint = format!("{what} {}{}", places[n], if fixed { "" } else { move_it });
            rows.push(Row::action(Do::MovePlace(n), name, &hint).with(places[n].clone()).greyed(fixed));
        }
        let file = strong(&places[3]);
        let text = if fixed {
            format!("Edit {file} on a PC or in desktop mode, then restart.")
        } else {
            let hint = "Edit folders and defaults, then restart.";
            rows.push(Row::action(Do::OpenPlaces, "Open the settings file", hint));
            format!("Settings file: {file}.")
        };
        Page::new("Folders", rows).says(vec![Block::Words(text)])
    }

    pub(super) fn test_report(&self) -> Page {
        let marks = self.facts.play.marks;
        let mark = if self.pad_words() { "Mark a glitch in this session." } else { "Press F6 during play to mark a glitch." };
        let save = if self.facts.device.picks { "Choose where to save the text file." } else { "Save a text file in the app folder." };
        let rows = vec![
            Row::action(Do::Mark, "Mark this moment", mark).with(if marks > 0 { format!("{marks} so far") } else { String::new() }),
            Row::action(Do::SaveReport, "Save report", save),
            self.setting("markbutton"),
            Row::back(),
        ];
        let text = "Includes device, settings, speed, recent events and 15 seconds before each mark. Excludes game data, saves and folder names. Check for game filenames before sharing.";
        Page::new("Test report", rows).says(vec![Block::Words(text.into())])
    }
}
