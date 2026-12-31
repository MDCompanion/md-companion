// SPDX-License-Identifier: GPL-3.0-only
//! What the menus and the second screen ask of the game being played, and what they do to it while it is paused.

use super::{Choices, Play, STOPPED};
use crate::beside::Bounds;
use crate::ownsize::lay_out;
use mdhost::{Area, Size};
use mdmenus::facts::{self, States};
use mdprogram::keys::Places;
use mdprogram::saves::{Place, Undo, SLOTS};
use mdprogram::rom::Facts;
use mdprogram::settings::{GameTraits, When};
use shared::added::{Needs, Now};
use shared::facts::Table;
use widescreen::OwnPiece;

/// The games whose widescreen pictures use `displays_at_edges`.
const BARS_AT_THE_EDGES: [&str; 72] = [
    "aladdin", "alien-3", "alisia-dragoon", "asterix-and-the-great-rescue", "bart-vs-the-space-mutants", "battletech",
    "beyond-oasis", "bram-stokers-dracula", "bubsy", "bubsy-2", "castle-of-illusion", "castlevania-bloodlines",
    "cd-4348fb51", "cd-f0bcc900", "cd-f5b26c7d", "cd-fed4e38c", "chuck-rock", "chuck-rock-2", "crack-down",
    "crusader-of-centy", "dune", "ecco-jr", "ecco-the-dolphin", "ecco-tides-of-time", "fantasia",
    "fantastic-dizzy", "gods", "golden-axe", "golden-axe-2",
    "golden-axe-3", "greendog", "gunstar-heroes", "herzog-zwei", "hook", "james-pond-2", "jurassic-park", "kid-chameleon",
    "landstalker", "legend-of-galahad", "light-crusader", "micro-machines", "monster-world-4", "new-zealand-story",
    "quackshot", "ranger-x", "revenge-of-shinobi", "ristar", "rock-n-roll-racing", "rocket-knight-adventures",
    "rolo-to-the-rescue", "shadow-dancer", "shining-force-2", "shinobi-iii", "sonic-1", "sonic-2", "sonic-3-and-knuckles",
    "sonic-spinball", "starflight", "streets-of-rage", "streets-of-rage-2", "streets-of-rage-3", "strider",
    "taz-mania", "the-lost-vikings", "the-terminator", "tiny-toon-busters-hidden-treasure", "toejam-and-earl",
    "wonder-boy-3-monster-lair", "wonder-boy-in-monster-world", "world-of-illusion", "x-men-2", "ys-3",
];

/// Games whose status panel can be at the right edge in widescreen.
const PANEL_AT_THE_RIGHT: [&str; 3] = ["dd-warriors-eternal-sun", "gauntlet-4", "shadowrun"];

/// What the settings have to know of a game of this program.
pub fn traits(facts: &Facts, extras: bool, version: &str) -> GameTraits {
    GameTraits { panel_at_right: PANEL_AT_THE_RIGHT.contains(&facts.game.id), ..GameTraits::of(facts, extras, version) }
}

/// Compared to see whether the lists of saved states must be made again.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Saved {
    times: Vec<u64>,
    undos: (bool, bool),
    undo: Option<Undo>,
    paused: bool,
}

