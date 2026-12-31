// SPDX-License-Identifier: GPL-3.0-only
//! Compares the rows with SETTINGS.txt and walks through the menu. All games here are made up.

#[path = "../tests/standin/mod.rs"]
mod standin;

use crate::facts::{AddedRow, PanelLine};
use crate::licences::WORKS;
use crate::pages::{View, PICTURE};
use crate::rows::{Block, Kind, PageId, Row, RowId, TABS};
use crate::{Chosen, ScreenSize, Menus, Program, Seen};
use crate::input::printed;
use mdprogram::keys::{pad_name, Keymap, Pad, Places};
use mdprogram::settings::{GameTraits, Page, Settings, When, ALL};
use standin::{desk, handheld, program, StandIn};

const WORDS: &str = include_str!("../../program/SETTINGS.txt");
const FLIP: ScreenSize = ScreenSize { width: 1920.0, height: 1080.0, ratio: 2.25 };

fn rows(program: &StandIn, id: PageId) -> Vec<Row> {
    View { program, facts: program.facts(), asking: None, waiting: None, screen: (3840, 2160) }.page(id).rows
}

/// The rows the document lists for a page: the text from its bold heading to the next one.
fn named(heading: &str) -> Vec<String> {
    let words = WORDS.replace("\r\n", "\n").replace("one row for each place (Top place, Bottom place)", "Top place · Bottom place");
    let menu = &words[words.find("## The menu").unwrap()..words.find("## Every setting").unwrap()];
    let from = menu.find(&format!("**{heading}**")).unwrap_or_else(|| panic!("no {heading}")) + heading.len() + 4;
    let rest = &menu[from..];
    let text = &rest[..rest.find("\n**").unwrap_or(rest.len())];
    // The tabs begin with a description in brackets.
    let text = if text.starts_with(" (") { &text[text.find(')').unwrap() + 1..] } else { text };
    let mut out = Vec::new();
    for line in text.replace("\n   ", " ").replace("\n1.", " ·").replace(['\n'], " ").split(" · ") {
        for line in line.split(['2', '3', '4', '5', '6']).flat_map(|part| part.split(". ")).flat_map(|part| part.split(" · ")) {
            let mut line = line.trim_matches([' ', ':', '.', '·']);
            // A group's name in italics, or "under the game's name".
            if let Some(after) = line.strip_prefix('*') {
                line = after.split_once('*').map_or(after, |(_, rest)| rest).trim();
            }
            line = line.strip_prefix("under the game's name").unwrap_or(line).trim_start_matches([':', ' ']);
            let line = line.split([':', '(', ',']).next().unwrap().trim();
            let line = line.strip_prefix("under the game's name ").unwrap_or(line);
            if !line.is_empty() {
                out.push(line.to_string());
            }
        }
    }
    out
}

#[test]
fn rows_and_their_order_are_those_of_the_document() {
    let tabs: Vec<_> = WORDS.lines().filter_map(|line| {
        let (name, _) = line.strip_prefix("**")?.split_once("** (")?;
        Some(name)
    }).collect();
    assert_eq!(tabs, ["Game", "Enhancements", "Display", "Controls", "Advanced"]);
    assert_eq!(tabs, TABS.map(|(_, name, _)| name));
    let android = program(handheld());
    let mut pc = program(desk());
    pc.settings.set_raw("psc.layout.made-up.monitor", Some("beside"));
    // What the document describes in words, and what the made-up game calls it.
    let same = |said: &str| match said {
        "its slow down on danger" => "Slow down on danger".into(),
        "Undo load state or Undo save state" => "Undo load state".into(),
        "its own rows" => "Guidance".into(),
        "tapping its menus" => "Tap the game's menus".into(),
        said => said.to_string(),
    };
    let pages = [
        ("Game", PageId::Game, &android),
        ("Game > Speed and rewind", PageId::Speed, &android),
        ("Display", PageId::Display, &android),
        ("Display > Second screen", PageId::SecondScreen, &android),
        ("Display > Single screen", PageId::SingleScreen, &android),
        ("Display > Layout", PageId::Layout, &pc),
        ("Controls", PageId::Controls, &android),
        ("Advanced", PageId::Advanced, &android),
    ];
    for (heading, id, program) in pages {
        let ours: Vec<String> = rows(program, id).iter().map(|r| r.label.clone()).collect();
        let theirs: Vec<String> = named(heading).iter().map(|said| same(said)).collect();
        // Our rows must follow the document's order; the document may have other text in between.
        let mut left = theirs.iter();
        for label in &ours {
            assert!(left.any(|said| said == label), "{heading}: {label} is not next in {theirs:?}\nours: {ours:?}");
        }
        // Every row the document names must exist, except what only other devices have.
        for said in &theirs {
            let elsewhere = ["Folders", "PC", "Layout", "ROMs", "Saves", "Settings"];
            assert!(ours.contains(said) || elsewhere.contains(&said.as_str()) || !WORDS.contains(&format!("| {said} |")), "{heading}: {said} is missing");
        }
    }
    let states: Vec<String> = rows(&android, PageId::States).iter().map(|r| r.label.clone()).collect();
    let last = ["Exit state", "Autosave", "Auto save state on exit", "Auto load state on start", "Export or import saves"];
    assert_eq!(states[..4], ["Slot 0", "Slot 1", "Slot 3", "Slot 2"]);
    assert_eq!(states[4..], last);
}

