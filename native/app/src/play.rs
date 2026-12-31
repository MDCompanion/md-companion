// SPDX-License-Identifier: GPL-3.0-only
//! One cartridge in the console: its frames, its picture, the player's buttons, and when things are
//! saved.

mod pages;
mod screens;

pub use pages::SAVES;
pub use screens::Saved;

use self::pages::{following, Paged};
use crate::find::Inserted;
use crate::follow;
use crate::games::{FACTS, GAMES};
use crate::marks;
use crate::older;
use crate::pads::{Held, PadReader};
use crate::place::{ConsoleSize, PictureSettings};
use crate::tweaks::{self, Tweaks};
use mdengine::cartridge::Region;
use mdengine::game::Game as _;
use mdengine::genesis::Genesis;
use mdengine::renderer::{Image, Palette, Renderer};
use mdhost::{Area, Picture, Size};
use mdprogram::keeper::Keeper;
use mdprogram::keys::{Keymap, Places, System, KEPT_PAD};
use mdprogram::rewind::{self, Rewind};
use mdprogram::rom::{Console, Copy};
use mdprogram::saves::{disc_copy, not_read, step_slot, Moment, Now, Place, Playing, Read, Reason, Saves, Say, NOT_TAKEN, OTHER_COPY_ASK};
use mdprogram::settings::{Device, GameTraits, Settings};
use mdprogram::store::Trouble;
use mdprogram::tweaks::Tweak;
use mdprogram::speed::{self, Fast};
use mdprogram::{disk, library, picture, proof, rom};
use shared::facts::Game;
use shared::follow::Frame;
use shared::touch::{Playing as InConsole, Touch};
use shared::{LookOut, Module, Said};
use std::sync::Arc;
use std::time::{Duration, Instant};
use widescreen::{Asked, Machine, OwnPiece, Seen, Spot};

const LINE_CLOCKS: f64 = 3420.0;
/// Frames after the game's last write to battery RAM, and after the first, when it is written to its file.
const QUIET: u32 = 30;
const LONGEST: u32 = 120;
/// The most time for the frames that are run for one picture while the game runs faster.
const FAST: Duration = Duration::from_millis(11);
/// The speed while the opening is skipped: more than any device reaches, so `FAST` is the limit.
const SKIPPING: f64 = 200.0;
/// The console's frame at which the skipping ends if no title screen came.
const LONGEST_OPENING: u64 = 2000;
/// Frames from the first button on, after which a moment is worth saving in a game whose title screen is not recognised:
/// half a minute, for its logos and menus.
const WORTH: u64 = 1800;
/// Frames that the world map must be shown, or gone, before the zoom changes.
const TURNS: u32 = 4;
const STOPPED: &str = "Game stopped. Reset to continue.";

/// The settings that play depends on, read again after a change.
struct Choices {
    volume: f32,
    autosave: u64,
    exit_save: bool,
    exit_load: bool,
    rewind: f64,
    game_speed: f64,
    fast_speed: f64,
    steps: bool,
    quiet: bool,
    slot: u8,
    view: PictureSettings,
    /// The zoom of the game's status and speech where they have a size of their own; 0 is Auto.
    own_size: i32,
    displays_at_edges: bool,
    sprite_limit: bool,
    hide_unseen: bool,
    /// Touches on the picture go to the game.
    touches: bool,
    /// The zoom for the world map, if it has one of its own.
    world_zoom: Option<i32>,
    slow_down: bool,
    /// A name may be typed on the game's naming screen.
    types: bool,
    /// The page `Game::STRIP` is shown in the empty space at the left of the picture.
    strip: bool,
    skip_opening: bool,
}

impl Choices {
    fn read(settings: &Settings, game: &GameTraits, device: Device) -> Choices {
        let get = |key| settings.get(key, game, device);
        let number = |key| get(key).parse().unwrap_or(0.0);
        Choices {
            volume: number("volume") as f32,
            autosave: number("autosave") as u64,
            exit_save: get("exitsave") == "on",
            exit_load: get("exitload") == "on",
            rewind: number("rewind"),
            game_speed: number("gameSpeed"),
            fast_speed: number("fastSpeed"),
            steps: get("fastButton") == "steps",
            quiet: get("messages") == "problems",
            slot: number("slot") as u8,
            view: PictureSettings {
                fill: get("view") == "fill",
                zoom: number("zoom") as i32,
                tv: get("shape") == "tv",
                whole: get("scaling") == "whole",
            },
            own_size: number("hudZoom") as i32,
            displays_at_edges: if game.panel_at_right { get("panelright") == "on" } else { get("panels") != "middle" },
            sprite_limit: get("sprites") != "all",
            hide_unseen: get("unexplored") == "off",
            touches: get("menuinput") == "on",
            world_zoom: (get("worldZoom") == "on").then(|| number("worldZoomLevel") as i32),
            slow_down: get("slowdown") == "on",
            types: get("typebar") == "on",
            strip: get("margin") == "on",
            skip_opening: get("skipOpening") == "on",
        }
    }
}

/// A copy of the last picture, because the console draws the next one over its own.
#[derive(Clone, Default)]
struct Shown {
    /// `Picture::part`, when only that part was copied.
    part: Option<[usize; 4]>,
    width: usize,
    height: usize,
    dots: Vec<u8>,
    second: Vec<u8>,
    rows: Vec<u8>,
    palettes: Vec<Palette>,
}

impl Shown {
    /// Copies the picture, or only `part` of it, which lies inside it. False when it is the same one: then nothing has
    /// to go to the screen.
    fn take(&mut self, image: &Image, part: Option<[usize; 4]>) -> bool {
        let Some([x, y, width, height]) = part else {
            let same = self.part.is_none()
                && (self.width, self.height) == (image.width, image.height)
                && self.dots == image.dots
                && self.second == image.second
                && self.rows == image.rows
                && self.palettes == image.palettes;
            if !same {
                (self.part, self.width, self.height) = (None, image.width, image.height);
                image.dots.clone_into(&mut self.dots);
                image.second.clone_into(&mut self.second);
                image.rows.clone_into(&mut self.rows);
                image.palettes.clone_into(&mut self.palettes);
            }
            return !same;
        };
        let cut = |dots: &[u8]| -> Vec<u8> {
            let rows = dots.chunks_exact(image.width).skip(y).take(height);
            rows.flat_map(|row| &row[x..x + width]).copied().collect()
        };
        let (dots, second, rows) = (cut(image.dots), cut(image.second), &image.rows[y..y + height]);
        let same = self.part == part && self.dots == dots && self.second == second && self.rows == rows && self.palettes == image.palettes;
        if !same {
            (self.part, self.width, self.height) = (part, width, height);
            (self.dots, self.second) = (dots, second);
            rows.clone_into(&mut self.rows);
            image.palettes.clone_into(&mut self.palettes);
        }
        !same
    }

    /// The small picture of a saved state. The pieces that the screen shows at a size of their own are put back where the game
    /// has them; `corner` is what `Picture::spot` tells of the picture's first pixel.
    fn small(&self, own: &[OwnPiece], corner: Spot) -> Vec<u8> {
        if self.dots.is_empty() {
            return Vec::new();
        }
        let image = Image {
            width: self.width,
            height: self.height,
            dots: &self.dots,
            second: &self.second,
            rows: &self.rows,
            palettes: &self.palettes,
            changed: false,
        };
        let mut colours = image.colours();
        own.iter().for_each(|piece| put_back(piece, corner, &mut colours, self.width));
        let pixels: Vec<u8> = colours.iter().flat_map(|c| c.to_le_bytes()).collect();
        picture::small_png(&pixels, self.width, self.height).unwrap_or_default()
    }
}

/// Draws a piece into a picture `width` pixels wide, at the game's own size. What lies outside is left out.
fn put_back(piece: &OwnPiece, corner: Spot, colours: &mut [u32], width: usize) {
    let [left, top, wide, _] = piece.at;
    for (y, row) in (top - corner.y..).zip(piece.dots.chunks_exact(wide as usize)) {
        let Some(line) = usize::try_from(y).ok().and_then(|y| colours.get_mut(y * width..(y + 1) * width)) else { continue };
        for (x, &dot) in (left - corner.x..).zip(row).filter(|(_, &dot)| dot != 0) {
            if let Some(to) = usize::try_from(x).ok().and_then(|x| line.get_mut(x)) {
                *to = dot;
            }
        }
    }
}

/// The game has written to battery RAM, and that is not in its file yet. Frames since the first and since the last write.
#[derive(Clone, Copy)]
struct Unwritten {
    first: u32,
    last: u32,
}

/// A rewind in progress.
struct Rewinding {
    since: u64,
    /// Frames still to go back.
    owed: f64,
    moved: bool,
}