impl Play {
    /// The game's facts for the menus. The Tweaks that are on can change them.
    pub fn game(&mut self) -> facts::Game {
        let panels = self.panels();
        let (tweaks, refused) = self.tweaks();
        let mut info = facts::Game {
            panels,
            own: self.rows(),
            title: self.title.clone(),
            traits: self.traits.clone(),
            tweaks,
            refused: refused.to_vec(),
            six_button: self.six_button(),
            ..Default::default()
        };
        if let Some(game) = self.game {
            info.name_buttons(game.button_names.0);
            info.buttons_help = game.buttons_help.unwrap_or("").into();
        }
        info.right_stick = self.pad_reader.right_stick().to_vec();
        let module = self.module;
        if let Some(slow) = module.and_then(|module| module.slow_down).filter(|_| self.look_out.is_some()) {
            info.has.push(When::SlowDown);
            info.slow_down = Some((slow.label.into(), slow.hint.into()));
        }
        let hands = module.and_then(|module| module.hands).filter(|hands| !hands.label.is_empty());
        if let Some(hands) = hands.filter(|_| self.console.game.has_hand()) {
            info.has.push(When::MenuInput);
            info.menu_input = Some([hands.label, hands.hint, hands.controls].map(String::from));
        }
        if self.console.game.picture.on_world_map().is_some() {
            info.has.push(When::WorldMap);
        }
        if self.console.game.picture.own_sizes().is_some() {
            info.has.push(When::OwnSizes);
        }
        info.types_text = self.console.game.types_text();
        if info.types_text || module.is_some_and(|module| games::listed(module.game.id).typing) && self.console.game.has_hand() {
            info.has.push(When::Typing);
        }
        if self.title_ready().is_some() {
            info.has.push(When::TitleReady);
        }
        if self.paged.second.pages().hides_unseen() {
            info.has.push(When::Unexplored);
        }
        // Both "Status bars" rows move things in widescreen only, which not every copy of these games gets.
        if self.traits.wide && BARS_AT_THE_EDGES.contains(&self.id.as_str()) {
            info.has.push(When::MovesPanels);
        }
        if self.paged.second.pages().has_strip() {
            info.has.push(When::Dashboard);
        }
        if self.traits.wide && self.traits.panel_at_right {
            info.has.push(When::PanelAtRight);
        }
        if let Some(reviewed) = module.and_then(games::added) {
            // The module may be there while its pages could not be opened.
            let (own, wide, verified) = (self.paged.own, self.traits.wide, self.verified);
            let pages = self.paged.second.pages();
            for added in reviewed.list {
                let fits = match added.needs {
                    Needs::Pages | Needs::Panel(_) => own,
                    Needs::Verified | Needs::VerifiedPanel(_) => own && verified,
                    Needs::Picture => wide,
                    Needs::Nothing => true,
                };
                if !fits {
                    continue;
                }
                let chosen = match pages.added_now(added.key) {
                    Now::Absent => continue,
                    Now::Chosen(value) => Some(value),
                    Now::Unknown => None,
                };
                let (label, what, when): (String, String, String) = (added.label.into(), added.what.into(), added.when.into());
                match added.needs {
                    Needs::Panel(id) | Needs::VerifiedPanel(id) => info.panel_lines.push(facts::PanelLine { id: id.into(), label, what, when }),
                    _ => info.added.push(facts::AddedRow { key: added.key, label, what, when, chosen }),
                }
            }
        }
        info
    }

    /// How many Tweaks do not fit. For some that is found only when they are to go on.
    pub fn refused(&self) -> usize {
        self.tweaks().1.len()
    }

    pub fn six_button(&self) -> bool {
        self.game.is_some_and(|game| game.six_button) || self.tweaks.on().any(|tweak| tweak.six_button)
    }

    /// What the game, and the Tweaks that are on, put on keys in place of the usual, and on buttons of the controller.
    pub fn own_places(&self) -> (Places, Places) {
        let rows = |of: &mut dyn Iterator<Item = Table<&'static str, &'static [&'static str]>>| {
            let rows = of.flat_map(|table| table.0);
            rows.map(|(action, codes)| (action.to_string(), codes.iter().map(|code| code.to_string()).collect())).collect()
        };
        let keys = rows(&mut self.game.iter().map(|game| game.keys).chain(self.tweaks.on().map(|tweak| tweak.keys)));
        (keys, rows(&mut self.game.iter().map(|game| game.pad).chain(self.tweaks.on().map(|tweak| tweak.pad))))
    }

    pub fn moment_of_play(&self) -> facts::Play {
        let Choices { exit_save, exit_load, .. } = self.choices;
        let keeps_exit = exit_save && self.saves.exit_allowed(self.now());
        // Then the Exit state from before is kept, and loaded at the next start.
        let nothing_played = self.told_title() == Some(true) || self.since.is_none();
        let screen = self.screen.unwrap_or(Size { width: 1, height: 1, per_mm: 1.0 });
        facts::Play {
            at_title: self.at_title(),
            auto_zoom: self.choices.view.auto_zoom(screen, self.console_size()) as u32,
            keeps_exit,
            comes_back: exit_save && exit_load && !self.saves.paused() && (keeps_exit || nothing_played),
            ..Default::default()
        }
    }

    pub fn states(&self) -> States {
        States::of(&self.saves)
    }

    pub fn saved(&self) -> Saved {
        let time = |place| self.saves.shown(place).map_or(0, |shown| shown.time.max(1));
        Saved { times: Place::all().map(time).collect(), undos: self.saves.undos(), undo: self.saves.undo(), paused: self.saves.paused() }
    }

    pub fn slot(&self) -> u8 {
        self.choices.slot.min(SLOTS - 1)
    }