#[test]
fn names_choices_and_starting_values_are_those_of_the_document() {
    let program = program(desk());
    let plain = GameTraits { id: "<game>".into(), wide: true, ..Default::default() };
    let table = |line: &str| line.trim_matches('|').split('|').map(|cell| cell.trim().to_string()).collect::<Vec<_>>();
    let settings = Settings::default();
    let mut seen = 0;
    for setting in ALL {
        let kept = format!("`{}`", Settings::kept_as(setting, &plain));
        let line = WORDS.lines().map(table).find(|cells| cells.len() >= 6 && cells[2] == kept).unwrap_or_else(|| panic!("{kept}"));
        let value = settings.get(setting.key, &plain, Default::default());
        let words = setting.choices.iter().find(|(v, _)| *v == value).unwrap().1;
        assert!(line[4].starts_with(words) || line[4].contains(&format!("else {words}")), "{kept}: starts as {words}, not {}", line[4]);
        // The row on its page must have the same label, the same choices in the same order, and the same current value.
        let all: Vec<Row> = [PageId::Game, PageId::States, PageId::Autosave, PageId::Speed, PageId::Display, PageId::SecondScreen]
            .into_iter()
            .chain([PageId::SingleScreen, PageId::Controls, PageId::Advanced, PageId::TestReport])
            .flat_map(|id| rows(&program, id))
            .collect();
        let row = all.iter().find(|row| row.id == crate::rows::RowId::Setting(setting.key));
        let Some(Row { label, kind: Kind::Choice(choices, at), .. }) = row else { continue };
        assert!(setting.label.is_empty() || label == setting.label, "{label}");
        assert!(choices.iter().map(|(v, _)| v.as_str()).eq(setting.choices.iter().map(|(v, _)| *v)), "{kept}");
        assert!(setting.key == "slot" || choices.iter().map(|(_, w)| w.as_str()).eq(setting.choices.iter().map(|(_, w)| *w)), "{kept}");
        assert!(choices[*at].0 == value || setting.key == "overTabs", "{kept}");
        seen += 1;
    }
    assert!(seen >= 36, "only {seen} rows were looked at");
}

struct Player {
    program: StandIn,
    menus: Menus,
    now: u64,
}

impl Player {
    fn new() -> Player {
        let program = program(handheld());
        let menus = Menus::new(FLIP, &program).unwrap();
        Player { program, menus, now: 0 }
    }

    fn press(&mut self, buttons: &[u32]) -> &mut Player {
        for &button in buttons {
            for buttons in [0, 1 << button, 0] {
                self.now += 20;
                self.menus.pad(&Pad { buttons, ..Pad::default() }, self.now, &mut self.program);
                self.menus.show(&self.program);
            }
        }
        self
    }

    fn told(&mut self) -> Vec<Chosen> {
        std::mem::take(&mut self.program.told)
    }
}

const UP: u32 = 12;
const DOWN: u32 = 13;
const RIGHT: u32 = 15;
const A: u32 = 0;
const B: u32 = 1;
const X: u32 = 2;
const R1: u32 = 5;
const SELECT: u32 = 8;

#[test]
fn a_controller_alone_works_the_menu() {
    let mut p = Player::new();
    p.menus.open_menu();
    p.menus.show(&p.program);
    // The focus starts on Resume; leaving asks, with the focus on Cancel.
    p.press(&[A]);
    assert_eq!((p.menus.seen(), p.told()), (Seen::Nothing, vec![Chosen::Resume]));
    p.menus.open_menu();
    p.press(&[UP, UP, RIGHT, A, A]);
    assert_eq!((p.menus.seen(), p.told()), (Seen::Menu, vec![]));
    p.press(&[A, DOWN, A]);
    assert_eq!(p.told(), [Chosen::Resume, Chosen::Quit]);
    // Zoom is the second row of Display, and steps.
    p.menus.open_menu();
    p.press(&[R1, R1, DOWN, RIGHT, RIGHT]);
    assert_eq!(p.program.settings.raw("sfp.made-up.zoom"), Some("2"));
    assert_eq!(p.told(), [Chosen::Setting("zoom"), Chosen::Setting("zoom")]);
    // Back goes one step at a time.
    p.press(&[DOWN, DOWN, A, B]);
    assert_eq!(p.menus.seen(), Seen::Menu);
    p.press(&[B]);
    assert_eq!((p.menus.seen(), p.told()), (Seen::Nothing, vec![Chosen::Resume]));
    assert_eq!(p.menus.faults(), []);
}

#[test]
fn a_tweak_left_on_a_value_that_recommends_another_asks_once() {
    let mut p = Player::new();
    p.menus.open_menu();
    let tweaks = rows(&p.program, PageId::Game).iter().position(|r| r.label == "Tweaks").unwrap();
    p.press(&vec![DOWN; tweaks]).press(&[A, DOWN, RIGHT, RIGHT]);
    assert_eq!(p.program.settings.raw("sfp.made-up.house.encounters"), Some("half"));
    assert_eq!(p.program.settings.raw("sfp.made-up.house.rewards"), None);
    // Leaving the row asks, with the focus on Yes; then the focus moves on.
    p.press(&[DOWN, A]);
    assert_eq!(p.program.settings.raw("sfp.made-up.house.rewards"), Some("on"));
    p.press(&[B, B]);
    assert_eq!(p.menus.seen(), Seen::Nothing);
}