pub struct Play {
    pub title: String,
    pub id: String,
    traits: GameTraits,
    /// The game's own facts, also for a release that its features do not support.
    game: Option<&'static Game>,
    pub(crate) console: Box<Genesis<InConsole>>,
    tweaks: Tweaks,
    /// The game's module, for a release that it supports.
    module: Option<&'static Module>,
    /// The copy is one of the files checked for the game.
    verified: bool,
    /// The picture's size as last passed to the pages.
    told_picture: Option<shared::pages::PictureShown>,
    /// Checks since the game last asked for a name; None while it does not ask.
    names: Option<u32>,
    /// The pages for the second screen.
    paged: Paged,
    /// What follows the play in a game without pages.
    view: Option<Box<dyn Said>>,
    /// Reports danger, which ends fast forward.
    look_out: Option<Box<dyn LookOut>>,
    /// See `older::window`.
    window: Option<(u32, u32)>,
    make: Box<dyn Fn() -> Genesis<InConsole> + Send>,
    saves: Saves,
    /// The name of the playthrough, which every state carries.
    playthrough: String,
    /// The console's frame in which the player first pressed something; 0 for a moment that was loaded.
    since: Option<u64>,
    /// The game took a touch or a key from the player, or follows one, since `Saves::played` was last told.
    touched: bool,
    /// `since` of the play before the last load, for Undo load state.
    since_before: Option<u64>,
    choices: Choices,
    pad_reader: PadReader,
    /// The console's buttons in the last frame.
    received: u32,
    fast: Fast,
    /// See `Follow::hurries`.
    hurries: bool,
    /// The fraction of a frame still to run.
    owed: f64,
    rewind: Rewind,
    rewinding: Option<Rewinding>,
    unwritten: Option<Unwritten>,
    /// The opening is being skipped.
    opening: bool,
    shown: Shown,
    /// The picture was not uploaded yet.
    new: bool,
    /// What the picture was last requested for: the screen, the console's size and `status_below`.
    sized: Option<(Option<Size>, ConsoleSize, u8)>,
    /// What `Panels::status_drawn` gave last.
    status_drawn: u8,
    /// The zoom for the world map is in use, and for how many frames a change has been due.
    on_world_map: bool,
    turning: u32,
    screen: Option<Size>,
    /// Whether the game's pages are in view beside the game: on a second screen, or in a column of this one.
    pages_beside: bool,
    /// The program's clock at the last frame.
    last: u64,
    halted: bool,
    /// What the state just loaded holds for the pages, until a frame is played or `redraw` has shown them the moment.
    loaded: Option<String>,
    /// The state of another copy, until the player answers.
    asking: Option<(Place, Box<Moment>)>,
    /// Lines for the player.
    said: Vec<String>,
    room: Vec<u8>,
    sides: Box<[[f32; 2048]; 2]>,
}

/// The game's save cannot be read or is not one for this cartridge, so the game was not started.
pub struct Unreadable {
    /// No copy of the save is intact, so that `Begin::NewGame` is possible.
    pub damaged: bool,
}

pub struct Start<'a> {
    pub copy: &'a Copy,
    pub rom: &'a Arc<Vec<u8>>,
    /// The ROM is then the BIOS of the Sega CD.
    pub disc: Option<&'a Inserted>,
    pub keeper: &'a Arc<Keeper>,
    pub settings: &'a Settings,
    pub device: Device,
    /// The version of the program.
    pub version: &'a str,
    pub begin: Begin,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Begin {
    Usual,
    /// The player's choice after `Unreadable`: what cannot be read stays as it is, and nothing is saved.
    WithoutSaving,
    /// Puts the damaged save aside and starts without one. The Exit state, which may hold the lost progress, is not loaded.
    NewGame,
    /// Without the Exit state, which would bring back the region of the console it was made on.
    OtherRegion,
}

impl Play {
    /// Switches the console on. Nothing runs before the game's own save has been read.
    pub fn start(start: Start) -> Result<Play, Unreadable> {
        let Start { copy, rom, disc, keeper, settings, device, version, begin } = start;
        let without_saving = begin == Begin::WithoutSaving;
        let module: Option<&'static Module> = copy.game.filter(|_| copy.extras).map(|n| GAMES[n]);
        let traits = match copy.game {
            Some(n) => screens::traits(&FACTS[n], copy.extras, &copy.version),
            None => GameTraits { id: copy.id.clone(), ..Default::default() },
        };
        let choices = Choices::read(settings, &traits, device);
        // The cartridge's hardware is the same in every copy, also in one the game's features do not fit.
        let game = copy.game.map(|n| GAMES[n].game);
        // A disc runs only on the console it was made for.
        let console = if disc.is_some() { "auto".into() } else { settings.get("console", &traits, device) };
        let setup = mdengine::genesis::Settings {
            region: match Console::choose(copy.console, rom, &console) {
                Console::Overseas => Region::Overseas,
                Console::Japan => Region::Japan,
                Console::Europe => Region::Europe,
            },
            six_button: game.is_some_and(|g| g.six_button),
            saves: game.and_then(shared::saves),
            addon: match disc {
                Some(_) => Some(mdcd::plugged),
                #[cfg(feature = "mars")]
                None => md32x::is_32x(rom).then_some(md32x::plugged),
                #[cfg(not(feature = "mars"))]
                None => None,
            },
        };
        let window = older::window(rom, setup.saves);
        let all = module.map_or(&[][..], |m| m.tweaks);
        let playing = Playing {
            id: copy.id.clone(),
            rom: rom.clone(),
            copy: disc.map_or_else(|| rom::copy_mark(rom), |disc| disc_copy(&disc.mark, rom)),
            disc: disc.is_some(),
            proof: proof::of(&copy.id),
            tweaked: Box::new({
                let rom = rom.clone();
                move |address, word| tweaks::change(all, &rom, address, word)
            }),
            older: older::moment,
            program: version.into(),
        };
        let cartridge = rom.clone();
        #[cfg(feature = "mars")]
        let is_32x = md32x::is_32x(rom);
        let make = move || {
            let plain = || {
                #[cfg(feature = "mars")]
                if is_32x {
                    return InConsole::plain(Box::new(md32x::Picture::default()));
                }
                InConsole::plain(Box::new(Renderer::new()))
            };
            let game = module.map_or_else(plain, |m| InConsole::new(m, &cartridge));
            Genesis::new(cartridge.to_vec(), setup, game)
        };
        let mut console = Box::new(make());
        if let (Some(disc), Some(addon)) = (disc, console.board.mem.addon_mut()) {
            mdcd::insert(addon, Some(disc.disc.clone()));
        }
        let mut said = Vec::new();
        // Only cartridges used the ROM checksum as their old save id. For a disc the ROM is the shared BIOS.
        if disc.is_none() && copy.known.is_some() && !without_saving {
            // It may have been played before the program knew it, under another name.
            let (moved, separate) =
                library::become_known_with_notice(&mut keeper.store(), rom, &copy.id).map_err(|_| Unreadable { damaged: false })?;
            if separate {
                said.push("Some older saves for this copy stayed separate. You may see another copy's progress. Check before saving.".into());
            }
            if moved.unread {
                said.push("Some older saves are unreadable. Originals kept.".into());
            }
        }
        let mut saves = Saves::new(keeper.clone(), playing);
        let size = console.board.mem.battery.len();
        let kept = if begin == Begin::NewGame { saves.put_cartridge_aside(size) } else { saves.cartridge_of(size) };
        if without_saving {
            saves.play_without_saving();
        }
        match kept {
            Ok(Some(kept)) if console.set_battery(&kept.bytes) => {
                if copy.known == Some(rom::Known::Likely) && !without_saving {
                    // An unverified copy could spoil the save of the real game: the one from before its first run is kept.
                    let aside = format!("{}.{}", saves.cartridge_key(), &rom::sha1(rom)[..8]);
                    keeper.store().copy_aside_once(&aside, &kept.bytes).map_err(|_| Unreadable { damaged: false })?;
                }
                if kept.earlier {
                    said.push("Damaged save. Using the previous copy.".into());
                }
            }
            Ok(None) => said.extend(saves.other_size().map(String::from)),
            _ if without_saving => {}
            // A save that was cut short: no copy's memory has its size.
            why => return Err(Unreadable { damaged: matches!(why, Ok(Some(_)) | Err(Trouble::Damaged)) }),
        }
        // A state in which the game starts with this memory.
        let state = |memory: &[u8]| {
            let mut fresh = make();
            fresh.set_battery(memory).then(|| fresh.save_state())
        };
        said.extend(saves.place_earlier(state));
        saves.refresh();
        let (paged, view) = Paged::open(module, rom, disc.map(|inserted| &inserted.disc), &saves, settings);
        let notes = follow::around(saves.notebook());
        let mut play = Play {
            title: copy.title.clone(),
            id: copy.id.clone(),
            traits,
            game,
            console,
            tweaks: Tweaks::new(all, rom),
            module,
            verified: copy.known == Some(rom::Known::Verified),
            paged,
            view,
            look_out: module.and_then(|m| (m.slow_down?.open)(rom)),
            window,
            make: Box::new(make),
            saves,
            playthrough: String::new(),
            since: None,
            touched: false,
            since_before: None,
            choices,
            told_picture: None,
            names: None,
            pad_reader: PadReader::new(Keymap::pad(false, &Places::new())),
            received: 0,
            fast: Fast::default(),
            hurries: false,
            owed: 0.0,
            rewind: Rewind::default(),
            rewinding: None,
            unwritten: None,
            opening: false,
            shown: Shown::default(),
            new: false,
            sized: None,
            status_drawn: 0,
            on_world_map: false,
            turning: 0,
            screen: None,
            pages_beside: false,
            last: 0,
            halted: false,
            loaded: None,
            asking: None,
            said,
            room: Vec::new(),
            sides: Box::new([[0.0; 2048]; 2]),
        };
        play.pad_reader.flicks = game.map_or(&[], |game| game.right_stick.0);
        if let Some(follow) = play.follow() {
            follow.open(rom, disk::now(), notes);
        }
        play.settings_changed(settings, device);
        play.skip_opening();
        if play.choices.exit_load && begin == Begin::Usual {
            match play.saves.exit_at_start(disk::now()) {
                Ok(Some(moment)) => play.apply(Place::Exit, &moment),
                Ok(None) => {}
                Err(line) => play.said.push(line),
            }
        }
        Ok(play)
    }

    /// To be called after a change of any setting. The console's region counts from the next start. True when a choice of
    /// the pages changed.
    pub fn settings_changed(&mut self, settings: &Settings, device: Device) -> bool {
        self.choices = Choices::read(settings, &self.traits, device);
        let paged = self.tell_pages(settings);
        self.tweaks.choose(settings, &self.traits);
        let mut map = Keymap::pad_on(device, &self.own_places().1);
        map.load(settings.raw(KEPT_PAD));
        self.pad_reader.set_map(map);
        self.set_stick_tabs(self.traits.chooses_right_stick() && settings.get("rightStick", &self.traits, device) == "tabs");
        self.pad_reader.marks = settings.get("markbutton", &self.traits, device) == "on";
        self.console.game.let_touches(self.choices.touches);
        self.rewind.set_length(self.choices.rewind);
        self.console.cpu_speed = settings.get("cpuSpeed", &self.traits, device).parse().unwrap_or(1.0);
        self.sized = None;
        self.new = true;
        paged
    }

