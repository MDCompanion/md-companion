// SPDX-License-Identifier: GPL-3.0-only
//! A program that holds made-up games and saves, for tests and pictures.
#![allow(dead_code)]

use mdmenus::facts::{Device, File, Game, State, States};
use mdmenus::{Chosen, Facts, Local, Program};
use mdprogram::gamelist::Entry;
use mdprogram::keys::{Keymap, Places};
use mdprogram::saves::Undo;
use mdprogram::settings::{GameTraits, OwnSetting, Settings, Shape, When};
use mdprogram::facts::{Choice, Patch, Suggest, Table, Tweak};

const DAY: u64 = 86_400_000;
/// 25 Dec 2026, 14:30 UTC.
pub const NOW: u64 = 1_798_209_000_000;

const fn choice(value: &'static str, label: &'static str, suggest: Option<Suggest>) -> Choice {
    Choice { value, label, suggest, patch: Patch { id: "", edits: &[] }, moves: false }
}

const fn tweak(id: &'static str, label: &'static str, choices: &'static [Choice]) -> Tweak {
    let hint = "A change to the original game. {C} does it.";
    Tweak { id, label, normal: "Normal", hint, six_button: false, pad: Table(&[]), keys: Table(&[]), choices }
}

pub static TWEAKS: [Tweak; 3] = [
    tweak("walking", "Walking speed", &[choice("on", "Fast", None)]),
    tweak(
        "encounters",
        "Random encounters",
        &[choice("on", "Off", None), choice("half", "Half", Some(Suggest { rule: "rewards", value: "on" }))],
    ),
    tweak("rewards", "Battle rewards", &[choice("on", "x2", None)]),
];

pub struct StandIn {
    pub facts: Facts,
    pub settings: Settings,
    pub keys: Keymap,
    pub pad: Keymap,
    pub told: Vec<Chosen>,
}

impl Program for StandIn {
    fn facts(&self) -> &Facts {
        &self.facts
    }
    fn settings(&self) -> &Settings {
        &self.settings
    }
    fn settings_mut(&mut self) -> &mut Settings {
        &mut self.settings
    }
    fn maps(&self) -> (&Keymap, &Keymap) {
        (&self.keys, &self.pad)
    }
    fn maps_mut(&mut self) -> (&mut Keymap, &mut Keymap) {
        (&mut self.keys, &mut self.pad)
    }
    fn now(&self) -> u64 {
        NOW
    }
    fn local(&self, ms: u64) -> Local {
        // Right only for days near `NOW`.
        let day = 25 - (NOW / DAY - ms / DAY) as i64;
        let (month, day) = if day > 0 { (12, day) } else { (11, day + 30) };
        let minutes = ms / 60_000 % 1440;
        Local { year: 2026, month, day: day as u32, hour: minutes as u32 / 60, minute: minutes as u32 % 60 }
    }
    fn chosen(&mut self, what: Chosen) {
        self.told.push(what);
    }
}

pub fn handheld() -> Device {
    Device {
        starting: mdprogram::settings::Device { handheld: true, touch_first: true, second_display: true, a_right: false },
        android: true,
        touch: true,
        own_pad: true,
        pad_only: true,
        shape: Shape::Handheld,
        version: "0.0.0".into(),
        ..Device::default()
    }
}