#[test]
fn a_tweak_that_is_off_says_which_choice_its_text_is_about() {
    use mdprogram::facts::{Choice, Patch, Table, Tweak};
    use mdprogram::tweaks::Choosing as _;
    const ON: Choice = Choice { value: "on", label: "Infinite", suggest: None, patch: Patch { id: "", edits: &[] }, moves: false };
    const HALF: Choice = Choice { value: "half", label: "Half", ..ON };
    const fn tweak(label: &'static str, hint: &'static str, choices: &'static [Choice]) -> Tweak {
        Tweak { id: label, label, normal: "Normal", hint, six_button: false, pad: Table(&[]), keys: Table(&[]), choices }
    }
    // The first lists its choice once for each of two versions of a game.
    static TWEAKS: [Tweak; 4] = [
        tweak("Plain", "Firing is free.", &[ON, ON]),
        tweak("Named", "Infinite: firing is free.", &[ON]),
        tweak("Keyed", "Hold {C} to fire.", &[ON]),
        tweak("Two", "Firing costs less.", &[ON, HALF]),
    ];
    let mut program = program(handheld());
    program.facts.game.tweaks = &TWEAKS;
    let hint = |program: &StandIn, label: &str| rows(program, PageId::Tweaks).into_iter().find(|row| row.label == label).unwrap().hint;
    assert_eq!(hint(&program, "Plain"), "Infinite: Firing is free.");
    assert_eq!(hint(&program, "Named"), "Infinite: firing is free.");
    assert!(hint(&program, "Keyed").starts_with("Hold "));
    assert_eq!(hint(&program, "Two"), "Firing costs less.");
    TWEAKS[0].set("on", &mut program.settings, &program.facts.game.traits);
    assert_eq!(hint(&program, "Plain"), "Firing is free.");
}

#[test]
fn a_new_button_changes_places_with_the_old_one() {
    let mut p = Player::new();
    p.menus.open_menu();
    // Controls > Game buttons begins with A on a handheld.
    let row = rows(&p.program, PageId::Controls).iter().position(|r| r.label == "Game buttons").unwrap();
    p.press(&[R1, R1, R1]).press(&vec![DOWN; row]).press(&[A, A, B]);
    assert_eq!(p.program.pad.codes("A").collect::<Vec<_>>(), ["1"]);
    assert_eq!(p.program.pad.codes("C").collect::<Vec<_>>(), ["2"]);
    assert!(p.program.settings.raw("sfp.pad").is_some());
    // Select cancels, and B is Back again.
    p.press(&[A, SELECT, B]);
    assert_eq!(p.program.pad.codes("A").collect::<Vec<_>>(), ["1"]);
}

/// The text and the help lines of a page.
fn words(program: &StandIn, id: PageId) -> String {
    let page = View { program, facts: program.facts(), asking: None, waiting: None, screen: (1920, 1080) }.page(id);
    let hints: Vec<&str> = page.rows.iter().map(|row| row.hint.as_str()).collect();
    format!("{:?} {}", page.text, hints.join(" "))
}

#[test]
fn a_cleared_button_leaves_no_empty_name() {
    let mut program = program(handheld());
    for action in ["fast", "rewind", "panelPrev", "panelNext", "C"] {
        program.pad.clear(action, 0);
    }
    for id in [PageId::Speed, PageId::Tweaks, PageId::Layout, PageId::SingleScreen, PageId::Shortcuts, PageId::AllControls, PageId::Help] {
        let words = words(&program, id);
        assert!(["Hold  ", "Tap  ", "Press  ", "Hold to rewind", "()", "no key"].iter().all(|gap| !words.contains(gap)), "{words}");
    }
    assert!(words(&program, PageId::Speed).contains("Assign Rewind in Controls > Shortcuts."));
    assert!(words(&program, PageId::Tweaks).contains("Unassigned (MD C in Controls > Game buttons) does it."));
}

#[test]
fn only_a_button_the_game_has_is_named_beside_an_action() {
    let mut game = program(handheld()).facts.game;
    game.button_names = vec![("B", "Fire".into()), ("X", "Slide".into())];
    for (six, x) in [(false, "Slide"), (true, "Slide (MD X)")] {
        game.six_button = six;
        assert_eq!(crate::words::action_name("X", &game), x);
        assert_eq!(crate::words::action_name("B", &game), "Fire (MD B)");
    }
    // With the six-button pad on, a button marked as the app's own still has no letter; the one beside it has.
    game.six_button = true;
    game.name_buttons(&[("X", "+Slide"), ("Y", "Jump")]);
    assert_eq!(crate::words::action_name("X", &game), "Slide");
    assert_eq!(crate::words::action_name("Y", &game), "Jump (MD Y)");
}