    /// Whether the right stick changes the tabs, and nothing of it reaches the game. The change waits for the stick's middle.
    pub fn set_stick_tabs(&mut self, on: bool) {
        self.pad_reader.set_tabs(on);
    }

    /// The tab that a push of the right stick to this side leads to: -1 for the previous, 1 for the next, 0 for none.
    pub fn stick_tab(&self, side: &str) -> i32 {
        match self.pad_reader.right_stick().iter().find(|(to, _)| *to == side) {
            Some((_, "panelPrev")) => -1,
            Some((_, "panelNext")) => 1,
            _ => 0,
        }
    }

    /// The Tweaks of the game, and the names of those that do not fit this copy.
    pub fn tweaks(&self) -> (&'static [Tweak], &[&'static str]) {
        (self.tweaks.all, &self.tweaks.refused)
    }

    /// Fast forward stays on until this is called again; on Steps it is back to normal.
    pub fn keep_fast(&mut self) {
        let on = !self.choices.steps && !self.fast.locked;
        self.fast.stop();
        self.fast.locked = on;
    }

    /// The picture's area on the screen.
    pub fn area(&self, screen: Size) -> Area {
        self.picture_settings().area(screen, self.console_size(), self.shown.width, self.shown.height)
    }

    /// The console's buttons that are pressed.
    pub fn received(&self) -> u32 {
        self.received
    }

    /// The Tweaks that are on, by their names in the settings.
    pub fn tweaks_on(&self) -> Vec<&'static str> {
        self.tweaks.on().map(|tweak| tweak.id).collect()
    }

    /// The frame rate to ask the host for: the console's own. A faster game runs several frames at once.
    pub fn rate(&self) -> f64 {
        self.own_rate() * self.speed().min(1.0)
    }

    fn own_rate(&self) -> f64 {
        let vdp = &self.console.board.vdp;
        // Read from the VDP, because a state from the console of another region may have been loaded.
        let region = if vdp.lines_per_frame > 262 { Region::Europe } else { Region::Overseas };
        region.master_clock() / LINE_CLOCKS / vdp.lines_per_frame as f64
    }

    pub fn speed(&self) -> f64 {
        if self.rewinding.is_some() {
            return 1.0;
        }
        if self.opening {
            return SKIPPING;
        }
        if self.hurries {
            return self.choices.fast_speed;
        }
        self.own_speed()
    }

    /// Runs fast from power-on to the title screen, if the player wants that and the title screen is recognised.
    fn skip_opening(&mut self) {
        self.opening = self.choices.skip_opening && self.title_ready().is_some();
    }

    fn title_ready(&mut self) -> Option<bool> {
        following(&mut self.paged, &mut self.view)?.title_ready(&self.console.board.mem.ram[..])
    }

    /// The speed the player set.
    fn own_speed(&self) -> f64 {
        self.fast.speed(self.choices.steps, self.choices.fast_speed, self.choices.game_speed)
    }

    /// Runs one frame for the screen, `now` on the program's clock. Returns the program's action that the player asked for.
    /// `more` is what is held on other devices than a controller.
    pub fn frame(&mut self, pads: &[mdhost::Pad], more: Held, seen: bool, now: u64, sound: &mut Vec<[i16; 2]>) -> Option<System> {
        let elapsed = now.saturating_sub(self.last).min(250);
        self.last = now;
        self.loaded = None;
        self.request_size();
        let held = self.pad_reader.read(pads).and(more);
        self.received = held.console;
        let asked = match held.asked {
            Some(System::SaveState) => {
                self.save();
                None
            }
            Some(System::LoadState) => {
                self.load(Place::Slot(self.choices.slot));
                None
            }
            asked => asked,
        };
        if held.rewind && !self.halted && !self.opening && !self.step_down() {
            if self.rewind.is_on() {
                self.rewind_step(now, elapsed);
                return asked;
            }
            self.say_once(rewind::IS_OFF);
        }
        self.end_rewind();
        self.fast.button(held.fast, self.choices.steps, now);
        self.run(held, seen, sound);
        if self.halted {
            return asked;
        }
        self.look_out();
        self.keep_pages(now as f64 / 1000.0);
        let touched = std::mem::take(&mut self.touched);
        self.saves.played(elapsed, touched || held.console != 0);
        let moment = self.now();
        if self.saves.auto_due(self.choices.autosave, Reason::Timer, moment) {
            let made = self.moment();
            self.saves.autosave(made, Reason::Timer, moment);
        }
        asked
    }

    /// On Steps, the rewind button while sped up goes one step down, and does nothing else until it is released.
    fn step_down(&mut self) -> bool {
        let down = self.choices.steps && self.rewinding.is_none() && self.fast.step_down();
        if down {
            self.pad_reader.await_release();
        }
        down
    }

    /// Runs as many frames as the speed needs, and draws the last.
    fn run(&mut self, held: Held, seen: bool, sound: &mut Vec<[i16; 2]>) {
        let speed = self.speed();
        self.owed += speed.max(1.0);
        let begun = Instant::now();
        while self.owed >= 1.0 && !self.halted {
            self.owed -= 1.0;
            if self.owed >= 1.0 && begun.elapsed() > FAST {
                // The device does not keep up: the remaining frames are dropped, so that the controls stay responsive.
                self.owed = 0.0;
            }
            self.prepare(held);
            self.console.draw = seen && self.owed < 1.0;
            if self.console.draw {
                self.follow_map();
                self.request_size();
            }
            self.console.run_frame();
            let [left, right] = &mut *self.sides;
            let count = self.console.drain_sound(left, right);
            if speed::sound_plays(speed) {
                let level = 32767.0 * self.choices.volume;
                sound.extend(left[..count].iter().zip(&right[..count]).map(|(l, r)| [(l * level) as i16, (r * level) as i16]));
            }
            self.after_frame();
            if self.opening && (self.title_ready() == Some(true) || self.console.frame > LONGEST_OPENING) {
                (self.opening, self.owed) = (false, 0.0);
            }
        }
        if self.console.draw {
            self.take_picture();
        }
    }

    /// Before a frame that is played: applies the Tweaks and sets the buttons, to which the game's touch controls and
    /// what follows the play may add.
    fn prepare(&mut self, held: Held) {
        self.said.extend(self.tweaks.apply(&mut self.console));
        self.pass_wishes();
        let six = self.six_button();
        let any = held.console != 0 || held.fast || held.rewind;
        let follow = following(&mut self.paged, &mut self.view);
        let console = &mut *self.console;
        let asked = follow.map(|f| (f.pad(&console.board.mem.ram[..], held.console, any), f.hurries()));
        let (more, hurries) = asked.unwrap_or_default();
        self.hurries = hurries;
        console.board.io.pads.iter_mut().for_each(|pad| pad.six_button = six);
        console.game.right_stick(held.right_stick);
        console.game.left_stick(held.left_stick);
        let buttons = console.game.buttons(&console.cpu, &mut console.board, held.console);
        console.set_buttons(0, buttons | more);
        self.touched |= more != 0;
        if buttons | more != 0 {
            self.since.get_or_insert(console.frame);
        }
    }

    /// Runs once for each picture, at any speed, so that a danger from before fast forward is not taken for new.
    fn look_out(&mut self) {
        let news = self.look_out.as_mut().and_then(|l| l.look(&self.console.board.mem.ram[..]));
        if let Some(why) = news.filter(|_| self.choices.slow_down && self.own_speed() > self.choices.game_speed) {
            self.fast.stop();
            self.said.push(format!("{why}: back to normal speed."));
        }
    }

    /// What lies at a pixel of the picture, for `touch`.
    pub fn spot(&self, x: i32, y: i32) -> Spot {
        self.console.game.picture.spot(x, y)
    }

    /// Whether touches on the picture are for the game.
    pub fn takes_touches(&self) -> bool {
        self.choices.touches && self.console.game.has_hand()
    }

    /// The player touched the picture, or the map or a button on a page of the game. `shared::touch::Fingers` makes the
    /// first of these from fingers. False when the game does nothing with it.
    pub fn touch(&mut self, touch: Touch) -> bool {
        let page = matches!(touch, Touch::Map { .. } | Touch::Press { .. });
        let console = &mut *self.console;
        let taken = (page || self.choices.touches) && console.game.touch(&console.cpu, &console.board, touch);
        self.touched |= taken;
        taken
    }

    /// A key for the game's own menus, where the player lets touches go to them; see `shared::touch::Hand::key`.
    pub fn key(&mut self, key: char) -> bool {
        let console = &mut *self.console;
        let taken = self.choices.touches && console.game.key(&console.cpu, &console.board, key);
        self.touched |= taken;
        taken
    }

    /// Copies the picture just drawn, and notes whether it differs from the one on the screen.
    fn take_picture(&mut self) {
        // Only with View on Fill: Original always shows the whole frame. And only while the pages are in view, as they
        // show what the part leaves out. Where that is empty, the part needs no pages, but it has to come out larger.
        let picture = &self.console.game.picture;
        let part = picture.part().filter(|&[_, _, width, height]| {
            let larger = || self.screen.is_some_and(|screen| self.picture_settings().enlarges(screen, self.console_size(), width, height));
            self.choices.view.fill && if picture.rest_is_empty() { larger() } else { self.pages_beside }
        });
        let image = self.console.game.image();
        let part = part.filter(|&[x, y, w, h]| w > 0 && h > 0 && x + w <= image.width && y + h <= image.height);
        if image.changed || self.shown.dots.is_empty() || part != self.shown.part {
            self.new |= self.shown.take(&image, part);
            if self.tweaks.marks && self.shown.part.is_none() {
                let marks = self.console.game.picture.marks(&Machine::new(&self.console.board.mem, &self.console.board.vdp));
                marks::draw(&marks, self.shown.width, &mut self.shown.dots, &mut self.shown.palettes);
            }
        }
    }

    fn after_frame(&mut self) {
        if self.console.cpu.halted {
            self.halted = true;
            self.said.push(STOPPED.into());
        }
        // A return to the title screen starts no new playthrough: `Follow::after_frame` tells when it is another one.
        if self.playthrough.is_empty() {
            self.playthrough = new_tag();
        }
        if let Some(view) = &mut self.view {
            view.after_frame(&Machine::new(&self.console.board.mem, &self.console.board.vdp));
        }
        let follow = following(&mut self.paged, &mut self.view);
        if let Some(name) = follow.and_then(|f| f.after_frame(now_in(&self.console, self.console.frame))) {
            self.playthrough = name;
        }
        self.pass_answers();
        self.tell_picture();
        self.update_name_box();
        let written = self.console.battery_changed();
        if written {
            self.paged.second.pages().save_written();
        }
        self.show_pages();
        self.watch_battery(written);
        if self.rewind.is_on() && !self.opening && self.console.frame % rewind::EVERY as u64 == 0 {
            let room = std::mem::take(&mut self.room);
            self.room = self.state(room);
            self.rewind.push(&self.room, self.console.frame as u32, &self.playthrough);
        }
    }

    /// Writes battery RAM to its file once the game has stopped writing to it.
    fn watch_battery(&mut self, written: bool) {
        if written {
            self.unwritten.get_or_insert(Unwritten { first: 0, last: 0 }).last = 0;
        }
        let Some(unwritten) = &mut self.unwritten else { return };
        unwritten.first += 1;
        unwritten.last += 1;
        if unwritten.last > QUIET || unwritten.first > LONGEST {
            self.write_battery();
        }
    }

    fn write_battery(&mut self) {
        self.unwritten = None;
        self.saves.keep_cartridge(&self.console.board.mem.battery);
    }

    /// The same before the current moment is left, when the game may be in the middle of writing. The console runs on until
    /// the game is done, battery RAM goes to the file, and the console's state is restored: the file must not hold half a
    /// save. What the game writes later is saved as usual.
    fn finish_battery_write(&mut self) {
        let Some(before) = self.unwritten else { return };
        let here = self.console.save_state();
        self.console.draw = false;
        let mut quiet = before.last;
        for _ in 0..LONGEST {
            if quiet > QUIET || self.console.cpu.halted {
                break;
            }
            self.console.set_buttons(0, 0);
            self.console.run_frame();
            quiet = if self.console.battery_changed() { 0 } else { quiet + 1 };
        }
        let written = (quiet > QUIET).then(|| self.console.board.mem.battery.clone());
        self.console.load_state(&here);
        match written {
            Some(memory) => self.saves.keep_cartridge(&memory),
            // The game never stopped writing: battery RAM as it is now.
            None => self.saves.keep_cartridge(&self.console.board.mem.battery),
        }
    }

    fn rewind_step(&mut self, now: u64, elapsed: u64) {
        if self.rewinding.is_none() {
            // The file must not lose a save made just before.
            self.finish_battery_write();
            self.unwritten = None;
            self.rewinding = Some(Rewinding { since: now, owed: 0.0, moved: false });
        }
        let per_ms = self.own_rate() / 1000.0;
        let Some(back) = &mut self.rewinding else { return };
        back.owed += elapsed as f64 * per_ms * rewind::speed((now - back.since) as f64);
        // The first step shows the newest moment.
        let mut moved = !back.moved;
        while back.owed >= rewind::EVERY as f64 {
            back.owed -= rewind::EVERY as f64;
            if !self.rewind.step_back() {
                back.owed = 0.0;
                break;
            }
            moved = true;
        }
        let Some((state, _, _)) = self.rewind.newest().filter(|_| moved) else { return };
        back.moved = true;
        self.tweaks.restore(&mut self.console, &state);
        self.console.load_state(&state);
        self.drop_wishes();
        // The pages do not follow a rewind: the picture shows the whole status display.
        self.request_size();
        // One frame from there draws the picture. Its sound and its writes are dropped.
        self.console.set_buttons(0, 0);
        self.console.draw = true;
        self.console.run_frame();
        self.console.battery_changed();
        self.silence();
        self.take_picture();
    }

    /// The button was released: the game goes on from the moment shown.
    fn end_rewind(&mut self) {
        let Some(back) = self.rewinding.take() else { return };
        if let Some((_, number, tag)) = self.rewind.newest().filter(|_| back.moved) {
            let tag = tag.to_string();
            self.playthrough.clone_from(&tag);
            self.tell_jump(number as u64, &tag);
            // The frame that drew this moment counts as the last one played.
            self.show_pages();
        }
        self.saves.begin();
        self.pad_reader.await_release();
    }

    /// Drops the sound of frames that nobody played.
    fn silence(&mut self) {
        let [left, right] = &mut *self.sides;
        while self.console.drain_sound(left, right) > 0 {}
    }

    /// Whether no game is in progress; None where that is not known.
    fn told_title(&self) -> Option<bool> {
        let machine = Machine::new(&self.console.board.mem, &self.console.board.vdp);
        self.module.and_then(|module| (module.at_title)(&machine))
    }

    /// Whether nothing here is worth saving, least of all over an earlier state. After rewinding to the beginning too,
    /// because the console's frame number goes back with it.
    fn at_title(&self) -> bool {
        let played = |since| self.console.frame.saturating_sub(since) >= WORTH;
        self.told_title().unwrap_or_else(|| !self.since.is_some_and(played))
    }

    /// Until the game is opened again or reset, also after a load: that the disc can be read again would have to be tried.
    fn disc_lost(&self) -> bool {
        self.console.board.mem.addon().is_some_and(mdcd::disc_lost)
    }

    fn now(&self) -> Now {
        Now {
            ms: self.last,
            at_title: self.at_title(),
            rewinding: self.rewinding.is_some(),
            stopped: self.halted || self.disc_lost(),
        }
    }

    /// The console's state, with the Tweaks it runs with.
    fn state(&mut self, room: Vec<u8>) -> Vec<u8> {
        let mut state = self.console.save_state_in(room);
        self.tweaks.record(&self.console, &mut state);
        state
    }

    /// The current moment as a saved state. Its picture is encoded later, on the thread that writes.
    fn moment(&mut self) -> impl FnOnce() -> Moment + Send + 'static {
        let (console, tag, shown) = (self.state(Vec::new()), self.playthrough.clone(), self.shown.clone());
        let view = self.paged.second.pages().state();
        let picture = &self.console.game.picture;
        let (own, corner) = (picture.own_sizes().map_or(Vec::new(), |own| own.pieces.clone()), picture.spot(0, 0));
        move || Moment { console, tag, view, picture: shown.small(&own, corner), ..Default::default() }
    }

    pub fn save(&mut self) {
        self.end_rewind();
        if self.halted {
            return self.said.push(STOPPED.into());
        }
        let moment = self.moment();
        self.saves.save(self.choices.slot, moment);
    }

    pub fn load(&mut self, place: Place) {
        match self.saves.read(place) {
            Ok(Read::Ready(moment)) => self.apply(place, &moment),
            Ok(Read::Ask(moment)) => self.asking = Some((place, moment)),
            Ok(Read::Nothing(line)) => self.said.push(line),
            Err(why) => self.said.push(not_read(&why).into()),
        }
    }

    /// The question to the player that is open: its title, its text, yes and no.
    pub fn question(&self) -> Option<[&'static str; 4]> {
        self.asking.as_ref().map(|_| OTHER_COPY_ASK)
    }

    pub fn answer(&mut self, yes: bool) {
        if let Some((place, moment)) = self.asking.take().filter(|_| yes) {
            self.apply(place, &moment);
        }
        self.await_release();
    }

    fn apply(&mut self, place: Place, moment: &Moment) {
        self.end_rewind();
        self.finish_battery_write();
        let view = self.paged.second.pages().state();
        let before = Moment { console: self.state(Vec::new()), tag: self.playthrough.clone(), view, ..Default::default() };
        if !self.load_console(&moment.console) {
            return self.said.push(NOT_TAKEN.into());
        }
        self.since_before = std::mem::replace(&mut self.since, Some(0));
        let line = self.saves.loaded(place, moment, before);
        self.said.push(line);
        self.after_jump(&moment.tag);
        self.tell_jump(self.console.frame, &moment.tag);
        self.paged.second.pages().set_state(&moment.view, self.console.frame + 1);
        self.loaded = Some(moment.view.clone());
    }

    pub fn undo_load(&mut self) {
        // First what was played since: `undo_load` may put back the cartridge's save from before the load.
        self.finish_battery_write();
        match self.saves.undo_load() {
            Ok(before) => {
                self.load_console(&before.console);
                self.since = self.since_before;
                self.after_jump(&before.tag);
                self.tell_jump(self.console.frame, &before.tag);
                self.paged.second.pages().set_state(&before.view, self.console.frame + 1);
                self.loaded = Some(before.view);
                self.said.push("Load undone".into());
            }
            Err(line) => self.said.push(line.into()),
        }
    }

    pub fn undo_save(&mut self) {
        let (Ok(line) | Err(line)) = self.saves.undo_save();
        self.said.push(line.into());
    }

    /// Loads a state of this program or an older one into the console. False when it does not fit; then nothing has
    /// changed.
    fn load_console(&mut self, console: &[u8]) -> bool {
        if older::is_older(console) {
            let mut fresh = (self.make)();
            fresh.board.mem.battery.clone_from(&self.console.board.mem.battery);
            let parts = older::parts(console, &fresh.save_state(), self.window);
            // An old state does not say which Tweaks were on: they stay, and the settings count again.
            return parts.is_ok_and(|parts| self.console.load_state(&parts));
        }
        let mut before = Vec::new();
        self.tweaks.record(&self.console, &mut before);
        self.tweaks.restore(&mut self.console, console);
        let fits = self.console.load_state(console);
        if !fits {
            self.tweaks.restore(&mut self.console, &before);
        }
        fits
    }

    /// Tells what follows the play that another moment was loaded, with its frame number and the name of its
    /// playthrough. A reset needs no call: the frame number starts again.
    fn tell_jump(&mut self, number: u64, name: &str) {
        let follow = following(&mut self.paged, &mut self.view);
        if let Some(follow) = follow {
            follow.jumped(now_in(&self.console, number), name);
        }
    }

    /// Resets what belonged to the time before a load, an undo or a reset.
    fn after_jump(&mut self, tag: &str) {
        self.playthrough = tag.into();
        self.drop_wishes();
        self.rewind.clear();
        self.loaded = None;
        (self.unwritten, self.opening) = (None, false);
        self.console.battery_changed();
        self.halted = self.console.cpu.halted;
        if let Some(look_out) = &mut self.look_out {
            look_out.forget();
        }
        self.owed = 0.0;
        self.fast = Fast::default();
        self.pad_reader.await_release();
        self.silence();
    }

    /// What a page asked for and no frame has taken yet belongs to the moment left behind.
    fn drop_wishes(&mut self) {
        while self.paged.second.pages().wish().is_some() {}
    }

    /// Power off and on. The game's own saves stay.
    pub fn reset(&mut self) {
        self.end_rewind();
        self.finish_battery_write();
        self.console.power_cycle();
        self.since = None;
        self.after_jump("");
        self.skip_opening();
        self.saves.begin();
    }

    /// Moves `step` slots on from the one that Save state and Load state use.
    pub fn change_slot(&mut self, step: i32, settings: &mut Settings) {
        self.set_slot(step_slot(self.choices.slot, step), settings);
        let held = if self.saves.shown(Place::Slot(self.choices.slot)).is_some() { "saved" } else { "empty" };
        self.said.push(format!("Slot {}: {held}", self.choices.slot));
    }

    fn set_slot(&mut self, slot: u8, settings: &mut Settings) {
        self.choices.slot = slot;
        settings.set("slot", &slot.to_string(), &self.traits);
    }

    /// The menu opens, or the game is paused for another reason.
    pub fn pause(&mut self) {
        self.end_rewind();
        self.console.game.paused();
        self.autosave(Reason::Menu);
        self.await_release();
    }

    fn autosave(&mut self, reason: Reason) {
        let now = self.now();
        if self.saves.auto_due(self.choices.autosave, reason, now) {
            let moment = self.moment();
            self.saves.autosave(moment, reason, now);
        }
    }

    /// Saves everything before the app goes to the background, changes the game or exits. The system may end the process at
    /// any moment, so the most important comes first: the game's own save, then the autosave. The Exit state is last, because
    /// at the next start it counts only when nothing of this game was saved after it. The caller waits until all of it is
    /// written.
    pub fn leave(&mut self) {
        self.end_rewind();
        self.finish_battery_write();
        self.autosave(Reason::Hidden);
        if let Some(follow) = self.follow() {
            follow.close(disk::now());
        }
        self.keep_pages(f64::INFINITY);
        if self.choices.exit_save && self.saves.exit_allowed(self.now()) {
            let moment = self.moment();
            self.saves.save_exit(moment);
        }
        self.await_release();
    }

    /// Ignores what is held now until all of it is released, also in combinations with Select.
    pub fn await_release(&mut self) {
        self.pad_reader.start_over();
    }

    /// The system let go of a controller: only these buttons are still held, by their numbers.
    pub fn let_go(&mut self, held: u32) {
        self.pad_reader.let_go(held);
    }

    /// Takes the messages for the player that have come since the last call.
    pub fn news(&mut self) -> Vec<String> {
        if self.console.board.mem.addon_mut().is_some_and(mdcd::read_failed) {
            // A damaged file stays damaged when the game is opened again.
            let what = if self.disc_lost() { "Put the card back, then open the game again." } else { "Check the file and storage." };
            self.said.push(format!("Couldn't read the disc. {what}"));
        }
        for say in self.saves.news(self.last) {
            match say {
                Say::Line(line) => self.said.push(line),
                Say::News(line) if !self.choices.quiet => self.said.push(line),
                Say::News(_) => {}
                Say::NotSaved => self.say_once("Save incomplete. Retrying. Check free space."),
            }
        }
        std::mem::take(&mut self.said)
    }

    /// Adds a line to those that `news` returns.
    pub fn say(&mut self, line: String) {
        self.said.push(line);
    }

    /// A save was asked for and is not in its file yet.
    pub fn writing(&self) -> bool {
        self.saves.writing()
    }

    fn say_once(&mut self, line: &str) {
        if !self.said.iter().any(|said| said == line) {
            self.said.push(line.into());
        }
    }

    pub fn set_screen(&mut self, screen: Option<Size>, pages_beside: bool) {
        (self.screen, self.pages_beside) = (screen, pages_beside);
    }

    fn console_size(&self) -> ConsoleSize {
        let vdp = &self.console.board.vdp;
        ConsoleSize { width: if vdp.h40() { 320 } else { 256 }, height: vdp.picture_lines }
    }

    /// The player's settings for the picture, with the world map's zoom while that is shown.
    fn picture_settings(&self) -> PictureSettings {
        let zoom = self.choices.world_zoom.filter(|_| self.on_world_map);
        PictureSettings { zoom: zoom.unwrap_or(self.choices.view.zoom), ..self.choices.view }
    }

    /// Changes to the world map's zoom and back, once the change has lasted for a few frames.
    fn follow_map(&mut self) {
        let now = self.choices.world_zoom.is_some() && self.console.game.picture.on_world_map() == Some(true);
        self.turning = if now == self.on_world_map { 0 } else { self.turning + 1 };
        if self.turning >= TURNS {
            (self.on_world_map, self.turning, self.sized) = (now, 0, None);
        }
    }

    /// The parts of the game's status display that a second screen shows now, from `Panels::status_drawn`.
    pub fn status_on_second(&mut self, drawn: u8) {
        self.status_drawn = drawn;
    }

    /// Those that the picture leaves out, with any View: drawn there, and still on the page that is up. None in a
    /// rewind, which the pages do not follow.
    fn status_below(&mut self) -> u8 {
        if self.status_drawn == 0 || !self.paged.own || self.rewinding.is_some() {
            return 0;
        }
        self.status_drawn & self.paged.second.pages().status_shown()
    }

    /// Whether the still picture leaves out something else than it should now.
    pub fn status_moved(&mut self) -> bool {
        let Some((_, _, asked)) = self.sized.filter(|_| !self.halted && self.has_picture()) else { return false };
        asked != self.status_below()
    }

    /// Asks the game for a picture that fits the screen, when either has changed, and tells it what the player has seen.
    fn request_size(&mut self) {
        let pages = self.paged.second.pages();
        if pages.hides_unseen() {
            let seen = self.choices.hide_unseen.then(|| pages.seen().map_or(Seen::default(), |c| Seen { width: c.width, height: c.height, cells: &c.seen }));
            self.console.game.picture.hide_unseen(seen);
        }
        let own = self.console_size();
        let status_below = self.status_below();
        let now = Some((self.screen, own, status_below));
        if self.sized == now {
            return;
        }
        self.sized = now;
        let view = self.picture_settings();
        let Choices { displays_at_edges, sprite_limit, .. } = self.choices;
        let mut asked = Asked { displays_at_edges, status_below, sprite_limit, own_sizes: true, ..Asked::default() };
        let screen = self.screen.filter(|_| self.traits.wide);
        if let Some((screen, (width, height))) = screen.and_then(|screen| Some((screen, view.widescreen(screen, own)?))) {
            (asked.width, asked.height) = (width, height);
            // A zoom may be too large for the screen, which cuts off the picture.
            let area = view.area(screen, own, width as usize, height as usize);
            let seen = |all: i32, shown: i32, of: i32| if of > shown { all * shown / of } else { i32::MAX };
            asked.seen_width = seen(width, screen.width, area.width);
            asked.seen_height = seen(height, screen.height, area.height);
        }
        self.console.game.picture.ask(asked);
    }

    pub fn has_picture(&self) -> bool {
        !self.shown.dots.is_empty()
    }

    /// Whether the picture must be uploaded.
    pub fn picture_changed(&self) -> bool {
        self.new
    }

    pub fn picture(&mut self, screen: Size) -> (Picture<'_>, Area) {
        self.new = false;
        let shown = &self.shown;
        let area = self.picture_settings().area(screen, self.console_size(), shown.width, shown.height);
        let picture = Picture {
            width: shown.width,
            height: shown.height,
            dots: &shown.dots,
            second: &shown.second,
            rows: &shown.rows,
            palettes: &shown.palettes,
        };
        (picture, area)
    }
}

