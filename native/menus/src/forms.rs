// SPDX-License-Identifier: GPL-3.0-only
//! The pages beside the game list and the dialogs over it: one column of lines, in which up and down move the focus.

use crate::facts::{Chosen, File, Folder, Program};
use crate::licences::WORKS;
use crate::pages::about;
use crate::rows::Block;
use crate::words::many;
use mdprogram::gamelist::{GameList, Press, SORTS};
use mdui::thousands;
use std::collections::BTreeSet;

/// How many rows the shoulder buttons and Page Up and Page Down move.
pub const FAR: usize = 10;

#[derive(Clone, Debug, PartialEq)]
pub enum Form {
    Add,
    Saves,
    About,
    Licences,
    /// One licence text, by its index in `licences::WORKS`.
    Licence(usize),
    /// The list's own menu.
    Menu,
    Copies(String),
    Remove(String),
    RemoveSure { game: String, saves_too: bool },
    Quit,
    StopSavesFolder,
    /// The ROM folder's files, to tick.
    Files,
    /// Back gives the last answer.
    Asked { title: String, body: String, answers: Vec<Answer> },
}

/// An answer to a question of the program's: `Chosen::Answer` with this number.
#[derive(Clone, Debug, PartialEq)]
pub struct Answer {
    pub number: u32,
    pub yes: bool,
    pub words: String,
    pub detail: String,
}

/// What a line does.
#[derive(Clone, Debug, PartialEq)]
pub enum Does {
    Nothing,
    Open(Form),
    Tell(Chosen),
    /// As `Tell`, and closes the dialog.
    TellAndClose(Chosen),
    Back,
    ToGames,
    Sort,
    AddFiles,
    TickSaves,
    /// The text box that narrows the list of files.
    Box,
    LikelyOnly,
    TickShown,
    Up,
    Into(String),
    Tick(String),
    AddTicked,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    pub does: Does,
    pub label: String,
    pub detail: String,
    pub primary: bool,
    /// A note in another colour, such as "Name match".
    pub note: String,
    pub tick: Option<bool>,
    /// For a message that cannot be pressed: whether it reports success.
    pub good: Option<bool>,
}

impl Line {
    pub(crate) fn new(does: Does, label: impl Into<String>, detail: impl Into<String>) -> Line {
        Line { does, label: label.into(), detail: detail.into(), primary: false, note: String::new(), tick: None, good: None }
    }

    fn words(label: &str, good: bool) -> Line {
        Line { good: Some(good), ..Line::new(Does::Nothing, label, "") }
    }
}

#[derive(Clone, Debug, Default)]
pub struct Sheet {
    pub title: String,
    pub text: Vec<Block>,
    /// In one row above the lines; on a page, above its text.
    pub tools: Vec<Line>,
    pub lines: Vec<Line>,
    /// In one row below the lines.
    pub buttons: Vec<Line>,
    /// A message below everything else.
    pub said: String,
    /// The label for going back; none where there is no way back.
    pub back: Option<&'static str>,
    /// What Start does, where it does not choose a line.
    pub start: Option<String>,
}

impl Sheet {
    pub fn all(&self) -> impl Iterator<Item = &Line> {
        self.tools.iter().chain(&self.lines).chain(&self.buttons)
    }

    pub fn line(&self, at: usize) -> Option<&Line> {
        self.all().nth(at)
    }

    /// Indexes of the lines that can have the focus.
    pub fn stops(&self) -> Vec<usize> {
        self.all().enumerate().filter(|(_, l)| l.does != Does::Nothing).map(|(n, _)| n).collect()
    }
}

/// Which files of the ROM folder are shown and ticked.
#[derive(Default)]
pub struct Files {
    pub ticked: BTreeSet<String>,
    /// The open folder, relative to the ROM folder and with a slash at its end, or "".
    dir: String,
    likely_only: bool,
    pub text: String,
    /// The grid of letters while it is open: a search over an empty list, used for its keys and its text.
    pub letters: Option<GameList>,
}

impl Files {
    fn plain(&self) -> bool {
        self.text.trim().is_empty() && !self.likely_only
    }