    /// How fast it runs beside the console, or that it runs backwards, for the corner of the picture.
    pub fn badge(&self) -> String {
        match self.speed() {
            _ if self.rewinding.is_some() => "Rewind".into(),
            _ if self.halted => STOPPED.into(),
            _ if self.opening => "Skipping the opening".into(),
            speed if speed > 1.0 && speed != self.choices.game_speed => format!("Speed {speed}x"),
            _ => String::new(),
        }
    }

    /// Redraws the still picture with the current settings: runs one frame, then puts the console back. After a load the
    /// pages are shown that moment too.
    pub fn redraw(&mut self) {
        if self.halted || self.shown.dots.is_empty() {
            return;
        }
        // Ends a touch that is under way: the game must not act on it in a frame that is taken back.
        self.console.game.cancel();
        let here = self.console.save_state();
        self.request_size();
        self.console.set_buttons(0, 0);
        self.console.draw = true;
        self.console.run_frame();
        self.take_picture();
        self.console.load_state(&here);
        self.console.battery_changed();
        self.silence();
        self.new = true;
        if let Some(view) = self.loaded.take() {
            self.show_loaded(&view);
        }
    }

    /// The size of the pictures to come on this screen.
    pub fn picture_size(&self) -> (usize, usize) {
        let own = self.console_size();
        let wide = self.screen.and_then(|screen| self.picture_settings().widescreen(screen, own));
        let (width, height) = wide.unwrap_or((own.width, own.height));
        (width as usize, height as usize)
    }

    pub fn shown_size(&self) -> (usize, usize) {
        (self.shown.width, self.shown.height)
    }

    /// The part of the screen that the game has.
    pub fn room(&self) -> Option<Size> {
        self.screen
    }

    /// What is drawn over the picture last drawn, at a size of its own; None for a game that never has any.
    pub fn own_sizes(&self) -> Option<&[OwnPiece]> {
        self.console.game.picture.own_sizes().map(|own| &own.pieces[..])
    }

    /// Where these go, in pixels of the screen; `targets` is what can be pressed there.
    pub fn own_size_places(&self, targets: &[Bounds]) -> Vec<Bounds> {
        let picture = &self.console.game.picture;
        let (Some(sizes), Some(screen), (width, height)) = (picture.own_sizes(), self.screen, self.shown_size()) else { return Vec::new() };
        if width == 0 || height == 0 {
            return Vec::new();
        }
        let (own, view, corner) = (self.console_size(), self.picture_settings(), picture.spot(0, 0));
        let area = view.area(screen, own, width, height);
        let dot = [area.width as f32 / width as f32, area.height as f32 / height as f32];
        let in_picture = |[x, y, w, h]: [i32; 4]| {
            let [across, down] = [x - corner.x, y - corner.y].map(|at| at as f32);
            [area.x as f32 + across * dot[0], area.y as f32 + down * dot[1], w as f32 * dot[0], h as f32 * dot[1]]
        };
        // A large zoom reaches beyond the screen.
        let (x, y) = (area.x.max(0), area.y.max(0));
        let (right, bottom) = ((area.x + area.width).min(screen.width), (area.y + area.height).min(screen.height));
        let seen = Area { x, y, width: right - x, height: bottom - y };
        let clear: Vec<Bounds> = targets.iter().copied().chain(sizes.words.map(in_picture)).collect();
        let zoom = view.own_size(self.choices.own_size, screen, own, (seen.width, seen.height));
        lay_out(&sizes.pieces, seen, (zoom, view.aspect(own)), &clear, in_picture)
    }

    /// The pixel of the picture that is shown at this point of the screen, or the nearest one, and whether the point
    /// is on the picture. Zoom, margins and what a large zoom cuts off are reckoned in.
    pub fn pixel_at(&self, x: f32, y: f32) -> Option<((i32, i32), bool)> {
        let (width, height) = self.shown_size();
        let area = self.picture_settings().area(self.screen?, self.console_size(), width, height);
        let along = |at: f32, from: i32, long: i32, dots: usize| {
            let dot = ((at - from as f32) * dots as f32 / long.max(1) as f32).floor() as i32;
            (dot.clamp(0, dots as i32 - 1), (0..dots as i32).contains(&dot))
        };
        let (across, down) = (along(x, area.x, area.width, width), along(y, area.y, area.height, height));
        // Where only a part is shown, the pixel is counted in the whole picture, as `Picture::spot` takes it.
        let [left, top, ..] = self.shown.part.unwrap_or_default();
        (width > 0 && height > 0).then_some(((across.0 + left as i32, down.0 + top as i32), across.1 && down.1))
    }
}