/// The console's current state for what follows the play, under this frame number.
fn now_in(console: &Genesis<InConsole>, number: u64) -> Frame<'_> {
    Frame { rom: console.board.mem.rom(), ram: &console.board.mem.ram[..], number, now: disk::now() }
}

/// A unique name for a playthrough: the time, and a part of its nanoseconds.
fn new_tag() -> String {
    let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
    format!("{:08x}{:06x}", since.as_millis() as u32, since.subsec_nanos() % 0xff_ffff)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    use mdprogram::discs;
    use mdprogram::disk::Folder;
    use mdprogram::store::{beside, Store};

    #[test]
    fn a_part_of_the_picture_is_copied_alone() {
        let (dots, palettes): (Vec<u8>, _) = ((0..12).collect(), vec![[0u32; 256]]);
        let image = Image { width: 4, height: 3, dots: &dots, second: &[], rows: &[0, 1, 2], palettes: &palettes, changed: true };
        let mut shown = Shown::default();
        assert!(shown.take(&image, Some([1, 1, 2, 2])));
        assert_eq!((shown.width, shown.height, &shown.dots[..], &shown.rows[..]), (2, 2, &[5, 6, 9, 10][..], &[1, 2][..]));
        assert!(!shown.take(&image, Some([1, 1, 2, 2])), "the same part again is nothing new");
        // Without a part the whole frame is back at once.
        assert!(shown.take(&image, None));
        assert_eq!((shown.part, shown.width, shown.height, shown.dots.len()), (None, 4, 3, 12));
    }

    #[test]
    fn a_small_picture_has_the_pieces_where_the_game_has_them() {
        // Four by three, with the console's own picture from its second column and row on.
        let corner = Spot { x: -1, y: -1, display: false };
        let drawn = |at, dots: &[u32]| {
            let mut colours = vec![9; 12];
            put_back(&OwnPiece { at, dots: dots.to_vec(), bottom: false }, corner, &mut colours, 4);
            colours
        };
        // Nothing is drawn where the piece is empty, nor past the edges.
        assert_eq!(drawn([0, 0, 2, 2], &[1, 0, 2, 3]), [9, 9, 9, 9, 9, 1, 9, 9, 9, 2, 3, 9]);
        assert_eq!(drawn([2, 1, 2, 2], &[1, 2, 3, 4]), [9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 1]);
        assert_eq!(drawn([-2, -2, 2, 2], &[1, 2, 3, 4]), [4, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9]);
    }

    /// A made-up cartridge that loops forever.
    pub fn cartridge() -> Vec<u8> {
        let mut rom = vec![0; 0x400];
        rom[..8].copy_from_slice(&[0, 0xff, 0xff, 0, 0, 0, 2, 0]);
        rom[0x100..0x110].copy_from_slice(b"SEGA MEGA DRIVE ");
        rom[0x200..0x202].copy_from_slice(&[0x60, 0xfe]);
        rom
    }

    /// The same with 8 KB of save memory on the odd addresses.
    pub fn cartridge_that_saves() -> Vec<u8> {
        let mut rom = cartridge();
        rom[0x1b0..0x1bc].copy_from_slice(&[b'R', b'A', 0xf8, 0x20, 0, 0x20, 0, 1, 0, 0x20, 0x3f, 0xff]);
        rom
    }

    fn keeper(folder: &std::path::Path) -> Arc<Keeper> {
        let disk = |name: &str| Box::new(Folder::new(folder.join(name)));
        Arc::new(Keeper::new(Store::new(disk("saves"), disk("own")), || {}))
    }

    fn started(rom: &[u8], keeper: &Arc<Keeper>, settings: &Settings) -> Play {
        started_as(Begin::Usual, rom, keeper, settings)
    }

    fn started_as(begin: Begin, rom: &[u8], keeper: &Arc<Keeper>, settings: &Settings) -> Play {
        let (copy, rom) = (rom::classify(&FACTS, rom).unwrap(), Arc::new(rom.to_vec()));
        let start = Start { copy: &copy, rom: &rom, disc: None, keeper, settings, device: Device::default(), version: "0", begin };
        Play::start(start).unwrap_or_else(|_| panic!("its save cannot be read"))
    }

    /// Plays so many frames, with Start pressed soon after the first: what is held from before does not count.
    fn plays(play: &mut Play, frames: u64) {
        for n in 0..frames {
            let held = if n == 1 { mdhost::pad::START } else { 0 };
            play.frame(&[mdhost::Pad { held, ..Default::default() }], Held::default(), false, play.last + 17, &mut Vec::new());
        }
    }

    /// Has the right stick press these buttons, as in `facts::Game::right_stick`.
    pub fn give_stick(play: &mut Play, table: &'static [(&'static str, &'static str)]) {
        play.pad_reader.flicks = table;
    }

    /// Gives the made-up cartridge a page of its own.
    pub fn give_page(play: &mut Play, page: impl mdpages::Game + shared::pages::Follows + 'static) {
        let screen = mdpages::ui::Screen { width: 1280.0, height: 960.0, unit: 8.13, ratio: 2.23 };
        let extras = mdpages::Extras { entries: Vec::new(), sheet: "", look: "" };
        let with = shared::pages::With { rom: &[], disc: None, kept: mdpages::Kept::default(), screen, run: 0, extras };
        play.paged.second = with.show(page).unwrap();
        play.paged.own = true;
    }

    /// `redraw` is what the app calls after a load while the game is paused.
    #[test]
    fn the_pages_show_a_loaded_moment_while_the_game_is_paused() {
        use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
        use std::cell::RefCell;
        use std::rc::Rc;

        #[derive(Default)]
        struct Seen {
            place: Option<u8>,
            /// The numbers of the frames read, and those that go into a saved state.
            reads: Vec<u64>,
            explored: String,
        }
        struct Reads {
            seen: Rc<RefCell<Seen>>,
            explores: bool,
        }
        impl shared::pages::Follows for Reads {}
        impl Game for Reads {
            type Ask = ();
            const STYLE: Style = Style { sheets: &[], letters: [4.5, 4.5], look: &[] };
            fn after_frame(&mut self, c: &Console, _: &mut Kept) {
                let mut seen = self.seen.borrow_mut();
                seen.reads.push(c.frame);
                if c.frame % 4 == 3 {
                    seen.place = Some(c.ram[0x100]);
                    if self.explores {
                        seen.explored += &format!("{},", c.frame);
                    }
                }
            }
            fn entries(&self) -> Vec<Entry> {
                Vec::new()
            }
            fn page<'a>(&'a self, _: &str, _: Room<'a>, _: &mut mdpages::ui::Page<'a, Act<()>>) {}
            fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
                None
            }
            fn state(&mut self) -> String {
                self.seen.borrow().explored.clone()
            }
            fn set_state(&mut self, state: &str, _: u64) {
                let mut seen = self.seen.borrow_mut();
                seen.explored = state.into();
                if !self.explores {
                    seen.place = None;
                }
            }
        }

        let game = |id: &str| GAMES.iter().copied().find(|module| module.game.id == id);
        for explores in [true, false] {
            let folder = std::env::temp_dir().join(format!("mdcompanion-loaded-{explores}-{}", std::process::id()));
            let mut play = started(&cartridge(), &keeper(&folder), &Settings::default());
            let seen = Rc::new(RefCell::new(Seen::default()));
            give_page(&mut play, Reads { seen: seen.clone(), explores });
            play.module = game("sonic-1");
            assert!(play.module.is_some());
            let goes_to = |play: &mut Play, place: u8| {
                play.console.board.mem.ram[0x100] = place;
                for _ in 0..9 {
                    play.frame(&[mdhost::Pad::default()], Held::default(), true, play.last + 17, &mut Vec::new());
                }
                assert!(play.has_picture());
                assert_eq!(seen.borrow().place, Some(place));
                (play.console.frame, seen.borrow().explored.clone())
            };
            // Shows the still picture, for which nothing of the game may change.
            let shows = |play: &mut Play| {
                let console = play.console.save_state();
                play.redraw();
                assert!(play.console.save_state() == console);
                let seen = seen.borrow();
                (seen.place, (play.console.frame, seen.explored.clone()), seen.reads.len())
            };

            let first = goes_to(&mut play, 1);
            play.save();
            let second = goes_to(&mut play, 2);
            let slot = Place::Slot(play.choices.slot);

            play.load(slot);
            let (place, now, _) = shows(&mut play);
            assert_eq!((place, now), (Some(1), first.clone()), "{:?}", play.said);
            play.undo_load();
            let (place, now, reads) = shows(&mut play);
            assert_eq!((place, now), (Some(2), second.clone()), "{:?}", play.said);

            // A picture drawn again without a load, and a state that does not fit, are nothing new to read.
            assert_eq!(shows(&mut play).2, reads);
            play.apply(slot, &Moment { console: vec![1, 2, 3], ..Default::default() });
            assert_eq!(shows(&mut play), (Some(2), second, reads));

            // While the game runs, the next frame is the first one read.
            play.load(slot);
            play.frame(&[mdhost::Pad::default()], Held::default(), true, play.last + 17, &mut Vec::new());
            assert_eq!(seen.borrow().reads[reads..], [first.0 + 1]);
            assert_eq!(shows(&mut play).2, reads + 1);

            // A game that is not named as safe waits for that frame while paused too.
            for module in [None, game("alien-3")] {
                play.module = module;
                play.load(slot);
                assert_eq!(shows(&mut play).2, reads + 1);
            }
        }
    }

    #[test]
    fn the_picture_leaves_out_only_what_the_second_screen_shows_now() {
        use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};

        /// Its first page shows both parts of a status display while there are values.
        struct Shows(std::rc::Rc<std::cell::Cell<bool>>);
        impl shared::pages::Follows for Shows {}
        impl Game for Shows {
            type Ask = ();
            const STYLE: Style = Style { sheets: &[], letters: [4.5, 4.5], look: &[] };
            fn after_frame(&mut self, _: &Console, _: &mut Kept) {}
            fn status_shown(&self, id: &str) -> u8 {
                if id == "status" && self.0.get() { 3 } else { 0 }
            }
            fn entries(&self) -> Vec<Entry> {
                ["status", "map"].map(|id| Entry::new(id, id)).into()
            }
            fn page<'a>(&'a self, _: &str, _: Room<'a>, _: &mut mdpages::ui::Page<'a, Act<()>>) {}
            fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
                None
            }
        }

        let folder = std::env::temp_dir().join(format!("mdcompanion-status-{}", std::process::id()));
        let mut play = started(&cartridge(), &keeper(&folder), &Settings::default());
        let values = std::rc::Rc::new(std::cell::Cell::new(true));
        give_page(&mut play, Shows(values.clone()));
        (play.traits.wide, play.choices.view.fill) = (true, true);
        assert_eq!(play.status_below(), 0, "one screen, or not drawn yet");
        play.status_on_second(1);
        assert_eq!(play.status_below(), 1, "only one part was drawn");
        play.status_on_second(3);
        assert_eq!(play.status_below(), 3);

        play.pages().nav().open("map", 0.0);
        assert_eq!(play.status_below(), 0, "another page");
        play.pages().nav().open("status", 0.0);
        play.pages().nav().list = true;
        assert_eq!(play.status_below(), 0, "the list of all pages");
        play.pages().nav().list = false;
        values.set(false);
        assert_eq!(play.status_below(), 0, "no values");
        values.set(true);
        play.rewinding = Some(Rewinding { since: 0, owed: 0.0, moved: false });
        assert_eq!(play.status_below(), 0, "a rewind");
        play.rewinding = None;
        play.choices.view.fill = false;
        assert_eq!(play.status_below(), 3, "View on Original");
    }

    #[test]
    fn a_tap_not_yet_taken_is_dropped_by_a_load_an_undo_and_a_reset() {
        use mdpages::{Act, Console, Entry, Game, Kept, Room, Style, Wish};

        struct Asked(Option<Wish>);
        impl shared::pages::Follows for Asked {}
        impl Game for Asked {
            type Ask = ();
            const STYLE: Style = Style { sheets: &[], letters: [4.5, 4.5], look: &[] };
            fn after_frame(&mut self, _: &Console, _: &mut Kept) {}
            fn entries(&self) -> Vec<Entry> {
                Vec::new()
            }
            fn page<'a>(&'a self, _: &str, _: Room<'a>, _: &mut mdpages::ui::Page<'a, Act<()>>) {}
            fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
                None
            }
            fn wish(&mut self) -> Option<Wish> {
                self.0.take()
            }
        }

        let folder = std::env::temp_dir().join(format!("mdcompanion-wish-{}", std::process::id()));
        let mut play = started(&cartridge(), &keeper(&folder), &Settings::default());
        plays(&mut play, 10);
        play.save();
        let jumps: [fn(&mut Play); 3] = [|play| play.load(Place::Slot(play.choices.slot)), Play::undo_load, Play::reset];
        for jump in jumps {
            give_page(&mut play, Asked(Some(Wish::Press { what: "job", numbers: [1, 0] })));
            jump(&mut play);
            assert_eq!(play.paged.second.pages().wish(), None, "{:?}", play.said);
        }
    }

    #[test]
    fn the_exit_state_is_kept_until_there_was_play() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-exit-{}", std::process::id()));
        let (rom, keeper, mut settings) = (cartridge(), keeper(&folder), Settings::default());
        settings.set("exitsave", "on", &GameTraits::default());
        let exit = |play: &mut Play| {
            play.leave();
            assert!(keeper.flush(Duration::from_secs(10)));
            keeper.get(&format!("save/{}/exit.bin", play.id), None).unwrap().map(|kept| (kept.number, kept.bytes))
        };
        let mut play = started(&rom, &keeper, &settings);
        plays(&mut play, WORTH + 10);
        assert!(play.moment_of_play().keeps_exit);
        let good = exit(&mut play);
        assert!(good.is_some());

        // Started again and left soon after, nothing but the opening was seen.
        let mut play = started(&rom, &keeper, &settings);
        plays(&mut play, 400);
        let told = play.moment_of_play();
        assert!(told.at_title && !told.keeps_exit && !told.comes_back);
        assert!(exit(&mut play) == good, "the opening took the place of the Exit state");

        // What is loaded is worth keeping at once, but not after a reset.
        play.load(Place::Exit);
        plays(&mut play, 1);
        assert!(play.moment_of_play().keeps_exit && !play.moment_of_play().at_title);
        play.undo_load();
        assert!(play.moment_of_play().at_title);
        play.load(Place::Exit);
        plays(&mut play, 1);
        let newer = exit(&mut play);
        assert!(newer.is_some() && newer != good);
        play.reset();
        plays(&mut play, 400);
        assert!(exit(&mut play) == newer);
    }

    #[test]
    fn another_region_starts_the_game_anew() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-region-{}", std::process::id()));
        let (rom, keeper, mut settings) = (cartridge(), keeper(&folder), Settings::default());
        for (key, value) in [("exitsave", "on"), ("exitload", "on"), ("console", "50")] {
            settings.set(key, value, &GameTraits::default());
        }
        let mut play = started(&rom, &keeper, &settings);
        plays(&mut play, WORTH + 10);
        play.leave();
        assert!(keeper.flush(Duration::from_secs(10)));
        let lines = |play: &Play| play.console.board.vdp.lines_per_frame;
        assert_eq!(lines(&play), 313);
        settings.set("console", "60", &GameTraits::default());
        let play = started_as(Begin::OtherRegion, &rom, &keeper, &settings);
        assert_eq!((lines(&play), play.console.frame), (262, 0));
        assert!(started(&rom, &keeper, &settings).console.frame > WORTH);
    }

    /// A made-up BIOS that loops forever, and the first bytes of a made-up disc.
    fn bios_and_disc() -> (Vec<u8>, Vec<u8>) {
        let mut bios = cartridge();
        bios.resize(discs::BIOS_SIZE, 0);
        bios[0x180..0x18e].copy_from_slice(b"BR 000099-1.00");
        bios[0x1f0] = b'E';
        bios[0x18e..0x190].copy_from_slice(&[0x60, 0xfe]);
        let mut image = vec![0; discs::HEAD];
        image[..14].copy_from_slice(b"SEGADISCSYSTEM");
        image[0x1f0] = b'E';
        (bios, image)
    }

    #[test]
    fn a_recognised_disc_leaves_bios_saves_alone() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-disc-saves-{}", new_tag()));
        let keeper = keeper(&folder);
        let (bios, image) = bios_and_disc();
        let original = format!("save/{}/battery.bin", rom::unknown_id(&bios));
        keeper.store().set(&original, b"belongs to the BIOS").unwrap();

        // Give a made-up image the identity of a disc with pages, without using any game data.
        let mut copy = discs::classify(&image, "Test.cue").unwrap();
        let (mark, module) = games::DISCS[0];
        copy.id = module.game.id.into();
        crate::games::recognise_disc(&mut copy, mark);
        let disc = mdcd::disc::Disc::from_image(Box::new(std::io::Cursor::new(image))).unwrap();
        let inserted = Inserted { disc, mark: mark.into() };
        let play = Play::start(Start {
            copy: &copy,
            rom: &Arc::new(bios),
            disc: Some(&inserted),
            keeper: &keeper,
            settings: &Settings::default(),
            device: Device::default(),
            version: "0",
            begin: Begin::Usual,
        }).unwrap_or_else(|_| panic!("the disc did not start"));
        assert!(play.paged.own);
        assert_eq!(play.id, module.game.id);
        assert_eq!(keeper.store().get(&original).unwrap().unwrap().bytes, b"belongs to the BIOS");
        assert!(keeper.store().get(&format!("save/{}/battery.bin", play.id)).unwrap().is_none());
    }

    /// A build without the 32X has none of its games and starts none of its cartridges on the plain console.
    #[cfg(not(feature = "mars"))]
    #[test]
    fn without_the_32x_its_games_are_refused() {
        let mut rom = cartridge();
        rom[0x100..0x110].copy_from_slice(b"SEGA 32X        ");
        assert_eq!(rom::classify(&FACTS, &rom).err().as_deref(), Some(rom::A_32X_GAME));
        assert!(GAMES.iter().all(|module| !matches!(shared::list::page_ram(module.game.id), shared::list::PageRam::Mars)));
    }

    /// A cartridge for the 32X gets one, whose part is in the saved states and in the rewind.
    #[cfg(feature = "mars")]
    #[test]
    fn a_32x_cartridge_plays_with_its_add_on() {
        let mut rom = cartridge();
        rom.resize(0x1000, 0);
        rom[0x100..0x110].copy_from_slice(b"SEGA 32X        ");
        // addq.w #1,$A15120; bra back to it
        rom[0x200..0x208].copy_from_slice([0x5279, 0xa1, 0x5120, 0x60f8u16].map(u16::to_be_bytes).as_flattened());
        let folder = std::env::temp_dir().join(format!("mdcompanion-32x-{}", std::process::id()));
        let mut play = started(&rom, &keeper(&folder), &Settings::default());
        plays(&mut play, 60);
        let count = |play: &mut Play| play.console.board.mem.addon_word(0xa1_5120);
        let before = count(&mut play);
        play.save();
        plays(&mut play, 61);
        assert!(before.is_some() && before != count(&mut play));
        let back = play.rewind.newest().map(|(state, ..)| state).unwrap();
        assert!(play.console.load_state(&back));
        play.load(Place::Slot(play.choices.slot));
        assert_eq!(count(&mut play), before, "{:?}", play.said);
    }

    /// Where a game tells its title screen, that counts from the first moment on.
    #[test]
    fn phantasy_star_4_tells_its_title_screen() {
        let game = GAMES.iter().find(|module| module.game.id == "phantasy-star-4").unwrap();
        let setup = mdengine::genesis::Settings { region: Region::Overseas, six_button: false, ..Default::default() };
        let mut console = Genesis::new(cartridge(), setup, InConsole::plain(Box::new(Renderer::new())));
        let mut tells = |mode: u8, party: [u8; 5]| {
            console.board.mem.ram[0xef01] = mode;
            console.board.mem.ram[0xf40a..0xf40f].copy_from_slice(&party);
            (game.at_title)(&Machine::new(&console.board.mem, &console.board.vdp))
        };
        assert_eq!(tells(4, [0; 5]), Some(true));
        assert_eq!(tells(12, [0, 1, 0xff, 0xff, 0xff]), Some(false));
    }

    /// Another copy's state writes the cartridge's memory, and the player takes the load back before that is in its file.
    #[test]
    fn undo_load_brings_back_the_cartridges_save() {
        let rom = cartridge_that_saves();
        let folder = std::env::temp_dir().join(format!("mdcompanion-undo-{}", std::process::id()));
        let keeper = keeper(&folder);
        let own = format!("save/{}/battery.bin", rom::classify(&FACTS, &rom).unwrap().id);
        let good: Vec<u8> = (0..8192u32).map(|n| (n * 3) as u8).collect();
        keeper.store().set(&own, &good).unwrap();
        let mut play = started(&rom, &keeper, &Settings::default());
        let console = play.console.save_state();
        play.apply(Place::Slot(2), &Moment { console, copy: "OTHER-1".into(), ..Default::default() });
        assert!(play.saves.paused());
        play.console.board.mem.battery.fill(1);
        play.console.board.mem.battery[7] = 2;
        play.unwritten = Some(Unwritten { first: 1, last: 1 });
        play.undo_load();
        assert!(keeper.flush(Duration::from_secs(10)));
        assert!(keeper.get(&own, None).unwrap().unwrap().bytes == good && play.console.board.mem.battery[..] == good[..]);
    }

    /// Two editions with one id, whose memory differs in size, played in turns.
    #[test]
    fn each_edition_keeps_the_save_of_its_size() {
        let large = cartridge_that_saves();
        let mut small = large.clone();
        small[0x1ba..0x1bc].copy_from_slice(&[0x03, 0xff]);
        let copy = rom::classify(&FACTS, &large).unwrap();
        let folder = std::env::temp_dir().join(format!("mdcompanion-editions-{}-{}", std::process::id(), new_tag()));
        let keeper = keeper(&folder);
        let start = |rom: &Vec<u8>| {
            let (rom, settings) = (Arc::new(rom.clone()), Settings::default());
            let start = Start { copy: &copy, rom: &rom, disc: None, keeper: &keeper, settings: &settings, device: Device::default(), version: "0", begin: Begin::Usual };
            Play::start(start).unwrap_or_else(|_| panic!("the other's save is called damaged"))
        };
        let memory = |by: usize, size: usize| (0..size).map(|n| (n * by) as u8).collect::<Vec<u8>>();
        for (rom, by, size) in [(&large, 3, 8192), (&small, 5, 512)] {
            let mut play = start(rom);
            assert_eq!(play.console.board.mem.battery.len(), size);
            play.saves.keep_cartridge(&memory(by, size));
            assert!(keeper.flush(Duration::from_secs(10)));
        }
        for (rom, by, size) in [(&large, 3, 8192), (&small, 5, 512), (&large, 3, 8192)] {
            assert!(start(rom).console.board.mem.battery[..] == memory(by, size)[..]);
        }
        assert_eq!(keeper.store().keys(&format!("save/{}/", copy.id)).unwrap().len(), 2);
    }

    /// The app before this one left the large edition's save as a plain file, and the small one is opened first.
    #[test]
    fn a_plain_save_of_another_edition_is_not_called_damaged() {
        let large = cartridge_that_saves();
        let mut small = large.clone();
        small[0x1ba..0x1bc].copy_from_slice(&[0x03, 0xff]);
        let copy = rom::classify(&FACTS, &large).unwrap();
        let folder = std::env::temp_dir().join(format!("mdcompanion-plain-{}-{}", std::process::id(), new_tag()));
        let file = folder.join("saves/save").join(&copy.id).join("battery.bin");
        let save: Vec<u8> = (0..8192u32).map(|n| (n * 3) as u8).collect();
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, &save).unwrap();
        let (keeper, settings) = (keeper(&folder), Settings::default());
        for begin in [Begin::Usual, Begin::NewGame] {
            let rom = Arc::new(small.clone());
            let start = Start { copy: &copy, rom: &rom, disc: None, keeper: &keeper, settings: &settings, device: Device::default(), version: "0", begin };
            let play = Play::start(start).unwrap_or_else(|_| panic!("the other's save is called damaged"));
            assert!(play.said.iter().any(|line| line.contains("doesn't fit this copy")), "{:?}", play.said);
        }
        assert!(std::fs::read(&file).unwrap() == save);
        assert!(started(&large, &keeper, &settings).console.board.mem.battery[..] == save[..]);
    }

    /// The cartridge's own save of an older version, where the player had played on: it is a state that begins the game.
    #[test]
    fn an_older_save_of_the_cartridge_is_in_a_slot() {
        let rom = cartridge_that_saves();
        let copy = rom::classify(&FACTS, &rom).unwrap();
        let [older, newer]: [Vec<u8>; 2] = [3, 7].map(|by| (0..8192u32).map(|n| (n * by) as u8).collect());
        let folder = std::env::temp_dir().join(format!("mdcompanion-older-{}", std::process::id()));
        let disk = |name: &str| Box::new(Folder::new(folder.join(name)));
        let mut store = Store::new(disk("saves"), disk("own"));
        let own = format!("save/{}/battery.bin", copy.id);
        store.set(&own, &newer).unwrap();
        store.bring(&beside(&own), &older, Some(7)).unwrap();
        let keeper = Arc::new(Keeper::new(store, || {}));
        let settings = Settings::default();
        let start = || started(&rom, &keeper, &settings);
        let mut play = start();
        assert!(play.said.iter().any(|line| line.contains("the game's own save in slot 11")), "{:?}", play.said);
        assert!(play.console.board.mem.battery[..] == newer[..]);
        play.load(Place::Slot(11));
        assert!(play.console.board.mem.battery[..] == older[..], "{:?}", play.said);
        play.undo_load();
        assert!(play.console.board.mem.battery[..] == newer[..]);
        assert!(!start().said.iter().any(|line| line.contains("slot 11")), "it is told once");
    }

    /// The same for a disc, whose console reads the save from the add-on's own memory.
    #[test]
    fn an_older_save_of_a_disc_is_in_a_slot() {
        let (bios, image) = bios_and_disc();
        let copy = discs::classify(&image, "Test.cue").unwrap();
        let disc = mdcd::disc::Disc::from_image(Box::new(std::io::Cursor::new(image))).unwrap();
        let [older, newer]: [Vec<u8>; 2] = [3, 7].map(|by| (0..8192u32).map(|n| (n * by) as u8).collect());
        let folder = std::env::temp_dir().join(format!("mdcompanion-older-disc-{}", new_tag()));
        let keeper = keeper(&folder);
        let own = format!("save/{}/battery.bin", copy.id);
        keeper.store().set(&own, &newer).unwrap();
        keeper.store().bring(&beside(&own), &older, Some(7)).unwrap();
        let mut play = Play::start(Start {
            copy: &copy,
            rom: &Arc::new(bios),
            disc: Some(&Inserted { disc, mark: "test".into() }),
            keeper: &keeper,
            settings: &Settings::default(),
            device: Device::default(),
            version: "0",
            begin: Begin::Usual,
        }).unwrap_or_else(|_| panic!("the disc did not start"));
        assert!(play.said.iter().any(|line| line.contains("the game's own save in slot 11")), "{:?}", play.said);
        let held = |play: &mut Play| play.console.board.mem.addon_mut().unwrap().battery().to_vec();
        let kept = || {
            assert!(keeper.flush(Duration::from_secs(10)));
            keeper.get(&own, None).unwrap().unwrap().bytes
        };
        assert!(held(&mut play) == newer);
        play.load(Place::Slot(11));
        assert!(held(&mut play) == older, "{:?}", play.said);
        plays(&mut play, 60);
        assert!(held(&mut play) == older && kept() == newer, "the game has written nothing yet");

        // The game writes one byte, and the rest of the earlier save is still there.
        let addon: &mut dyn std::any::Any = play.console.board.mem.addon_mut().unwrap();
        let unit = &mut addon.downcast_mut::<mdcd::Cd>().unwrap().unit;
        unit.save[5] = 99;
        unit.saved = true;
        plays(&mut play, 60);
        let mut written = older.clone();
        written[5] = 99;
        assert!(kept() == written);
    }

    /// The disc's card is taken out during play: what was saved by itself before that stays.
    #[test]
    fn a_disc_that_is_gone_ends_the_saves_made_by_themselves() {
        let (bios, image) = bios_and_disc();
        let copy = discs::classify(&image, "Test.cue").unwrap();
        let folder = std::env::temp_dir().join(format!("mdcompanion-gone-disc-{}", new_tag()));
        std::fs::create_dir_all(&folder).unwrap();
        let file = folder.join("Test.bin");
        std::fs::write(&file, image).unwrap();
        let disc = mdcd::disc::Disc::open(&file).unwrap();
        let (keeper, mut settings) = (keeper(&folder), Settings::default());
        settings.set("exitsave", "on", &GameTraits::default());
        let mut play = Play::start(Start {
            copy: &copy,
            rom: &Arc::new(bios),
            disc: Some(&Inserted { disc, mark: "test".into() }),
            keeper: &keeper,
            settings: &settings,
            device: Device::default(),
            version: "0",
            begin: Begin::Usual,
        }).unwrap_or_else(|_| panic!("the disc did not start"));
        let kept = |place: Place| {
            assert!(keeper.flush(Duration::from_secs(10)));
            keeper.get(&format!("save/{}/{}", copy.id, place.name()), None).unwrap().map(|kept| (kept.number, kept.bytes))
        };
        let by_themselves = || [Place::Auto(0), Place::Auto(1), Place::Auto(2), Place::Exit].map(kept);
        let reads = |play: &mut Play| {
            let addon: &mut dyn std::any::Any = play.console.board.mem.addon_mut().unwrap();
            let drive = &mut addon.downcast_mut::<mdcd::Cd>().unwrap().unit.drive;
            // The command to play on; the turn after it reads.
            (drive.command[0], drive.sent) = (7, true);
            drive.turn();
            assert!(drive.turn().is_some());
        };

        plays(&mut play, WORTH + 10);
        reads(&mut play);
        play.leave();
        let good = by_themselves();
        assert!(good[0].is_some() && good[1].is_none() && good[3].is_some());

        std::fs::write(&file, b"").unwrap();
        reads(&mut play);
        let line = "Couldn't read the disc. Put the card back, then open the game again.";
        assert_eq!(play.news().iter().filter(|said| *said == line).count(), 1);
        let goes_on = |play: &mut Play| {
            plays(play, 400);
            play.pause();
            plays(play, 400);
            play.leave();
            assert!(!play.moment_of_play().keeps_exit);
            assert!(by_themselves() == good, "a moment without the disc took the place of a good one");
        };
        goes_on(&mut play);
        assert!(!play.news().iter().any(|said| said == line));

        // By hand it is still saved, and loading that changes nothing for the others.
        let slot = Place::Slot(play.choices.slot);
        play.save();
        assert!(kept(slot).is_some());
        play.load(slot);
        goes_on(&mut play);
    }
}