    /// The folders and files in the open folder. With a search text, or with likely files only, it is all matching files in
    /// that folder and below it.
    fn view<'f>(&self, folder: &'f Folder) -> (Vec<(&'f str, usize)>, Vec<&'f File>) {
        let inside = folder.files.iter().filter(|f| f.path.starts_with(&self.dir));
        if !self.plain() {
            let text = self.text.to_lowercase();
            let wanted = |f: &&File| {
                let path = f.path.to_lowercase();
                text.split_whitespace().all(|word| path.contains(word)) && (f.likely || !self.likely_only)
            };
            return (Vec::new(), inside.filter(wanted).collect());
        }
        let (mut dirs, mut files): (Vec<(&str, usize)>, Vec<&File>) = Default::default();
        for file in inside {
            match file.path[self.dir.len()..].split_once('/') {
                None => files.push(file),
                Some((dir, _)) => match dirs.iter_mut().find(|(name, _)| *name == dir) {
                    Some((_, n)) => *n += 1,
                    None => dirs.push((dir, 1)),
                },
            }
        }
        (dirs, files)
    }

    fn sheet(&self, folder: &Folder) -> Sheet {
        let (dirs, files) = self.view(folder);
        let slash = if folder.name.contains('\\') { "\\" } else { "/" };
        let mut title = folder.name.clone();
        for dir in self.dir.split_terminator('/') {
            title += slash;
            title += dir;
        }
        let mut lines = Vec::new();
        if !self.dir.is_empty() && self.plain() {
            lines.push(Line::new(Does::Up, "Up one folder", ""));
        }
        lines.extend(dirs.into_iter().map(|(name, n)| Line::new(Does::Into(name.into()), name, format!("Folder, {}", many(n, "game file")))));
        let all_ticked = !files.is_empty() && files.iter().all(|f| self.ticked.contains(&f.path));
        let shown = files.len();
        lines.extend(files.into_iter().map(|file| Line {
            note: if file.likely { "Name match".into() } else { String::new() },
            tick: Some(self.ticked.contains(&file.path)),
            ..Line::new(Does::Tick(file.path.clone()), &file.path[self.dir.len()..], size(file.size))
        }));
        if lines.is_empty() {
            lines.push(Line::new(Does::Nothing, "No game files match.", ""));
        }
        let ticked = thousands(self.ticked.len());
        Sheet {
            title,
            tools: vec![
                Line::new(Does::Box, if self.text.is_empty() { "Search by name" } else { &self.text }, ""),
                Line::new(Does::LikelyOnly, if self.likely_only { "Show all files" } else { "Name matches only" }, ""),
                Line::new(Does::TickShown, if all_ticked { "Untick all shown".into() } else { format!("Tick all shown ({})", thousands(shown)) }, ""),
            ],
            lines,
            buttons: vec![Line::new(Does::AddTicked, format!("Add selected ({ticked})"), ""), Line::new(Does::Back, "Cancel", "")],
            back: Some("Cancel"),
            start: Some(if self.ticked.is_empty() { String::new() } else { format!("Add {ticked}") }),
            ..Sheet::default()
        }
    }

    /// Passes a press to the grid of letters, if it is open.
    pub fn letters_press(&mut self, press: Press) {
        if let Some(letters) = &mut self.letters {
            letters.press(press, false);
            self.text = letters.query().into();
        }
    }

    pub fn open_letters(&mut self) {
        let mut letters = GameList::new(Vec::new(), None, Default::default(), None, None);
        letters.press(Press::Search, false);
        letters.find(&self.text.to_uppercase(), false);
        self.letters = Some(letters);
    }

    pub fn tick(&mut self, path: &str) {
        if !self.ticked.remove(path) {
            self.ticked.insert(path.into());
        }
    }

    pub fn tick_shown(&mut self, folder: &Folder) {
        let shown: Vec<String> = self.view(folder).1.iter().map(|f| f.path.clone()).collect();
        if shown.iter().all(|path| self.ticked.contains(path)) {
            for path in &shown {
                self.ticked.remove(path);
            }
        } else {
            self.ticked.extend(shown);
        }
    }

    pub fn likely_only(&mut self) {
        self.likely_only = !self.likely_only;
    }

    pub fn enter(&mut self, dir: &str) {
        self.dir += dir;
        self.dir.push('/');
    }

    pub fn up(&mut self) {
        self.dir.pop();
        self.dir.truncate(self.dir.rfind('/').map_or(0, |at| at + 1));
    }
}

fn size(bytes: u64) -> String {
    if bytes >= 1 << 20 { format!("{:.1} MB", bytes as f64 / f64::from(1 << 20)) } else { format!("{} KB", (bytes as f64 / 1024.0).round().max(1.0)) }
}