#[test]
fn one_screen_names_the_click_only_while_it_opens_the_panels() {
    let mut device = handheld();
    device.starting.second_display = false;
    let mut program = program(device);
    program.pad = Keymap::pad_on(program.facts.device.starting, &Places::new());
    assert!(words(&program, PageId::Help).contains("Press R3 or L2 + R2 to open panels."));
    let conflict = "R3 is assigned to X. Choose another button for Open/close panels.";
    // Given to another action, then only cleared.
    for (kept, other) in [(r#"{"X":["11"]}"#, true), (r#"{"companion":[""]}"#, false)] {
        program.pad.load(Some(kept));
        assert!(words(&program, PageId::Help).contains("Press L2 + R2 to open panels."));
        assert_eq!(words(&program, PageId::Shortcuts).contains(conflict), other);
    }
}

#[test]
fn a_game_with_one_panel_promises_no_switching() {
    for second in [false, true] {
        let mut device = handheld();
        device.starting.second_display = second;
        let mut program = program(device);
        program.facts.game.panels.truncate(1);
        for id in [PageId::Help, PageId::AllControls, PageId::Shortcuts] {
            let words = words(&program, id);
            assert!(!words.contains("switch tabs") && !words.contains("switches tabs") && !words.contains("Right stick right does this"), "{words}");
        }
    }
}

#[test]
fn the_list_plays_and_removes_only_after_asking() {
    let mut p = Player::new();
    p.menus.open_list(&p.program);
    p.menus.show(&p.program);
    p.press(&[A]);
    assert_eq!(p.told(), [Chosen::Play("cinder-road".into(), 0)]);
    // A game with two copies asks which.
    p.press(&[UP, UP, A, DOWN, A]);
    assert_eq!(p.told(), [Chosen::Play("amber-coast".into(), 1)]);
    // Remove, then the second question, which starts on Cancel.
    p.press(&[X, A, A]);
    assert_eq!(p.told(), []);
    p.press(&[X, A, UP, UP, A, DOWN, A]);
    assert_eq!(p.told(), [Chosen::Remove { game: "amber-coast".into(), saves_too: true }]);
    // The files of the ROM folder: tick one below the open folder and add it.
    p.press(&[SELECT, A, A, A, DOWN, A, 9]);
    assert!(matches!(&p.told()[..], [Chosen::Add(files)] if files.len() == 1 && files[0].starts_with("Europe/")));
    assert_eq!(p.menus.faults(), []);
}

#[test]
fn reselecting_a_folder_keeps_the_first_count_and_the_same_action() {
    let mut p = Player::new();
    let games = std::mem::take(&mut p.program.facts.list.games);
    p.program.facts.device.picks = true;
    let folder = &mut p.program.facts.folder;
    folder.bios = Some("None".into());
    folder.opens_files = true;
    folder.files.truncate(2);
    folder.files.iter_mut().for_each(|f| f.fresh = true);
    p.menus.open_list(&p.program);
    p.press(&[UP, A]);
    assert!(matches!(&p.told()[..], [Chosen::Add(paths)] if paths.len() == 2));

    p.program.facts.list.games = games.into_iter().take(2).collect();
    p.program.facts.folder.files.iter_mut().for_each(|f| f.fresh = false);
    p.program.facts.folder.report = vec![("2 games added.".into(), true)];
    p.menus.facts_changed(&p.program);
    p.press(&[DOWN, DOWN, A]);
    assert_eq!(p.told(), [Chosen::ChooseFolder]);
    p.program.facts.folder.report.clear();
    p.menus.facts_changed(&p.program);
    p.press(&[A]);
    assert_eq!(p.told(), [Chosen::ChooseFolder]);

    // A second scan inserts Add all above the focused folder and returns a warning.
    p.program.facts.folder.files.iter_mut().for_each(|f| f.fresh = true);
    p.program.facts.folder.report = vec![("Folder unavailable.".into(), false)];
    p.menus.facts_changed(&p.program);
    p.press(&[A]);
    assert_eq!(p.told(), [Chosen::ChooseFolder]);
    let words = p.menus.ui.said();
    assert!(words.contains("Go to game list") && words.contains("2 games added.") && words.contains("Folder unavailable."));
    p.press(&[UP, UP, UP, A, SELECT, A]);
    let reopened = p.menus.ui.said();
    assert!(reopened.contains("Back") && reopened.contains("Change ROM folder") && !reopened.contains("Go to game list"));
}

#[test]
fn a_full_atlas_is_emptied_for_the_page_shown() {
    let mut p = Player::new();
    p.menus.open_menu();
    // The saved states, with their pictures.
    p.press(&[DOWN, DOWN, DOWN, DOWN, A]);
    let whole = p.menus.drawn().0.shapes.len();
    while !p.menus.ui.is_full() {
        p.menus.ui.add_picture(1024, 8, |_, _| [0; 4]);
    }
    p.menus.show(&p.program);
    assert!(!p.menus.ui.is_full());
    assert_eq!(p.menus.drawn().0.shapes.len(), whole);
}

#[test]
fn a_message_is_seen_without_any_games() {
    let mut p = Player::new();
    p.program.facts.list.games.clear();
    p.menus.open_list(&p.program);
    p.program.facts.list.line = "quest.bin could not be opened.".into();
    p.menus.facts_changed(&p.program);
    p.menus.show(&p.program);
    let said = p.menus.ui.said();
    assert!(said.contains("Add games") && said.contains("quest.bin could not be opened."));
}

#[cfg(target_os = "windows")]
#[test]
fn add_games_makes_way_for_the_first_game_and_comes_back_after_the_last() {
    for picks in [false, true] {
        let mut p = Player::new();
        p.program.facts.device.picks = picks;
        let games = std::mem::take(&mut p.program.facts.list.games);
        p.menus.open_list(&p.program);
        let words = if picks { "Your ROM files stay unchanged." } else { "Put " };
        let mut adds = |games: &[mdprogram::gamelist::Entry]| {
            p.program.facts.list.games = games.to_vec();
            p.menus.facts_changed(&p.program);
            p.menus.show(&p.program);
            p.menus.ui.said().contains(words)
        };
        // Where files are chosen, the page stays with what became of them.
        assert_eq!([adds(&[]), adds(&games), adds(&[])], [true, picks, true]);
    }
}

#[test]
fn a_narrow_game_list_keeps_the_disc_tab_in_reach() {
    use crate::draw::Act;
    use mdprogram::gamelist::KEPT_CATEGORY;

    let size = ScreenSize { width: 320.0, height: 240.0, ratio: 1.0 };
    let mut program = program(desk());
    program.facts.device.starting.touch_first = true;
    program.facts.list.games[2].disc = true;
    let menus = Menus::new(size, &program).unwrap();
    let mut p = Player { menus, program, now: 0 };
    p.menus.open_list(&p.program);
    p.press(&[4]); // L1 from All selects the last category.
    assert_eq!(p.program.settings.raw(KEPT_CATEGORY), Some("Sega CD"));
    let words = p.menus.ui.said();
    assert!(words.contains("L1") && words.contains("R1"));
    let rows = p.menus.ui.scrolled(|act| matches!(act, Act::Game(_))).unwrap();
    assert!(rows.bottom > rows.top);
    for name in ["All", "Enhanced", "Supported", "Preliminary", "Sega CD"] {
        let tab = Act::Category(name);
        let [x, y, w, h] = p.menus.ui.rect(&tab).unwrap();
        assert!(x >= 0.0 && x + w <= size.width + 1.0 && y >= 0.0 && y + h <= rows.top + 1.0);
        assert_eq!(p.menus.ui.under(x + w / 2.0, y + h / 2.0), Some(&tab));
    }
    p.press(&[5]);
    assert_eq!(p.program.settings.raw(KEPT_CATEGORY), Some("All"));
    let [x, y, w, h] = p.menus.ui.rect(&Act::Category("Sega CD")).unwrap();
    let (x, y) = (x + w / 2.0, y + h / 2.0);
    p.menus.down(x, y, 1.0, true, &mut p.program);
    p.menus.show(&p.program);
    p.menus.up(x, y, 1.1, &mut p.program);
    assert_eq!(p.program.settings.raw(KEPT_CATEGORY), Some("Sega CD"));

    // A long message takes one row, two games stay in view and the message's own press opens all of it.
    p.press(&[5]);
    p.program.facts.list.line = "Can't read ROM folder. Select it again in Add games.".into();
    p.menus.facts_changed(&p.program);
    p.menus.show(&p.program);
    let rows = p.menus.ui.scrolled(|act| matches!(act, Act::Game(_))).unwrap();
    let whole = |n: &usize| p.menus.ui.rect(&Act::Game(*n)).is_some_and(|[_, y, _, h]| y >= rows.top - 1.0 && y + h <= rows.bottom + 1.0);
    assert!((0..p.program.facts.list.games.len()).filter(whole).count() >= 2, "{} {}", rows.top, rows.bottom);
    let (x, y) = (size.width / 2.0, rows.bottom + 10.0);
    assert_eq!(p.menus.ui.under(x, y), Some(&Act::ListMenu));
    p.menus.down(x, y, 2.0, true, &mut p.program);
    p.menus.show(&p.program);
    p.menus.up(x, y, 2.1, &mut p.program);
    p.menus.show(&p.program);
    assert!(p.menus.ui.rect(&Act::Line(0)).is_some() && p.menus.ui.said().contains("Add games"));
    assert_eq!(p.menus.faults(), []);
}

#[test]
fn a_long_message_under_the_games_wraps_above_the_controls() {
    let mut p = Player::new();
    p.menus.open_list(&p.program);
    let mut rows_end = |line: &str| {
        p.program.facts.list.line = line.into();
        p.menus.facts_changed(&p.program);
        p.menus.show(&p.program);
        p.menus.ui.scrolled(|act| matches!(act, crate::draw::Act::Game(_))).unwrap().bottom
    };
    let short = "Save not copied.";
    let long = "Transfer incomplete. One file could not be read. Original kept. Retrying on next start. Save not copied.";
    let one = rows_end(short);
    assert!(one - rows_end(long) > 30.0);
    assert_eq!(rows_end(short), one);
}

#[test]
fn a_long_message_keeps_the_selected_game_in_view() {
    use crate::draw::Act;
    let mut p = Player::new();
    p.menus.open_list(&p.program);
    p.menus.show(&p.program);
    let room = |p: &Player| p.menus.ui.scrolled(|act| matches!(act, Act::Game(_))).unwrap();
    let says = |p: &mut Player, line: &str| {
        p.program.facts.list.line = line.into();
        p.menus.facts_changed(&p.program);
        p.menus.show(&p.program);
    };
    let long = "Transfer incomplete. One file could not be read. Original kept. Retrying on next start. Save not copied.";
    // The mouse selects the last row that is wholly in view, without scrolling.
    let first = room(&p);
    let inside = |p: &Player, n: usize| p.menus.ui.rect(&Act::Game(n)).filter(|[_, y, _, h]| *y >= first.top - 1.0 && y + h <= first.bottom + 1.0);
    let last = (0..p.program.facts.list.games.len()).rfind(|&n| inside(&p, n).is_some()).unwrap();
    let [x, y, w, h] = inside(&p, last).unwrap();
    p.menus.hover(x + w / 2.0, y + h / 2.0, &mut p.program);
    p.menus.show(&p.program);
    says(&mut p, long);
    let now = room(&p);
    let [_, y, _, h] = p.menus.ui.rect(&Act::Game(last)).unwrap();
    assert!(y >= now.top - 1.0 && y + h <= now.bottom + 1.0, "{y} {h} {} {}", now.top, now.bottom);
    // Scrolled away from it, the list stays away.
    says(&mut p, "");
    p.menus.wheel(100_000.0);
    p.menus.show(&p.program);
    says(&mut p, long);
    let top = room(&p).top;
    assert!(p.menus.ui.rect(&Act::Game(last)).is_none_or(|[_, y, _, h]| y + h <= top + 1.0));
}

#[test]
fn a_scrolled_list_of_files_follows_the_news() {
    let mut p = Player::new();
    p.menus.open_list(&p.program);
    p.press(&[SELECT, A, A]);
    let (x, y) = (FLIP.width / 2.0, FLIP.height / 2.0);
    p.menus.down(x, y, 0.0, false, &mut p.program);
    p.menus.moves(x, y - 200.0, 0.02);
    assert!(p.menus.stale());
    p.menus.show(&p.program);
    assert!(p.menus.ui.said().contains("Made-up Quest") && !p.menus.ui.said().contains("No game file"));
    p.program.facts.folder.files.clear();
    p.menus.facts_changed(&p.program);
    p.menus.show(&p.program);
    assert!(p.menus.ui.said().contains("No game file"));
}

#[test]
fn a_mouse_that_stays_on_a_row_asks_for_no_drawing() {
    let mut p = Player::new();
    p.menus.open_menu();
    p.menus.show(&p.program);
    let [x, y, ..] = p.menus.ui.rect(&crate::draw::Act::Row(1)).unwrap();
    p.menus.hover(x + 5.0, y + 5.0, &mut p.program);
    assert!(p.menus.stale());
    p.menus.show(&p.program);
    p.menus.hover(x + 9.0, y + 5.0, &mut p.program);
    assert!(!p.menus.stale());
}

/// Every crate in the app must be under Licences with a text, and About must not name a file.
#[test]
fn the_licences_of_all_that_is_in_the_app_can_be_read() {
    let tree = |target: &str| {
        let words = ["tree", "--offline", "--locked", "-p", "mdcompanion", "--target", target, "-e", "normal,no-proc-macro", "--prefix", "none", "--format", "{p}"];
        let out = std::process::Command::new(env!("CARGO")).args(words).current_dir(env!("CARGO_MANIFEST_DIR")).output().unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8(out.stdout).unwrap()
    };
    let mut crates = 0;
    for line in ["aarch64-linux-android", "x86_64-pc-windows-msvc", "x86_64-unknown-linux-gnu"].map(tree).concat().lines() {
        let mut parts = line.split(' ');
        let (Some(name), Some(version), rest) = (parts.next(), parts.next(), parts.next()) else { continue };
        // Our own crates have a path here.
        if rest.is_some_and(|rest| rest != "(*)") {
            continue;
        }
        let known = format!("{name} {}", version.trim_start_matches('v'));
        assert!(WORKS.iter().any(|work| work.name == known), "{known} is missing: run tools/licences.mjs");
        crates += 1;
    }
    assert!(crates > 60, "{crates}");
    for work in WORKS.iter() {
        let words = |block: &Block| if let Block::Words(words) = block { words.len() } else { 0 };
        assert!(!work.licence.is_empty() && work.words().iter().map(words).sum::<usize>() > 500, "{}", work.name);
    }
    let program = program(handheld());
    let about = View { program: &program, facts: program.facts(), asking: None, waiting: None, screen: (1920, 1080) }.page(PageId::About);
    assert!(!format!("{:?}", about.text).contains(".txt") && !format!("{:?}", about.text).contains(".md"));
}

#[test]
fn about_keeps_the_code_of_a_stop() {
    let stopped = "The app closed by itself last time. Error code: 0.72/A/CRASH";
    let words = |device| {
        let program = program(device);
        let page = View { program: &program, facts: program.facts(), asking: None, waiting: None, screen: (1920, 1080) }.page(PageId::About);
        page.text
    };
    let (without, with) = (words(handheld()), words(crate::facts::Device { stopped: stopped.into(), ..handheld() }));
    assert_eq!(with.len(), without.len() + 1);
    assert_eq!(with[1], Block::Words(stopped.into()));
}

/// Reads the longest text to its end with the controller alone, in the menu and beside the list.
#[test]
fn a_licence_is_read_to_its_end_with_a_controller() {
    let mut p = Player::new();
    p.menus.open_menu();
    let row = rows(&p.program, PageId::Advanced).iter().position(|r| r.label == "About").unwrap();
    p.press(&[R1, R1, R1, R1]).press(&vec![DOWN; row]).press(&[A, A, A]);
    let end = |p: &mut Player| {
        let mut presses = 0;
        let mut before = p.menus.text_seen();
        assert_eq!(before.0, 0.0, "it does not begin at its top");
        loop {
            p.press(&[DOWN]);
            let now = p.menus.text_seen();
            if now.0 == before.0 {
                break;
            }
            (before, presses) = (now, presses + 1);
            assert!(presses < 1000, "it has no end");
        }
        assert!(before.1 > 3000.0 && before.1 - before.0 < 1.0, "{before:?}");
        presses
    };
    println!("{} presses in the menu", end(&mut p));
    p.press(&[B]);
    let begun = std::time::Instant::now();
    p.press(&[A]);
    println!("opened again in {:?}, laid out six times", begun.elapsed());
    p.menus.close();
    p.menus.open_list(&p.program);
    // Menu, About, Licences, the first.
    p.press(&[SELECT, DOWN, DOWN, DOWN, A, A, A]);
    println!("{} presses beside the list", end(&mut p));
    // Back to the licences, to About, and to the games.
    p.press(&[B, B, B, A]);
    assert!(matches!(&p.told()[..], [Chosen::Play(..)]));
    assert_eq!(p.menus.faults(), []);
}

#[test]
fn enhancements_open_the_game_setting_and_back_restores_the_row() {
    use crate::menu::{Menu, Part};
    use mdprogram::keys::Nav;

    let mut program = program(handheld());
    let mut menu = Menu::new((1920, 1080));
    menu.open();
    assert_eq!((menu.id(), menu.at_tab()), (PageId::Game, Some(0)));
    let game = menu.page(&program);
    assert_eq!(game.rows[menu.focused(&game).unwrap()].label, "Resume");
    assert!(game.rows.iter().all(|row| !matches!(row.kind, Kind::Open(PageId::Enhancements))));
    menu.press(Nav::NextTab, &mut program);
    assert_eq!((menu.id(), menu.at_tab()), (PageId::Enhancements, Some(1)));
    let list = menu.page(&program);
    let slow = RowId::Setting("slowdown");
    let row = list.rows.iter().position(|r| r.opens_on.as_ref() == Some(&slow)).unwrap();
    menu.tap_row(row, Part::Whole, &mut program);
    assert_eq!((menu.id(), menu.at_tab()), (PageId::Game, None));
    assert_eq!(game.rows[menu.focused(&game).unwrap()].id, slow);
    menu.press(Nav::Back, &mut program);
    assert_eq!((menu.at_tab(), menu.focused(&list)), (Some(1), Some(row)));
    assert!(program.told.is_empty());
}

#[test]
fn game_features_have_their_own_ids_and_say_why_a_tweak_is_unavailable() {
    let mut program = program(handheld());
    let game = &program.facts.game;
    let (id, label) = (game.tweaks[0].id, game.tweaks[0].label);
    program.facts.game.refused = vec![id];
    let ours = rows(&program, PageId::Enhancements);
    assert!(ours.iter().enumerate().all(|(n, row)| row.id == crate::rows::RowId::Feature(n)));
    let row = ours.iter().find(|row| row.label == label).unwrap();
    assert_eq!(row.detail, mdprogram::tweaks::REFUSED);
    assert!(!row.greyed && matches!(row.kind, Kind::Open(PageId::FeatureInfo(_))));
}

#[test]
fn game_features_show_what_the_game_does_by_itself() {
    let mut program = program(handheld());
    let row = |label: &str, chosen: Option<&str>| AddedRow { key: "one", label: label.into(), what: "Said.".into(), when: "Battle".into(), chosen: chosen.map(Into::into) };
    program.facts.game.added = vec![row("With", Some("On")), row("Without", None)];
    let ours = rows(&program, PageId::Enhancements);
    assert!(ours.iter().enumerate().all(|(n, row)| row.id == crate::rows::RowId::Feature(n)));
    let last: Vec<(&str, &str)> = ours[ours.len() - 2..].iter().map(|row| (row.label.as_str(), row.detail.as_str())).collect();
    assert_eq!(last, [("With", "Battle · On"), ("Without", "Battle")]);
}

#[test]
fn game_features_say_what_a_panel_is_good_for() {
    let mut program = program(handheld());
    program.facts.game.panels = vec![("a".into(), "Scene".into()), ("b".into(), "Untold".into())];
    program.facts.game.panel_lines = vec![PanelLine { id: "a".into(), label: "Told".into(), what: "Said.".into(), when: "Battle".into() }];
    let ours = rows(&program, PageId::Enhancements);
    for (label, value, said) in [("Told", "Battle", true), ("Untold", "Panel", false)] {
        let found: Vec<&Row> = ours.iter().filter(|row| row.label == label).collect();
        assert_eq!((found.len(), found[0].detail.as_str()), (1, value));
        let Kind::Open(id) = found[0].kind else { panic!("{label} does not open") };
        let about = View { program: &program, facts: program.facts(), asking: None, waiting: None, screen: (1920, 1080) }.page(id);
        let about = format!("{:?}", about.text);
        assert!(about.contains("over the game.") && about.contains("Said.") == said && about.contains("When: Battle.") == said, "{about}");
    }
}

#[test]
fn game_features_keep_a_panel_the_same_whatever_is_up() {
    let mut program = program(handheld());
    let line = |id: &str, label: &str| PanelLine { id: id.into(), label: label.into(), what: format!("{label} said."), when: "Battle".into() };
    program.facts.game.panel_lines = vec![line("a", "First"), line("b", "Second")];
    let up = |panels: &[(&str, &str)]| -> Vec<(String, String)> { panels.iter().map(|(id, title)| (id.to_string(), title.to_string())).collect() };
    // None is up, then the second with the title of its scene, then both in another order beside one without a line.
    for panels in [up(&[]), up(&[("b", "Scene")]), up(&[("c", "Untold"), ("b", "Second"), ("a", "Scene")])] {
        program.facts.game.panels = panels;
        let view = View { program: &program, facts: program.facts(), asking: None, waiting: None, screen: (1920, 1080) };
        let mut listed: Vec<_> = view.listed().into_iter().flatten().filter(|row| row.id.starts_with("panel/")).collect();
        if program.facts.game.panels.len() == 3 {
            let last = listed.pop().unwrap();
            assert_eq!((last.id.as_str(), last.label.as_str(), last.value().as_str()), ("panel/c", "Untold", "Panel"));
            assert!(matches!(&last.explained()[..], [place] if place.contains("over the game.")));
        }
        assert_eq!(listed.len(), 2);
        for (row, (id, label)) in listed.iter().zip([("panel/a", "First"), ("panel/b", "Second")]) {
            let said = format!("{label} said.");
            assert_eq!((row.id.as_str(), row.label.as_str(), row.value().as_str(), row.what.as_str()), (id, label, "Battle", said.as_str()));
            let about = row.explained();
            assert_eq!(about[..2], [said, "When: Battle.".to_string()]);
            assert!(about.len() == 3 && about[2].contains("over the game."), "{about:?}");
        }
    }
}

#[test]
fn game_features_leave_out_no_picture_setting_of_the_game() {
    // Settings of Display that depend on the game and are not listed, each with why. There are none.
    let left_out: [(&str, &str); 0] = [];
    let of_the_device = |when: When| matches!(when, When::Always | When::Touch | When::Android);
    for setting in ALL.iter().filter(|setting| setting.page == Page::Display && !of_the_device(setting.when)) {
        let excused = left_out.iter().any(|(key, _)| *key == setting.key);
        assert!(PICTURE.contains(&setting.key) || excused, "{}", setting.key);
    }
}

#[test]
fn a_duo_is_named_by_its_printed_letters_and_menu_presses_stay() {
    for (duo, [a, b, x, y]) in [(false, ["A", "B", "X", "Y"]), (true, ["B", "A", "Y", "X"])] {
        assert_eq!(["0", "1", "2", "3", "4"].map(|code| pad_name(code, duo)), [a, b, x, y, "L1"]);
        let mut device = handheld();
        device.duo_letters = duo;
        let program = program(device);
        for (action, code) in [("A", "2"), ("B", "0"), ("C", "1")] {
            assert_eq!(program.pad.codes(action).collect::<Vec<_>>(), [code]);
        }
        // The names change, never what a press does in the menus: the same button codes give the same results.
        let mut p = Player::new();
        p.program.facts.device.duo_letters = duo;
        p.menus.open_menu();
        p.press(&[A]);
        assert_eq!((p.menus.seen(), p.told()), (Seen::Nothing, vec![Chosen::Resume]), "{duo}");
        p.menus.open_menu();
        let row = rows(&p.program, PageId::Controls).iter().position(|r| r.label == "Game buttons").unwrap();
        // Code 0 chooses; the button pressed while it waits is taken for A, and C gets A's old one.
        p.press(&[R1, R1, R1]).press(&vec![DOWN; row]).press(&[A, A, B]);
        assert_eq!(p.program.pad.codes("A").collect::<Vec<_>>(), ["1"], "{duo}");
        assert_eq!(p.program.pad.codes("C").collect::<Vec<_>>(), ["2"], "{duo}");
        // Code 3 clears it.
        p.press(&[3]);
        assert_eq!(p.program.pad.codes("A").next(), None, "{duo}");
        assert_eq!(p.program.pad.codes("C").collect::<Vec<_>>(), ["2"], "{duo}");
        // Code 1 goes back, out of the page and then out of the menu.
        p.told();
        p.press(&[B]);
        assert_eq!(p.menus.seen(), Seen::Menu, "{duo}");
        p.press(&[B]);
        assert_eq!((p.menus.seen(), p.told()), (Seen::Nothing, vec![Chosen::Resume]), "{duo}");
        let foot = ["A", "B", "X", "Y", "Start"].map(|button| (vec![button.to_string()], String::new()));
        let named: Vec<String> = printed(foot.into(), duo).into_iter().flat_map(|(buttons, _)| buttons).collect();
        assert_eq!(named, [a, b, x, y, "Start"]);
        assert!(words(&program, PageId::TestReport).contains(&format!("press Select + {y}.")));
        assert!(words(&program, PageId::Shortcuts).contains(&format!("Press {a}, then the new button. {y} clears it.")));
        assert!(words(&program, PageId::AllControls).contains(&format!("In menus, {a} selects and {b} goes back.")));
    }
}