/// The folder of the games on a made-up PC.
const GAMES: &str = concat!("D", r":\Games\");

pub fn desk() -> Device {
    let places = ["ROMs", "Saves", "Settings", "mdcompanion.cfg"].map(|name| format!("{GAMES}{name}"));
    Device { windows: true, places: Some(places), version: "0.0.0".into(), ..Device::default() }
}

/// A made-up landscape as the picture of a state.
fn picture(n: u64) -> Vec<u8> {
    let (w, h) = (320usize, 224usize);
    let mut pixels = Vec::with_capacity(w * h * 4);
    for y in 0..h {
        for x in 0..w {
            let hill = 120.0 + 30.0 * ((x as f32 / 40.0 + n as f32).sin());
            let sky = [40 + (n * 37 % 120) as u8, 90, 200 - (y / 2) as u8, 255];
            let ground = [60, 130 - (y as u8 / 3), 40 + (n * 23 % 90) as u8, 255];
            let sun = (x as f32 - 60.0 - 14.0 * n as f32).hypot(y as f32 - 45.0) < 18.0;
            pixels.extend(if (y as f32) > hill { ground } else if sun { [250, 220, 120, 255] } else { sky });
        }
    }
    mdprogram::picture::small_png(&pixels, w, h).unwrap()
}

fn state(n: u64, ago: u64) -> State {
    State { time: NOW - ago, other: n == 3, picture: picture(n) }
}

/// A game with every optional feature.
pub fn game() -> Game {
    let own = |kept: &str, label: &str, choices: &[(&str, &str)]| OwnSetting {
        kept: format!("sfp.made-up.{kept}"),
        label: label.into(),
        choices: choices.iter().map(|(v, w)| (v.to_string(), w.to_string())).collect(),
        normal: choices[0].0.into(),
        hint: "Its own hint.".into(),
    };
    Game {
        title: "Made-up Quest".into(),
        traits: GameTraits {
            id: "made-up".into(),
            wide: true,
            squares: true,
            defaults: vec![("rightStick".into(), "tabs".into())],
            ..Default::default()
        },
        has: vec![
            When::OwnSizes, When::Unexplored, When::PanelAtRight, When::MovesPanels, When::WorldMap, When::TitleReady, When::Typing, When::Dashboard,
            When::TallTable,
        ],
        tweaks: &TWEAKS,
        own: vec![own("guidance", "Guidance", &[("off", "Off"), ("next", "Next goal")]), own("panelStyle", "Theme", &[("game", "Game"), ("standard", "Standard")])],
        slow_down: Some(("Slow down on danger".into(), "Normal speed when you are needed.".into())),
        menu_input: Some(["Tap the game's menus".into(), "Tap a line to choose it.".into(), "In the game's menus a tap chooses.".into()]),
        button_names: vec![("A", "Talk".into()), ("B", "Back".into()), ("C", "Open the menu".into())],
        panels: ["Map", "Party", "Items", "Goals"].map(|t| (t.to_lowercase(), t.to_string())).to_vec(),
        quick_panel: Some("map".into()),
        map: true,
        ..Default::default()
    }
}

pub fn games() -> Vec<Entry> {
    let level = |n: usize| ["Enhanced", "Supported", "Supported", "Preliminary", ""][n % 5];
    let tag = |n: usize| ["Widescreen + Tweaks", "Widescreen + Panels", "Panels", "Tweaks", ""][n % 5];
    let names = [
        "Amber Coast", "Battle Kites", "Cinder Road", "Dragon's Orchard: The Long Winter of the Eastern Kingdom", "Echo Valley", "Frost Runner", "Gale",
        "Harbour Nights", "Iron Petals", "Jade Circuit", "Kingfisher", "Lantern Bay", "Made-up Quest", "Night Ferry", "Orbit Eleven", "Paper Tigers",
        "Quiet Storm", "River of Stars", "Silver Hounds", "Tin Parade", "Under Glass", "Velvet Comet", "Winter Relay", "Zephyr 2",
    ];
    let entry = |(n, title): (usize, &str)| Entry {
        id: title.to_lowercase().replace(' ', "-"),
        title: title.into(),
        tag: tag(n).into(),
        note: match n {
            1 => "Japan".into(),
            4 => "Europe, revision A".into(),
            9 => "Plays without widescreen or Tweaks".into(),
            _ => String::new(),
        },
        level: level(n).into(),
        disc: false,
        time: if n % 3 == 0 { format!("{}:{:02}", n, n * 7 % 60) } else { String::new() },
        left_out: false,
        was: Vec::new(),
    };
    names.into_iter().enumerate().map(entry).collect()
}

pub fn program(device: Device) -> StandIn {
    let mut facts = Facts { device, game: game(), ..Facts::default() };
    let hour = DAY / 24;
    facts.states = States { newest: Some(0), undo: Some(Undo::Load), undos: (true, false), ..States::default() };
    for (n, ago) in [(0, hour), (1, 20 * hour), (3, 40 * DAY)] {
        facts.states.slots[n as usize] = Some(state(n, ago));
    }
    facts.states.autos = vec![(1, state(5, hour / 2)), (0, state(6, hour))];
    facts.states.exit = Some(state(8, 2 * DAY));
    facts.play.auto_zoom = 4;
    facts.play.at_title = true;
    facts.list.games = games();
    facts.list.copies = vec![("amber-coast".into(), vec!["Europe".into(), "Japan, revision A".into()])];
    facts.folder.name = if facts.device.android { "ROMs".into() } else { format!("{GAMES}ROMs") };
    let file = |n: usize, title: &str| File {
        path: if n < 6 { format!("Europe/{title} (Europe).md") } else { format!("{title} (USA, Europe) (Rev A).md") },
        size: 524_288 << (n % 3),
        likely: n % 3 == 0,
        fresh: n % 4 == 0,
    };
    facts.folder.files = facts.list.games.iter().enumerate().map(|(n, g)| file(n, &g.title)).collect();
    let mut settings = Settings::default();
    settings.set_raw("psc.lastGame", Some("cinder-road"));
    StandIn { facts, settings, keys: Keymap::keys(false, &Places::new()), pad: Keymap::pad(false, &Places::new()), told: Vec::new() }
}