impl Form {
    /// A page of its own, not a dialog over another.
    pub fn is_page(&self) -> bool {
        matches!(self, Form::Add | Form::Saves | Form::About | Form::Licences | Form::Licence(_))
    }

    /// The page that this one was opened from, and the line that gets the focus there.
    pub fn before(&self) -> Option<(Form, usize)> {
        match self {
            Form::Licences => Some((Form::About, 0)),
            Form::Licence(n) => Some((Form::Licences, *n)),
            _ => None,
        }
    }

    pub fn sheet(&self, program: &dyn Program, files: &Files, sort: &str, first_add: Option<&str>) -> Sheet {
        let facts = program.facts();
        let have_games = !facts.list.games.is_empty();
        let title = |id: &str| facts.list.games.iter().find(|g| g.id == id).map_or(String::new(), |g| g.title.clone());
        let back_line = if have_games { Line::new(Does::ToGames, "Back", "") } else { Line::new(Does::Open(Form::Add), "Back", "") };
        let quit = Line::new(Does::Open(Form::Quit), "Quit app", "");
        let cancel = |words: &str| Line::new(Does::Back, words, "");
        match self {
            // The page hides the list and the line under it, for example why a file from a frontend did not open.
            Form::Add => {
                let another = facts.device.picks && facts.device.android && program.settings().raw("device.romFolder").is_some();
                let mut sheet = add(&facts.folder, have_games, facts.device.picks, quit, first_add, another);
                if facts.carry.older {
                    sheet.lines.insert(sheet.lines.len().saturating_sub(2), Line::new(
                        Does::Open(Form::Saves), "Saves", "Copy saves from the older app.",
                    ));
                }
                Sheet { said: facts.list.line.clone(), ..sheet }
            }
            #[cfg(windows)]
            Form::Saves if facts.carry.older => Sheet {
                title: "Saves".into(),
                lines: vec![
                    Line::new(Does::Tell(Chosen::CopyOlder), "Copy saves from the older app",
                        "Choose its folder or its Saves folder. Review the list before copying. The original stays unchanged."),
                    back_line, quit,
                ],
                said: facts.carry.said.clone(),
                back: Some("Back"),
                ..Sheet::default()
            },
            Form::Saves => {
                let carry = &facts.carry;
                let mut lines = vec![
                    Line::new(Does::Tell(Chosen::ExportSaves), "Export saves", "Back up before uninstalling. Game files aren't included."),
                    Line::new(
                        Does::Tell(Chosen::ImportSaves),
                        "Import saves",
                        "Choosing a file starts importing saves and settings right away. \
                         Older local saves may be replaced without asking. Saves missing from the backup stay.",
                    ),
                ];
                if carry.undo {
                    let detail = "Restores replaced saves. Keeps later progress and current settings.";
                    lines.push(Line::new(Does::Tell(Chosen::UndoImport), "Undo last import", detail));
                }
                if let Some(folder) = &carry.folder {
                    let (does, detail) = if folder.is_empty() {
                        (Does::Tell(Chosen::SavesFolder(true)), "Off".into())
                    } else {
                        (Does::Open(Form::StopSavesFolder), folder.clone())
                    };
                    lines.push(Line::new(does, "Sync folder", detail));
                }
                lines.extend([back_line, quit]);
                Sheet {
                    title: "Saves".into(),
                    lines,
                    said: carry.said.clone(),
                    back: Some("Back"),
                    ..Sheet::default()
                }
            }
            Form::About => {
                let licences = Line::new(Does::Open(Form::Licences), "Licences", "");
                let lines = vec![licences, back_line, quit];
                Sheet { title: "About".into(), text: about(facts), lines, back: Some("Back"), ..Sheet::default() }
            }
            Form::Licences => {
                let line = |(n, work): (usize, &crate::licences::Work)| Line::new(Does::Open(Form::Licence(n)), work.name, work.licence);
                let lines = WORKS.iter().enumerate().map(line).chain([Line::new(Does::Back, "Back", "")]).collect();
                Sheet { title: "Licences".into(), lines, back: Some("Back"), ..Sheet::default() }
            }
            Form::Licence(n) => {
                let Some(work) = WORKS.get(*n) else { return Sheet::default() };
                let tools = vec![Line::new(Does::Back, "Back", "")];
                Sheet { title: work.name.into(), text: work.words(), tools, back: Some("Back"), ..Sheet::default() }
            }
            Form::Menu => {
                let words = |kept: &str| SORTS.iter().find(|(v, _)| *v == kept).map_or("", |(_, w)| w);
                let other = if sort == "recent" { "title" } else { "recent" };
                let way = if facts.device.own_pad {
                    "Select + Start"
                } else if facts.device.touch {
                    "the menu icon"
                } else {
                    "Esc"
                };
                let mut lines = vec![
                    Line::new(Does::Open(Form::Add), "Add games", ""),
                    Line::new(Does::Open(Form::Saves), "Saves", ""),
                    Line::new(Does::Sort, format!("Sort: {}", words(sort)), format!("Change to {}", words(other))),
                    Line::new(Does::Tell(Chosen::CheckUpdates), "Check for updates", format!("Installed {}", facts.device.version)),
                    Line::new(Does::Open(Form::About), "About", ""),
                    quit,
                    cancel("Back"),
                ];
                lines.retain(|line| facts.device.picks || facts.carry.older || line.does != Does::Open(Form::Saves));
                lines.retain(|line| facts.device.updates || line.does != Does::Tell(Chosen::CheckUpdates));
                Sheet {
                    title: "Menu".into(),
                    lines,
                    said: format!("Return from a game with {way}, then Change game."),
                    back: Some("Back"),
                    ..Sheet::default()
                }
            }
            Form::Copies(game) => {
                let copies = facts.list.copies.iter().find(|(id, _)| id == game).map_or(&[][..], |(_, c)| c);
                let copies = copies.iter().enumerate().map(|(n, words)| Line::new(Does::TellAndClose(Chosen::Play(game.clone(), n)), words, ""));
                Sheet {
                    title: format!("Which copy of {}?", title(game)),
                    lines: copies.chain([cancel("Back")]).collect(),
                    back: Some("Back"),
                    ..Sheet::default()
                }
            }
            Form::Remove(game) => Sheet {
                title: title(game),
                lines: vec![
                    Line::new(Does::Open(Form::RemoveSure { game: game.clone(), saves_too: false }), "Remove from list", ""),
                    cancel("Cancel"),
                ],
                back: Some("Back"),
                ..Sheet::default()
            },
            Form::RemoveSure { game, saves_too } => {
                let folder = facts.carry.folder.as_deref().is_some_and(|folder| !folder.is_empty());
                let shared = if folder { " Synced saves return when you add the game again." } else { "" };
                let effect = if *saves_too {
                    "Removing this game deletes local saves, states and companion records."
                } else {
                    "Leave the box unticked to keep saves, states and companion records."
                };
                let words = format!("Your ROM stays. {effect}{shared}");
                Sheet {
                    title: format!("Remove {} from the list?", title(game)),
                    text: vec![Block::Words(words)],
                    lines: vec![
                        Line { tick: Some(*saves_too), ..Line::new(Does::TickSaves, "Delete local saves and states", "") },
                        Line::new(Does::TellAndClose(Chosen::Remove { game: game.clone(), saves_too: *saves_too }), "Remove", ""),
                        cancel("Cancel"),
                    ],
                    back: Some("Back"),
                    ..Sheet::default()
                }
            }
            Form::Quit => Sheet {
                title: "Quit app?".into(),
                lines: vec![Line::new(Does::Tell(Chosen::Quit), "Quit app", ""), cancel("Cancel")],
                back: Some("Back"),
                ..Sheet::default()
            },
            Form::StopSavesFolder => {
                let folder = facts.carry.folder.as_deref().unwrap_or("");
                Sheet {
                    title: "Stop syncing saves?".into(),
                    text: vec![Block::Words(format!("Saves stay on this device and in {folder}."))],
                    lines: vec![Line::new(Does::TellAndClose(Chosen::SavesFolder(false)), "Stop syncing", ""), cancel("Cancel")],
                    back: Some("Back"),
                    ..Sheet::default()
                }
            }
            Form::Files => files.sheet(&facts.folder),
            Form::Asked { title, body, answers } => {
                let line = |a: &Answer| Line::new(Does::TellAndClose(Chosen::Answer(a.number, a.yes)), &a.words, &a.detail);
                let lines = answers.iter().map(line).collect();
                let text = if body.is_empty() { Vec::new() } else { vec![Block::Words(body.clone())] };
                Sheet { title: title.clone(), text, lines, back: Some("Back"), ..Sheet::default() }
            }
        }
    }

    /// The line that has the focus first: never one that removes something.
    pub fn start(&self, sheet: &Sheet) -> usize {
        let find = |does: &dyn Fn(&Does) -> bool| sheet.all().position(|l| does(&l.does));
        match self {
            Form::Add => {
                find(&|d| *d == Does::AddFiles).or_else(|| find(&|d| ![Does::Nothing, Does::Tell(Chosen::BiosFolder)].contains(d)))
            }
            Form::RemoveSure { .. } | Form::Quit | Form::StopSavesFolder => find(&|d| *d == Does::Back),
            Form::Asked { .. } => sheet.stops().last().copied(),
            // Past the message that a short window puts first.
            Form::Menu => find(&|d| *d != Does::Open(Form::Menu)),
            Form::Files => find(&|d| matches!(d, Does::Up | Does::Into(_) | Does::Tick(_))),
            _ => None,
        }
        .unwrap_or(0)
    }
}

/// Add games: the ROM folder, its files, and the result of adding them.
fn add(folder: &Folder, have_games: bool, picks: bool, quit: Line, first_add: Option<&str>, another: bool) -> Sheet {
    let mut sheet = Sheet { title: "Add games".into(), back: have_games.then_some("Back"), ..Sheet::default() };
    if let Some((done, all, name)) = &folder.adding {
        sheet.text = vec![Block::Words(format!("Adding {} of {}: {name}", thousands((done + 1).min(*all)), thousands(*all)))];
        sheet.lines = vec![Line::new(Does::Tell(Chosen::StopAdding), "Stop adding", "Games added so far stay.")];
        sheet.back = None;
        return sheet;
    }
    sheet.text = vec![Block::Words(if another {
        "Your ROM files stay unchanged. To restore access, choose the same folder again.".into()
    } else if picks {
        "Your ROM files stay unchanged.".into()
    } else if !cfg!(target_os = "windows") {
        format!("Put game files in {} on the memory card. The list includes all games there.", folder.name)
    } else if folder.files.is_empty() {
        format!(
            "Put ROMs like .md or .bin in {}. For Sega CD, keep the .cue and all tracks together, loose or in one ZIP. No CHD or standalone ISO.",
            folder.name
        )
    } else {
        format!("Put game files in {}.", folder.name)
    })];
    let chosen = !folder.name.is_empty();
    let fresh: Vec<&File> = folder.files.iter().filter(|f| f.fresh).collect();
    let likely: Vec<&&File> = fresh.iter().filter(|f| f.likely).collect();
    let paths = |files: &mut dyn Iterator<Item = &&File>| files.map(|f| f.path.clone()).collect::<Vec<_>>();
    let mut lines = Vec::new();
    if fresh.len() > 1 {
        let what = Chosen::Add(paths(&mut fresh.iter()));
        lines.push(Line::new(Does::Tell(what), format!("Add all {}", thousands(fresh.len())), "New files, including those in subfolders."));
    }
    if likely.len() > 1 && likely.len() < fresh.len() {
        let what = Chosen::Add(paths(&mut likely.iter().copied()));
        let detail = "Filenames match known titles. Files are checked when added.";
        lines.push(Line::new(Does::Tell(what), format!("Add {} name matches", thousands(likely.len())), detail));
    }
    if picks || !folder.files.is_empty() {
        let (label, detail) = if !chosen {
            ("Choose a ROM folder", "Includes subfolders. You choose which files to add.".into())
        } else if folder.reading {
            let reading = "Reading your ROM folder...";
            if folder.files.is_empty() { (reading, String::new()) } else { ("Add games", reading.into()) }
        } else if folder.files.is_empty() {
            let detail = if cfg!(target_os = "android") {
                "Try ROMs like .md or .bin. For Sega CD, use a .cue and all tracks, loose or in one ZIP. \
                 No CHD or standalone ISO. Choose another folder below."
            } else {
                "Choose another folder below."
            };
            ("No game files listed", detail.into())
        } else {
            ("Add games", format!("Select from {}.", many(folder.files.len(), "game file")))
        };
        lines.push(Line::new(Does::AddFiles, label, detail));
    }
    if picks {
        let (words, now) = if another {
            ("Add another ROM folder", folder.name.clone())
        } else if chosen {
            ("Change ROM folder", folder.name.clone())
        } else {
            ("Current folder", "None selected".into())
        };
        lines.push(Line::new(Does::Tell(Chosen::ChooseFolder), words, now));
    }
    if let Some(chosen) = &folder.bios {
        lines.push(Line::new(Does::Tell(Chosen::BiosFolder), "BIOS folder", chosen));
    }
    if let Some((words, good)) = &folder.bios_notice {
        lines.push(Line::words(words, *good));
    }
    if folder.opens_files {
        lines.push(Line::new(Does::Tell(Chosen::PlayOnce), "Play a file once", "Leave it off the list."));
    }
    let mut report = folder.report.as_slice();
    if let Some(count) = first_add.filter(|_| have_games) {
        sheet.tools.push(Line { primary: true, ..Line::new(Does::ToGames, "Go to game list", "") });
        sheet.tools.push(Line::words(count, true));
        if report.first().is_some_and(|(words, good)| *good && words == count) {
            report = &report[1..];
        }
    } else if have_games {
        lines.push(Line::new(Does::ToGames, "Back", ""));
    }
    lines.extend(report.iter().map(|(words, good)| Line::words(words, *good)));
    if picks {
        lines.push(Line::new(Does::Open(Form::Saves), "Import saves", "From an MD Companion backup."));
    }
    lines.push(Line::new(Does::Open(Form::About), "About", "Version and licences."));
    lines.push(quit);
    sheet.lines = lines;
    sheet
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_bios_folder_follows_the_rom_folder_and_never_has_the_focus_first() {
        let quit = || Line::new(Does::Open(Form::Quit), "Quit app", "");
        let mut folder = Folder { name: "ROMs".into(), opens_files: true, bios: Some("a · Choose again".into()), ..Folder::default() };
        let sheet = add(&folder, false, true, quit(), None, false);
        let at = |label: &str| sheet.lines.iter().position(|line| line.label == label).unwrap();
        assert_eq!([at("Change ROM folder"), at("Play a file once")], [at("BIOS folder") - 1, at("BIOS folder") + 1]);
        assert_eq!(sheet.lines[Form::Add.start(&sheet)].does, Does::AddFiles);
        // Where only this folder can be chosen.
        folder.opens_files = false;
        let sheet = add(&folder, false, false, quit(), None, false);
        assert_eq!([0, Form::Add.start(&sheet)].map(|at| sheet.lines[at].label.as_str()), ["BIOS folder", "About"]);
        folder.bios = None;
        assert!(add(&folder, false, true, quit(), None, false).lines.iter().all(|line| line.label != "BIOS folder"));
    }

    #[test]
    fn folders_open_one_by_one_and_a_search_looks_below_the_open_one() {
        let file = |path: &str| File { path: path.into(), size: 1, likely: path.contains("Quest"), fresh: true };
        let paths = ["Top.md", "Asia/Quest.md", "Asia/Japan/Quest 2.md", "Asia/Japan/Old/Kites.md", "Asia/Japan/Old/Quest 3.md", "Europe/Quest.md"];
        let folder = Folder { files: paths.map(file).to_vec(), ..Folder::default() };
        let mut files = Files::default();
        let seen = |files: &Files| {
            let (dirs, files) = files.view(&folder);
            (dirs, files.into_iter().map(|f| f.path.as_str()).collect::<Vec<_>>())
        };
        assert_eq!(seen(&files), (vec![("Asia", 4), ("Europe", 1)], vec!["Top.md"]));
        files.enter("Asia");
        files.enter("Japan");
        assert_eq!(seen(&files), (vec![("Old", 2)], vec!["Asia/Japan/Quest 2.md"]));
        files.text = "quest".into();
        assert_eq!(seen(&files), (vec![], vec!["Asia/Japan/Quest 2.md", "Asia/Japan/Old/Quest 3.md"]));
        // All that is shown is ticked, then unticked; what is not shown keeps its tick.
        files.tick("Top.md");
        files.tick_shown(&folder);
        assert_eq!(files.ticked.len(), 3);
        files.tick_shown(&folder);
        assert!(files.ticked.iter().eq(["Top.md"]));
        files.text.clear();
        files.likely_only();
        assert_eq!(seen(&files).1.len(), 2);
        files.likely_only();
        files.up();
        assert_eq!(seen(&files), (vec![("Japan", 3)], vec!["Asia/Quest.md"]));
        files.up();
        assert_eq!(seen(&files).0.len(), 2);
    }
}
