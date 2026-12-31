// SPDX-License-Identifier: GPL-3.0-only
//! The program as a player uses it, with a stand-in for the host: the list opens, a game starts from it, the menu opens
//! over it, Zoom changes the picture, a slot is saved and loaded, and Change game leads back. Needs a cartridge:
//! MDC_ROM=<file>. Pictures of both screens go to MDC_OUT=<folder>.

use mdcompanion::app::App;
use mdhost::{pad, About, Area, Ask, Canvas, Entry, Event, How, Next, Pad, Picture, Program, Screen, Shell, Size, Step, Touch};
use mdprogram::disk::Folder;
use mdprogram::rom::Known;
use mdprogram::saves::Moment;
use mdprogram::settings::Settings;
use mdprogram::store::Store;
use mdui::memory;
use serde_json::{json, Value};
use shared::added::Needs;
use std::collections::{BTreeMap, BTreeSet};
use std::fs::File;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[path = "folder/mod.rs"]
mod folder;

struct Host {
    woken: Mutex<Sender<()>>,
    asked: Arc<Mutex<Vec<Ask>>>,
}

impl Shell for Host {
    fn ask(&self, ask: Ask) {
        self.asked.lock().unwrap().push(ask);
    }
    fn wake(&self) {
        let _ = self.woken.lock().unwrap().send(());
    }
    fn give_way(&self) {}
    fn list(&self, place: &str) -> io::Result<Vec<Entry>> {
        folder::list(place)
    }
    fn open(&self, place: &str, how: How) -> io::Result<File> {
        folder::open(place, how)
    }
    fn make(&self, place: &str, name: &str, is_folder: bool) -> io::Result<Entry> {
        folder::make(place, name, is_folder)
    }
    fn rename(&self, place: &str, name: &str) -> io::Result<Entry> {
        folder::rename(place, name)
    }
    fn remove(&self, place: &str) -> io::Result<()> {
        folder::remove(place)
    }
}

const MAIN: Size = Size { width: 1920, height: 1080, per_mm: 14.02 };
const LOWER: Size = Size { width: 1280, height: 960, per_mm: 14.02 };

/// The console's picture as uploaded last, and its area.
#[derive(Default)]
struct Glass {
    colours: Vec<u32>,
    size: (usize, usize),
    area: Option<Area>,
    prepared: Option<(usize, usize)>,
}

impl Canvas for Glass {
    fn size(&self) -> Size {
        MAIN
    }
    fn context(&self) -> u32 {
        1
    }
    fn picture(&mut self, p: &Picture) {
        self.size = (p.width, p.height);
        self.colours.clear();
        for (row, dots) in p.dots.chunks(p.width).enumerate() {
            let palette = &p.palettes[p.rows[row] as usize];
            self.colours.extend(dots.iter().map(|dot| palette[*dot as usize]));
        }
    }
    fn show(&mut self, at: Area) {
        self.area = Some(at);
    }
    fn clear(&mut self) {
        self.area = None;
    }
    fn prepare(&mut self, width: usize, height: usize) {
        self.prepared = Some((width, height));
    }
}

struct Player {
    app: App,
    glass: Glass,
    lower: Glass,
    woken: Receiver<()>,
    folder: PathBuf,
    out: Option<PathBuf>,
    /// The longest a page took to be laid out.
    slowest: Duration,
    /// How often the second screen was drawn.
    drawn: usize,
    asked: Arc<Mutex<Vec<Ask>>>,
    /// How far the two sticks are pushed.
    sticks: [f32; 4],
}

impl Player {
    /// The program with this one cartridge, on a device with two screens.
    fn new(rom: &Path, name: &str) -> Player {
        Player::first(rom, name, true)
    }

    /// The same on a device with two screens, or with one.
    fn first(rom: &Path, name: &str, two: bool) -> Player {
        let folder = std::env::temp_dir().join(format!("mdcompanion-{name}-{}", std::process::id()));
        std::fs::create_dir_all(folder.join("roms")).unwrap();
        std::fs::copy(rom, folder.join("roms/game.gen")).unwrap();
        println!("files in {}", folder.display());
        Player::on(folder, two)
    }

    /// The program started with the files of an earlier run.
    fn again(folder: PathBuf) -> Player {
        Player::on(folder, true)
    }

    /// The same on a device with two screens, or with one.
    fn on(folder: PathBuf, two: bool) -> Player {
        Player::with(folder, if two { "Retroid Pocket Duo" } else { "Retroid Pocket Flip2" }, two)
    }

    fn with(folder: PathBuf, model: &str, two: bool) -> Player {
        let (wake, woken) = channel();
        let about = About {
            data: folder.join("data"),
            files: Some(folder.clone()),
            model: model.into(),
            system: "Android 13".into(),
            version: "0".into(),
            two_screens: two,
            roms: Vec::new(),
            handheld: false,
            pickers: true,
        };
        let asked = Arc::new(Mutex::new(Vec::new()));
        let app = App::new(about, Arc::new(Host { woken: Mutex::new(wake), asked: asked.clone() }));
        let out = std::env::var_os("MDC_OUT").map(PathBuf::from);
        let mut player = Player { app, glass: Glass::default(), lower: Glass::default(), woken, folder, out, slowest: Duration::ZERO, drawn: 0, asked, sticks: [0.0; 4] };
        player.app.event(Event::Screen { screen: Screen::Main, size: Some(MAIN) });
        player.app.event(Event::Screen { screen: Screen::Second, size: two.then_some(LOWER) });
        player.app.wake();
        player
    }

    fn draw(&mut self) {
        for screen in [Screen::Main, Screen::Second] {
            if self.app.changed(screen) {
                self.drawn += usize::from(screen == Screen::Second);
                let begun = Instant::now();
                let glass = if screen == Screen::Main { &mut self.glass } else { &mut self.lower };
                self.app.draw(screen, glass);
                self.slowest = self.slowest.max(begun.elapsed());
            }
        }
    }

    /// Lets time pass until the program has nothing to do, or a game runs.
    fn rest(&mut self) {
        for _ in 0..400 {
            self.draw();
            match self.app.next() {
                Next::Frames(_) => return,
                Next::After(wait) => {
                    std::thread::sleep(wait);
                    self.app.event(Event::Time);
                }
                Next::Event => match self.woken.recv_timeout(Duration::from_millis(300)) {
                    Ok(()) => self.app.event(Event::Woken),
                    Err(_) => return,
                },
            }
        }
        panic!("the program never comes to rest");
    }

    fn press(&mut self, buttons: &[u32]) {
        for &button in buttons {
            for down in [true, false] {
                self.app.event(Event::Button { pad: 1, button, down });
                self.draw();
            }
        }
        self.rest();
    }

    fn tap(&mut self, screen: Screen, x: f32, y: f32) {
        for touch in [Touch::Down, Touch::Up] {
            self.app.event(Event::Touch { screen, finger: 0, touch, x, y });
        }
    }

    /// Frames of play with nothing held but `held` in the first: sound and picture of each.
    fn play(&mut self, frames: usize, held: u32) -> Vec<(Vec<[i16; 2]>, Vec<u32>)> {
        let mut out = Vec::new();
        for n in 0..frames {
            if !matches!(self.app.next(), Next::Frames(_)) {
                break;
            }
            let mut sound = Vec::new();
            let pads = [Pad { held: if n == 0 { held } else { 0 }, sticks: self.sticks, ..Default::default() }];
            self.app.frame(&Step { pads: &pads, seen: true }, &mut sound);
            self.draw();
            out.push((sound, self.glass.colours.clone()));
        }
        out
    }

    /// Frames of play with the same held in all of them.
    fn hold(&mut self, frames: usize, held: u32) {
        (0..frames).for_each(|_| drop(self.play(1, held)));
    }

    /// Select held, this pressed, and all released: a state saved or loaded, or another slot.
    fn with_select(&mut self, buttons: &[u32]) {
        self.hold(2, pad::SELECT);
        for button in buttons {
            self.hold(2, pad::SELECT | button);
            self.hold(2, pad::SELECT);
        }
        self.hold(4, 0);
    }

    /// Select, pressed and released, opens the menu.
    fn menu(&mut self) {
        self.play(2, 0);
        self.play(2, pad::SELECT);
        assert!(!matches!(self.app.next(), Next::Frames(_)), "the game goes on under the menu");
        self.rest();
    }

    /// Both screens as they look now, into files.
    fn picture(&mut self, name: &str) {
        let Some(out) = self.out.clone() else { return };
        for (screen, size, called) in [(Screen::Main, MAIN, "main"), (Screen::Second, LOWER, "lower")] {
            let (width, height) = (size.width as usize, size.height as usize);
            let mut canvas = memory::Canvas::new(width, height);
            let seen_through = match self.app.shapes(screen) {
                Some((.., seen_through)) => seen_through,
                None if screen == Screen::Main => true,
                None => continue,
            };
            if seen_through {
                if let Some(area) = self.glass.area {
                    for (n, pixel) in canvas.pixels.chunks_exact_mut(4).enumerate() {
                        let (x, y) = ((n % width) as i32 - area.x, (n / width) as i32 - area.y);
                        if (0..area.width).contains(&x) && (0..area.height).contains(&y) {
                            let (across, down) = self.glass.size;
                            let dot = (y as usize * down / area.height as usize) * across + x as usize * across / area.width as usize;
                            pixel[..3].copy_from_slice(&self.glass.colours[dot].to_le_bytes()[..3]);
                        }
                    }
                }
                match self.app.shapes(screen) {
                    Some((list, atlas, _)) => canvas.draw_over(list, atlas),
                    None => self.app.layers(&mut |list, atlas| canvas.draw_over(list, atlas)),
                }
                if let Some((list, atlas, at)) = self.app.page_over().filter(|_| screen == Screen::Main) {
                    let (wide, high) = (at.width as usize, at.height as usize);
                    let mut page = memory::Canvas::new(wide, high);
                    page.draw(list, atlas);
                    for (n, row) in page.pixels.chunks_exact(wide * 4).enumerate() {
                        let begin = ((at.y as usize + n) * width + at.x as usize) * 4;
                        canvas.pixels[begin..begin + row.len()].copy_from_slice(row);
                    }
                }
            } else if let Some((list, atlas, _)) = self.app.shapes(screen) {
                canvas.draw(list, atlas);
            }
            save(&out.join(format!("{name}-{called}.png")), &canvas);
        }
    }
}

fn save(path: &Path, canvas: &memory::Canvas) {
    let file = File::create(path).unwrap();
    let mut png = png::Encoder::new(io::BufWriter::new(file), canvas.width as u32, canvas.height as u32);
    png.set_color(png::ColorType::Rgba);
    png.set_depth(png::BitDepth::Eight);
    png.write_header().unwrap().write_image_data(&canvas.pixels).unwrap();
}

#[test]
fn a_player_finds_the_way() {
    let Some(rom) = std::env::var_os("MDC_ROM").map(PathBuf::from) else { return eprintln!("no cartridge: left out") };
    let mut player = Player::new(&rom, "screens");
    player.rest();
    player.picture("1-list");
    assert!(player.glass.area.is_none(), "something else than the list");

    // What the game's first picture needs is ready before its first frame.
    player.press(&[pad::A]);
    assert!(matches!(player.app.next(), Next::Frames(_)), "the game does not run");
    println!("prepared for {:?}, slowest page so far {:?}", player.glass.prepared.expect("nothing was made ready"), player.slowest);
    // Until there is something to see and to hear.
    let mut lively = 0;
    while lively < 30 {
        let (sound, picture) = player.play(1, 0).pop().expect("the game stopped");
        let seen = picture.iter().any(|colour| *colour != picture[0]);
        lively = if seen && sound.iter().any(|s| *s != sound[0]) { lively + 1 } else { 0 };
    }
    player.picture("2-game");
    let auto = (player.glass.size, player.glass.area);

    player.menu();
    player.picture("3-menu");
    // Display, and there Zoom from Auto to 5x: the still picture changes at once.
    player.press(&[pad::R1, pad::R1, pad::DOWN]);
    player.press(&[pad::RIGHT; 5]);
    player.picture("4-zoom");
    let five = (player.glass.size, player.glass.area);
    println!("Auto {auto:?}, 5x {five:?}");
    // An opening without a map is the console's own picture, as large as fits, whatever the zoom.
    let whole = ((320, 224), Some(Area { x: 188, y: 0, width: 1543, height: 1080 }));
    let wide = [((480, 270), Some(Area { x: 0, y: 0, width: 1920, height: 1080 })), ((384, 224), Some(Area { x: 0, y: -20, width: 1920, height: 1120 }))];
    assert!([auto, five] == [whole; 2] || [auto, five] == wide, "Auto {auto:?}, 5x {five:?}");
    player.press(&[pad::LEFT]);
    player.press(&[pad::B]);
    player.play(10, 0);

    // Saved and loaded in the menu, the game goes on the same both times.
    player.menu();
    player.press(&[pad::DOWN, pad::A]);
    let saved = player.play(60, 0);
    player.rest();
    player.play(1, 0);
    player.picture("5-saved");
    player.menu();
    player.press(&[pad::DOWN, pad::DOWN, pad::A]);
    let loaded = player.play(60, 0);
    assert_eq!((saved.len(), loaded.len()), (60, 60));
    for (n, (a, b)) in saved.iter().zip(&loaded).enumerate() {
        assert!(a == b, "frame {n} is another one after loading");
    }

    // The Tweaks on the second screen: beside the Saves, or in the list of all pages where the game has its own.
    if std::env::var_os("MDC_TOWN").is_some() {
        player.tap(Screen::Second, 640.0, 920.0);
        player.rest();
        player.tap(Screen::Second, 956.0, 466.0);
    } else {
        player.tap(Screen::Second, 1240.0, 920.0);
    }
    player.rest();
    player.tap(Screen::Second, 1150.0, 56.0);
    player.menu();
    player.picture("6-tweaks");

    // Up past the tabs to Change game at the bottom, and yes.
    player.press(&[pad::UP, pad::UP, pad::A]);
    player.picture("7-change-game");
    player.press(&[pad::DOWN, pad::A]);
    assert!(player.glass.area.is_none() && !matches!(player.app.next(), Next::Frames(_)), "the list did not come back");
    player.picture("8-list-again");

    // The same game again, with a finger on its row.
    player.tap(Screen::Main, 500.0, 160.0);
    player.rest();
    assert_eq!(player.play(5, 0).len(), 5, "a tap starts nothing");
    player.app.sleep();
    println!("slowest page {:?}", player.slowest);
}

/// The system's bars go away after the first picture, and the very first press starts the game all the same.
#[test]
fn the_first_press_counts_on_a_screen_that_grew() {
    let Some(rom) = std::env::var_os("MDC_ROM").map(PathBuf::from) else { return eprintln!("no cartridge: left out") };
    let mut player = Player::new(&rom, "grown");
    player.app.event(Event::Screen { screen: Screen::Main, size: Some(Size { height: 1025, ..MAIN }) });
    player.rest();
    player.app.event(Event::Screen { screen: Screen::Main, size: Some(MAIN) });
    assert!(player.app.changed(Screen::Main), "the grown screen is not drawn again");
    player.rest();
    player.picture("10-grown");
    // Down and up before the program looks.
    for down in [true, false] {
        player.app.event(Event::Button { pad: 1, button: pad::A, down });
    }
    player.rest();
    assert!(matches!(player.app.next(), Next::Frames(_)), "the first press is lost");
    player.app.sleep();
}

/// The list knows a file that is gone, and the same cartridge lies there under another name.
#[test]
fn a_game_starts_from_its_other_file() {
    let Some(rom) = std::env::var_os("MDC_ROM").map(PathBuf::from) else { return eprintln!("no cartridge: left out") };
    let folder = std::env::temp_dir().join(format!("mdcompanion-moved-{}", std::process::id()));
    std::fs::create_dir_all(folder.join("roms")).unwrap();
    std::fs::copy(&rom, folder.join("roms/game.md")).unwrap();
    let mut first = Player::again(folder.clone());
    first.rest();
    first.app.sleep();
    drop(first);
    std::fs::rename(folder.join("roms/game.md"), folder.join("roms/other.gen")).unwrap();
    // Pressed at once, before the folder was read again, and once more after both files are gone.
    let mut second = Player::again(folder.clone());
    second.press(&[pad::A]);
    assert!(matches!(second.app.next(), Next::Frames(_)), "the game does not start from its other file");
    second.app.sleep();
    drop(second);
    let mut third = Player::again(folder.clone());
    third.rest();
    std::fs::rename(folder.join("roms/other.gen"), folder.join("away.gen")).unwrap();
    third.press(&[pad::A]);
    third.picture("11-gone");
    assert!(!matches!(third.app.next(), Next::Frames(_)));
}

/// The explored-map data in the saved state of this slot.
fn land(folder: &Path, slot: u8) -> String {
    let file = store(folder).get(&format!("save/phantasy-star-4/state{slot}.bin")).unwrap().expect("no such state");
    Moment::unpack(&file.bytes).expect("a state of this program").view
}

fn store(folder: &Path) -> Store {
    let part = |name: &str| Box::new(Folder::new(folder.join("data").join(name)));
    Store::new(part("saves"), part("own"))
}

/// Games that 0.70 knew by name alone, MDC_NAMED=<file>: on each line a cartridge, its id in 0.70, a state saved by 0.70
/// and a later one, with `|` between them. An earlier 0.71 kept the later one under the ROM's checksum, and remembers the
/// game under it. Both must be there, and the older one must load from its own slot.
#[test]
fn saves_under_the_names_of_070() {
    let Some(list) = std::env::var_os("MDC_NAMED") else { return eprintln!("no games: left out") };
    for (n, line) in std::fs::read_to_string(list).unwrap().lines().enumerate() {
        let [rom, id, older, later] = line.split('|').collect::<Vec<_>>()[..] else { panic!("{line}") };
        let mut player = Player::new(Path::new(rom), &format!("named-{n}"));
        let folder = player.folder.clone();
        player.rest();
        player.app.sleep();
        drop(player);
        let bytes = std::fs::read(rom).unwrap();
        let unknown = mdprogram::rom::unknown_id(&bytes);
        let [older, later] = [older, later].map(|file| std::fs::read(file).unwrap());
        for (name, state, time) in [(id, &older, 1_000), (&unknown, &later, 2_000)] {
            store(&folder).set_proved(&format!("save/{name}/state0.bin"), state, None, Some(time)).unwrap();
        }

        let mut player = Player::again(folder.clone());
        player.rest();
        player.picture(&format!("{id}-list"));
        player.press(&[pad::A]);
        player.hold(5, 0);
        player.with_select(&[pad::L1]);
        player.hold(20, 0);
        player.picture(&format!("{id}-loaded"));
        player.app.sleep();
        drop(player);
        let store = store(&folder);
        let states = (0..mdprogram::saves::SLOTS).filter_map(|slot| store.get(&format!("save/{id}/state{slot}.bin")).unwrap()).map(|kept| kept.bytes).collect::<Vec<_>>();
        assert!(states.len() == 2 && states.contains(&older) && states.contains(&later), "{id}: {} states", states.len());
        assert!(store.get(&format!("save/{id}/state0.bin")).unwrap().unwrap().bytes == older, "{id}: its own slot changed");
        assert!(store.get(&format!("save/{unknown}/state0.bin")).unwrap().unwrap().bytes == later, "{id}: the original is gone");
    }
}

/// Phantasy Star IV from an old saved state in a town, MDC_TOWN=<file>: its pages on the second screen follow it,
/// answer a finger, and have the right explored map after loading, after rewinding and in the next run.
#[test]
fn the_pages_follow_the_game() {
    let files = ["MDC_ROM", "MDC_TOWN"].map(|name| std::env::var_os(name).map(PathBuf::from));
    let [Some(rom), Some(town)] = files else { return eprintln!("no cartridge or no state: left out") };
    let mut player = Player::new(&rom, "pages");
    let folder = player.folder.clone();
    store(&folder).set("save/phantasy-star-4/state0.bin", &std::fs::read(town).unwrap()).unwrap();
    player.rest();
    player.press(&[pad::A]);
    player.play(5, 0);
    player.with_select(&[pad::L1]);
    player.hold(60, 0);
    assert_eq!(player.glass.size, (480, 270), "a town loaded from a state is not in widescreen");
    player.picture("20-map");
    player.drawn = 0;
    player.hold(240, 0);
    println!("second screen drawn {} times in 240 frames of standing", player.drawn);
    // Slot 1 here, slot 2 after a walk.
    player.with_select(&[pad::RIGHT, pad::R1]);
    player.drawn = 0;
    player.hold(60, pad::DOWN);
    player.hold(60, pad::RIGHT);
    println!("and {} times in 120 frames of walking", player.drawn);
    player.with_select(&[pad::RIGHT, pad::R1]);
    player.picture("21-walked");
    // Back to slot 1, and slot 3 from there.
    player.with_select(&[pad::LEFT, pad::L1]);
    player.picture("22-loaded");
    player.with_select(&[pad::RIGHT, pad::RIGHT, pad::R1]);
    // The same walk, taken back by running time backwards: slot 4. A short touch of that button changes nothing: slot 5.
    player.hold(60, pad::DOWN);
    player.hold(60, pad::RIGHT);
    // Rewinding goes by real time.
    for _ in 0..300 {
        player.hold(1, pad::L1);
        std::thread::sleep(Duration::from_millis(12));
    }
    player.with_select(&[pad::RIGHT, pad::R1]);
    player.hold(1, pad::L1);
    player.hold(5, 0);
    player.with_select(&[pad::RIGHT, pad::R1]);
    // The Party page by a finger on a member, then the list of all.
    player.tap(Screen::Second, 200.0, 760.0);
    player.hold(8, 0);
    player.picture("23-tapped");
    player.tap(Screen::Second, 640.0, 920.0);
    player.hold(8, 0);
    player.picture("24-all");
    println!("slowest page {:?}", player.slowest);
    player.app.sleep();
    drop(player);
    let lands: Vec<String> = (1..=5).map(|slot| land(&folder, slot)).collect();
    println!("land seen, bytes of each: {:?}", lands.iter().map(String::len).collect::<Vec<_>>());
    assert!(lands[0] != lands[1], "the walk showed nothing new");
    assert!(lands[2] == lands[0], "loading did not take the land back");
    assert!(lands[3] == lands[0] && lands[4] == lands[0], "running back did not take the land back");
    let kept = store(&folder).get("companion/phantasy-star-4/pages.txt").unwrap().expect("nothing was kept");
    println!("kept: {} bytes", kept.bytes.len());
    let mut again = Player::again(folder);
    again.rest();
    again.press(&[pad::A]);
    again.play(5, 0);
    again.with_select(&[pad::LEFT, pad::LEFT, pad::LEFT, pad::L1]);
    again.hold(30, 0);
    assert_eq!(again.glass.size, (480, 270), "a town loaded over the opening is not in widescreen");
    again.picture("25-next-run");
    again.app.sleep();
}

/// The same on a device with one screen: the pages open over the game, which waits, and are closed by the controller
/// and by a finger.
#[test]
fn the_pages_open_over_the_game() {
    let files = ["MDC_ROM", "MDC_TOWN"].map(|name| std::env::var_os(name).map(PathBuf::from));
    let [Some(rom), Some(town)] = files else { return eprintln!("no cartridge or no state: left out") };
    let folder = std::env::temp_dir().join(format!("mdcompanion-over-{}", std::process::id()));
    std::fs::create_dir_all(folder.join("roms")).unwrap();
    std::fs::copy(rom, folder.join("roms/game.gen")).unwrap();
    store(&folder).set("save/phantasy-star-4/state0.bin", &std::fs::read(town).unwrap()).unwrap();
    let mut player = Player::on(folder, false);
    player.rest();
    player.press(&[pad::A]);
    player.play(5, 0);
    player.with_select(&[pad::L1]);
    player.hold(60, 0);
    player.picture("30-squares");
    let runs = |player: &mut Player| matches!(player.app.next(), Next::Frames(_));
    player.press(&[pad::R2]);
    assert!(!runs(&mut player), "the game goes on under the page");
    player.picture("31-page");
    player.press(&[pad::DOWN, pad::A]);
    player.picture("32-marked");
    player.press(&[pad::START]);
    assert!(runs(&mut player), "the pages do not go away");
    player.hold(5, 0);
    // The square for the list of all pages, the same again, and the game beside them.
    player.tap(Screen::Main, 1850.0, 1010.0);
    player.rest();
    player.picture("33-all");
    player.tap(Screen::Main, 1850.0, 1010.0);
    assert!(!runs(&mut player));
    player.tap(Screen::Main, 200.0, 500.0);
    assert!(runs(&mut player), "a tap beside the page does not take it away");
    // Both triggers open them and take them away.
    for open in [true, false] {
        for (button, down) in [(pad::L2, true), (pad::R2, true), (pad::L2, false), (pad::R2, false)] {
            player.app.event(Event::Button { pad: 1, button, down });
        }
        assert!(runs(&mut player) != open);
    }
    println!("slowest picture of the only screen {:?}", player.slowest);
    player.app.sleep();
}

/// Plays from the start by the `press <frame> <frames> <button>` lines of a case, until this frame.
fn driven(player: &mut Player, case: &str, until: usize) {
    let mut held = vec![0; until];
    for line in case.lines() {
        let words: Vec<&str> = line.split(' ').collect();
        if let ["press", from, frames, button] = words[..] {
            // In the default layout.
            let bit = match button {
                "Up" => pad::UP,
                "Down" => pad::DOWN,
                "Left" => pad::LEFT,
                "Right" => pad::RIGHT,
                "A" => pad::X,
                "B" => pad::A,
                "C" => pad::B,
                _ => pad::START,
            };
            let from: usize = from.parse().unwrap();
            held.iter_mut().skip(from).take(frames.parse().unwrap()).for_each(|h| *h |= bit);
        }
    }
    held.iter().for_each(|held| player.hold(1, *held));
}

/// Every game named in MDC_PLACES=<file> shows its current page and the next one on the second screen, and one page on a
/// device with one screen. The file has a line for each game: `id|cartridge|old saved state`, or `id|cartridge|case|frame`
/// for a file of inputs to play up to that frame.
#[test]
fn every_game_brings_its_pages() {
    let Some(list) = std::env::var_os("MDC_PLACES") else { return eprintln!("no places: left out") };
    for line in std::fs::read_to_string(list).unwrap().lines() {
        let parts: Vec<&str> = line.split('|').collect();
        let [id, rom, place] = parts[..3] else { panic!("{line}") };
        let until: Option<usize> = parts.get(3).map(|n| n.parse().unwrap());
        for two in [true, false] {
            let folder = std::env::temp_dir().join(format!("mdcompanion-{id}-{two}-{}", std::process::id()));
            std::fs::create_dir_all(folder.join("roms")).unwrap();
            std::fs::copy(rom, folder.join("roms/game.gen")).unwrap();
            if until.is_none() {
                store(&folder).set(&format!("save/{id}/state0.bin"), &std::fs::read(place).unwrap()).unwrap();
            }
            let mut player = Player::on(folder, two);
            player.rest();
            player.press(&[pad::A]);
            match until {
                Some(until) => driven(&mut player, &std::fs::read_to_string(place).unwrap(), until),
                None => {
                    player.play(5, 0);
                    player.with_select(&[pad::L1]);
                }
            }
            player.hold(300, 0);
            player.drawn = 0;
            player.slowest = Duration::ZERO;
            player.hold(120, 0);
            println!("{id}, two screens {two}: second screen drawn {} times in 120 frames, slowest picture {:?}", player.drawn, player.slowest);
            if two {
                player.picture(&format!("40-{id}"));
                player.tap(Screen::Second, 1240.0, 920.0);
                player.hold(8, 0);
            } else {
                player.press(&[pad::R2]);
            }
            player.picture(&format!("41-{id}"));
            player.app.sleep();
        }
    }
}

/// A key of a keyboard, down and up.
fn key(player: &mut Player, name: &'static str, text: Option<char>) {
    for down in [true, false] {
        player.app.event(Event::Key { name, text, down, alone: true, again: false });
    }
}

/// Steps at a saved place, for what a keyboard does and what is shown beside the game. MDC_STEPS=<file> has a line for each
/// place: a cartridge, an old saved state or `-` to switch the console on, settings (name=value) and steps, between bars.
/// The steps begin with `one` for a device with one screen. A step is `wait:<frames>`, `key:<name>`, `type:<letters>`,
/// `<button>:<frames>`, `panels` to open or close the pages over the game, `stick:<x>,<y>,<x>,<y>` to push the two sticks from
/// now on, or `picture:<name>`.
#[test]
fn steps_at_a_saved_place() {
    let Some(list) = std::env::var_os("MDC_STEPS") else { return eprintln!("no steps: left out") };
    for (n, line) in std::fs::read_to_string(list).unwrap().lines().enumerate() {
        let [rom, state, chosen, steps] = line.split('|').collect::<Vec<_>>()[..] else { panic!("{line}") };
        let mut player = Player::new(Path::new(rom), &format!("steps-{n}"));
        let folder = player.folder.clone();
        player.rest();
        // A state saved here names the game's folder.
        player.press(&[pad::A]);
        player.hold(30, 0);
        player.with_select(&[pad::R1]);
        player.app.sleep();
        drop(player);
        let saved = std::fs::read_dir(folder.join("data/saves/save")).unwrap().next().expect("nothing was saved").unwrap();
        let game = saved.file_name().into_string().unwrap();
        let mut store = store(&folder);
        if state != "-" {
            store.set(&format!("save/{game}/state0.bin"), &std::fs::read(state).unwrap()).unwrap();
        }
        let (mut settings, _) = Settings::load(&store);
        chosen.split(' ').filter_map(|one| one.split_once('=')).for_each(|(name, value)| settings.set_raw(name, Some(value)));
        for (file, bytes) in settings.to_write() {
            store.set(file, &bytes).unwrap();
        }
        drop(store);
        let (two, steps) = steps.strip_prefix("one ").map_or((true, steps), |steps| (false, steps));
        let mut player = Player::on(folder, two);
        player.rest();
        player.press(&[pad::A]);
        if state != "-" {
            player.hold(5, 0);
            player.with_select(&[pad::L1]);
            player.hold(20, 0);
        }
        for step in steps.split(' ') {
            let (what, with) = step.split_once(':').unwrap_or((step, ""));
            let hold = |bit| (with.parse().unwrap(), bit);
            let (frames, held) = match what {
                "wait" => hold(0),
                "up" => hold(pad::UP),
                "down" => hold(pad::DOWN),
                "left" => hold(pad::LEFT),
                "right" => hold(pad::RIGHT),
                "a" => hold(pad::X),
                "b" => hold(pad::A),
                "c" => hold(pad::B),
                "start" => hold(pad::START),
                "panels" => {
                    player.press(&[pad::R2]);
                    (1, 0)
                }
                "key" => {
                    key(&mut player, (0..200).filter_map(mdhost::keys::name).find(|name| *name == with).expect(with), (with == "Period").then_some('.'));
                    player.rest();
                    (1, 0)
                }
                "type" => {
                    with.chars().for_each(|letter| key(&mut player, "", Some(letter)));
                    (1, 0)
                }
                "stick" => {
                    player.sticks = <[f32; 4]>::try_from(with.split(',').map(|n| n.parse().unwrap()).collect::<Vec<_>>()).unwrap();
                    (0, 0)
                }
                "picture" => {
                    player.picture(with);
                    (0, 0)
                }
                _ => panic!("{step}"),
            };
            player.hold(frames, held);
        }
        player.app.sleep();
    }
}

/// Dune, MDC_TOUCH=<file>, goes on from its title when START GAME is touched, and not without.
#[test]
fn a_tap_reaches_the_game() {
    let Some(rom) = std::env::var_os("MDC_TOUCH").map(PathBuf::from) else { return eprintln!("no cartridge: left out") };
    let mut ends = Vec::new();
    for tapped in [false, true] {
        let mut player = Player::new(&rom, if tapped { "tapped" } else { "left" });
        player.rest();
        player.press(&[pad::A]);
        // Past the logos and the opening, to the title.
        player.play(300, 0);
        for _ in 0..4 {
            (0..4).for_each(|_| drop(player.play(1, pad::START)));
            player.play(296, 0);
        }
        if tapped {
            player.picture("9-before-the-tap");
            // The title is the console's own picture, as large as fits: this is its pixel 168, 163.
            player.tap(Screen::Main, 1000.0, 790.0);
        }
        player.play(240, 0);
        if tapped {
            player.picture("9-tapped");
        }
        ends.push(player.glass.colours.clone());
        player.app.sleep();
    }
    assert!(ends[0] != ends[1], "the tap did nothing");
}

/// On a phone: the keyboard for a search, the on-screen controls, the log, the test report and the saves folder, which
/// brings a second phone what was saved on the first.
#[test]
fn a_phone_without_a_controller() {
    let Some(rom) = std::env::var_os("MDC_ROM").map(PathBuf::from) else { return eprintln!("no cartridge: left out") };
    let root = std::env::temp_dir().join(format!("mdcompanion-phone-{}", std::process::id()));
    let phone = |name: &str| {
        let folder = root.join(name);
        std::fs::create_dir_all(folder.join("roms")).unwrap();
        std::fs::copy(&rom, folder.join("roms/game.gen")).unwrap();
        let mut player = Player::with(folder, "Phone", false);
        player.rest();
        player
    };
    let asked = |player: &Player| std::mem::take(&mut *player.asked.lock().unwrap());
    let shared = root.join("shared");
    std::fs::create_dir_all(&shared).unwrap();
    let shared = shared.to_string_lossy().into_owned();

    let mut player = phone("one");
    let title = player.app.shapes(Screen::Main).map(|(list, ..)| list.shapes.len());
    asked(&player);
    player.tap(Screen::Main, 1740.0, 40.0);
    assert_eq!(asked(&player), [Ask::Type(Some(String::new()))]);
    player.app.event(Event::Typed { text: "zzz".into(), done: false });
    player.rest();
    player.picture("30-typed");
    player.app.event(Event::Typed { text: String::new(), done: true });
    player.rest();
    assert_eq!(player.app.shapes(Screen::Main).map(|(list, ..)| list.shapes.len()), title, "the list is not as it was");
    player.tap(Screen::Main, 500.0, 160.0);
    player.rest();
    player.hold(60, 0);
    player.picture("31-pad");

    // By the screen's own button into the menu; Log, Input display, Frame rate and the test report by a controller.
    player.tap(Screen::Main, 1860.0, 50.0);
    assert!(!matches!(player.app.next(), Next::Frames(_)), "the menu's button does nothing");
    player.rest();
    player.press(&[pad::R1, pad::R1, pad::R1, pad::R1]);
    player.press(&[pad::DOWN; 4]);
    player.press(&[pad::RIGHT, pad::DOWN, pad::RIGHT, pad::DOWN, pad::RIGHT]);
    player.picture("32-advanced");
    player.press(&[pad::DOWN, pad::A, pad::A, pad::DOWN, pad::A]);
    let report = root.join("report.txt").to_string_lossy().into_owned();
    match &asked(&player)[..] {
        [Ask::SaveAs { tag, name, .. }] if name.starts_with("md-companion-report-") => {
            player.app.event(Event::Picked { tag: *tag, place: Some(report.clone()) });
        }
        other => panic!("{other:?}"),
    }
    player.rest();
    let text = std::fs::read_to_string(&report).unwrap();
    println!("{text}");
    assert!(text.contains("MARK 1") && text.contains("Aladdin") == rom.to_string_lossy().contains("Aladdin") && !text.contains("phone-"));
    player.press(&[pad::DOWN, pad::RIGHT]);
    player.picture("33-report");
    player.press(&[pad::B, pad::B]);

    // Two fingers: right on the pad, and B. The touch brings the buttons back after the controller.
    for (finger, x, y) in [(0, 330.0, 870.0), (1, 1825.0, 540.0)] {
        player.app.event(Event::Touch { screen: Screen::Main, finger, touch: Touch::Down, x, y });
    }
    player.hold(90, 0);
    player.picture("34-held");
    for finger in 0..2 {
        player.app.event(Event::Touch { screen: Screen::Main, finger, touch: Touch::Up, x: 0.0, y: 0.0 });
    }
    // A keyboard saves with F5.
    for down in [true, false] {
        player.app.event(Event::Key { name: "F5", text: None, down, alone: true, again: false });
    }
    player.hold(90, 0);

    // Leaving for the page that exports saves, and there the folder.
    player.app.event(Event::Key { name: "Escape", text: None, down: true, alone: true, again: false });
    player.rest();
    player.press(&[pad::UP, pad::UP, pad::A, pad::DOWN, pad::A]);
    let choose = |player: &mut Player| {
        player.press(&[pad::SELECT, pad::DOWN, pad::A, pad::DOWN, pad::DOWN, pad::A]);
        let asks = asked(player);
        let Some(Ask::PickFolder { tag, write: true }) = asks.last() else { panic!("{asks:?}") };
        player.app.event(Event::Picked { tag: *tag, place: Some(shared.clone()) });
        for _ in 0..4 {
            player.rest();
        }
    };
    choose(&mut player);
    player.picture("35-folder");
    player.app.sleep();
    let mut second = phone("two");
    choose(&mut second);
    second.app.sleep();
    let saved = |player: &Player| {
        let keys = store(&player.folder).keys("save/").unwrap();
        keys.into_iter().find(|key| key.ends_with("state0.bin")).map(|key| store(&player.folder).get(&key).unwrap().unwrap().bytes)
    };
    assert!(saved(&player).is_some() && saved(&player) == saved(&second), "the second phone did not get the state");
}

/// A backup brought in over newer play: the player is asked, the newer save stays unless they say otherwise, and what
/// was replaced comes back when they want it.
#[test]
fn an_import_asks_before_it_replaces_newer_play() {
    let Some(rom) = std::env::var_os("MDC_ROM").map(PathBuf::from) else { return eprintln!("no cartridge: left out") };
    const KEY: &str = "save/dune/battery.bin";
    let (older, newer) = (vec![1u8; 8192], vec![2u8; 8192]);
    let mut player = Player::new(&rom, "import");
    let folder = player.folder.clone();
    let backup = folder.join("backup.json").to_string_lossy().into_owned();
    let restart = |mut player: Player, save: &[u8], time: u64| {
        player.app.sleep();
        drop(player);
        store(&folder).set_proved(KEY, save, None, Some(time)).unwrap();
        let mut player = Player::again(folder.clone());
        player.rest();
        // The page of the saves, and its first line.
        player.press(&[pad::SELECT, pad::DOWN, pad::A]);
        player
    };
    let picked = |player: &mut Player| {
        player.press(&[pad::A]);
        let tag = match player.asked.lock().unwrap().last() {
            Some(Ask::SaveAs { tag, .. } | Ask::PickFile { tag }) => *tag,
            other => panic!("{other:?}"),
        };
        player.app.event(Event::Picked { tag, place: Some(backup.clone()) });
        player.rest();
    };
    let here = || store(&folder).get(KEY).unwrap().unwrap().bytes;
    player.rest();
    player = restart(player, &older, 1_700_000_000_000);
    picked(&mut player);
    player.picture("20-exported");
    assert!(std::fs::read_to_string(&backup).unwrap().contains(KEY));

    player = restart(player, &newer, 1_800_000_000_000);
    player.press(&[pad::DOWN]);
    picked(&mut player);
    player.picture("21-asked");
    assert!(here() == newer, "replaced before the answer");
    // The answer that has the focus first imports nothing.
    player.press(&[pad::A]);
    player.picture("22-kept");
    assert!(here() == newer, "the marked answer replaced it");

    picked(&mut player);
    player.press(&[pad::UP, pad::UP, pad::A]);
    player.picture("23-replaced");
    assert!(here() == older, "it was not replaced");
    player.press(&[pad::DOWN, pad::A]);
    player.picture("24-undone");
    assert!(here() == newer, "it did not come back");
    player.app.sleep();
}

/// Any game at saved places, MDC_PLACES=<file>: on each line a cartridge, `|` and a saved state, or nothing after the `|`
/// to play from the opening, and after another `|` settings as `name=value`, with spaces between them. The picture after
/// loading must be the same size in a later run, where the state is loaded over the opening, and the pages must hold
/// through play, rewinding and loading.
#[test]
fn any_game_at_a_saved_place() {
    let Some(list) = std::env::var_os("MDC_PLACES") else { return eprintln!("no places: left out") };
    for (n, line) in std::fs::read_to_string(list).unwrap().lines().enumerate() {
        let (rom, state) = line.split_once('|').expect("a cartridge, | and a state");
        let (state, chosen) = state.split_once('|').unwrap_or((state, ""));
        let mut player = Player::new(Path::new(rom), &format!("place-{n}"));
        let folder = player.folder.clone();
        if !chosen.is_empty() {
            player.app.sleep();
            drop(player);
            let mut store = store(&folder);
            let (mut settings, _) = Settings::load(&store);
            chosen.split(' ').filter_map(|one| one.split_once('=')).for_each(|(name, value)| settings.set_raw(name, Some(value)));
            for (file, bytes) in settings.to_write() {
                store.set(file, &bytes).unwrap();
            }
            player = Player::again(folder.clone());
        }
        player.rest();
        // A state saved here names the game's folder.
        player.press(&[pad::A]);
        player.hold(30, 0);
        if state.is_empty() {
            // Start is pressed now and then, to see more than the opening.
            (0..20).for_each(|_| {
                player.hold(4, pad::START);
                player.hold(90, 0);
            });
            player.picture(&format!("{n}-played"));
            println!("{rom}: {:?}, slowest page {:?}", player.glass.size, player.slowest);
            player.app.sleep();
            continue;
        }
        player.with_select(&[pad::R1]);
        player.app.sleep();
        drop(player);
        let saved = std::fs::read_dir(folder.join("data/saves/save")).unwrap().next().expect("nothing was saved").unwrap();
        let game = saved.file_name().into_string().unwrap();
        store(&folder).set(&format!("save/{game}/state0.bin"), &std::fs::read(state).unwrap()).unwrap();

        let start = || {
            let mut player = Player::again(folder.clone());
            player.rest();
            player.press(&[pad::A]);
            player.hold(5, 0);
            player
        };
        let mut player = start();
        player.with_select(&[pad::L1]);
        player.hold(90, 0);
        let seen = (player.glass.size, player.glass.area);
        player.picture(&format!("{game}-{n}-loaded"));
        player.with_select(&[pad::R1]);
        player.hold(60, pad::RIGHT);
        for _ in 0..60 {
            player.hold(1, pad::L1);
            std::thread::sleep(Duration::from_millis(12));
        }
        player.app.sleep();
        let slowest = player.slowest;
        drop(player);
        // Without the Exit state the later run begins with the opening.
        for file in std::fs::read_dir(folder.join(format!("data/saves/save/{game}"))).unwrap().flatten() {
            if file.file_name().to_string_lossy().starts_with("exit") {
                std::fs::remove_file(file.path()).unwrap();
            }
        }
        let mut later = start();
        let opening = later.glass.size;
        later.with_select(&[pad::L1]);
        later.hold(90, 0);
        later.picture(&format!("{game}-{n}-later"));
        println!("{game}: {seen:?} after an opening of {opening:?}, slowest page {slowest:?}");
        assert_eq!((later.glass.size, later.glass.area), seen, "{game}: another picture when loaded in a later run");
        later.app.sleep();
    }
}

/// A game's opening with nothing pressed, MDC_OPENING=<file>: a cartridge on each line. Pictures of both screens go to
/// MDC_OUT=<folder> at seconds of the game's time, which MDC_SECONDS=<seconds with commas> replaces. Each frame where the
/// console's picture changes its size or area is printed, and the first 12 of a game are pictured.
#[test]
fn an_untouched_opening_in_pictures() {
    let (Some(list), Some(_)) = (std::env::var_os("MDC_OPENING"), std::env::var_os("MDC_OUT")) else { return eprintln!("no openings or folder: left out") };
    let times: Vec<usize> = match std::env::var("MDC_SECONDS") {
        Ok(seconds) => seconds.split(',').map(|second| second.trim().parse().expect("MDC_SECONDS: seconds with commas")).collect(),
        Err(_) => vec![5, 15, 25, 35, 45],
    };
    for (n, rom) in std::fs::read_to_string(list).unwrap().lines().enumerate() {
        let n = n + 1;
        let mut player = Player::new(Path::new(rom), &format!("opening-{n}"));
        player.rest();
        player.press(&[pad::A]);
        let (mut frame, mut changes) = (0, 0);
        for &seconds in &times {
            while frame < seconds * 60 {
                let (size, area) = (player.glass.size, player.glass.area);
                player.hold(1, 0);
                frame += 1;
                // The first frame has no frame of the game before it.
                if frame > 1 && (size, area) != (player.glass.size, player.glass.area) {
                    println!("{n}: frame {frame}, second {:.2}: {size:?} {area:?} to {:?} {:?}", frame as f64 / 60.0, player.glass.size, player.glass.area);
                    changes += 1;
                    if changes <= 12 {
                        player.picture(&format!("{n}-change-{frame}"));
                    }
                }
            }
            assert!(matches!(player.app.next(), Next::Frames(_)), "{rom}: the game does not run");
            player.picture(&format!("{n}-{seconds}"));
        }
        player.app.sleep();
    }
}

/// What the open page of the menu says, a line for each item.
fn said(player: &Player) -> String {
    player.app.menus.as_ref().expect("no menus").ui.said()
}

/// What can be pressed on that page, two levels deep as tabs and rows are: the words of each.
fn pressed(player: &Player) -> Vec<Vec<String>> {
    let mut all: Vec<Vec<String>> = Vec::new();
    for line in said(player).lines() {
        // Their words lie one level deeper.
        if line == "    press" {
            all.push(Vec::new());
        } else if let (Some(one), Some(words)) = (all.last_mut(), line.strip_prefix("      words \"")) {
            one.push(words.strip_suffix('"').unwrap_or(words).to_string());
        }
    }
    all
}

/// The rows of that page that open another one: the words of each, with the label first and the arrow last.
fn opening(player: &Player) -> Vec<Vec<String>> {
    let mut rows = pressed(player);
    rows.retain(|row| row.last().is_some_and(|last| last == "›"));
    rows
}

/// What can be pressed and is in view on the menu's picture, found point by point: each action by its name, with its
/// left, top, width and height.
fn in_view(player: &Player) -> Vec<(String, [f32; 4])> {
    let ui = &player.app.menus.as_ref().expect("no menus").ui;
    let screen = ui.screen();
    let mut found: Vec<(String, [f32; 4])> = Vec::new();
    for x in (0..screen.width as u32).step_by(8) {
        for y in 0..screen.height as u32 {
            let Some(act) = ui.under(x as f32, y as f32) else { continue };
            let name = format!("{act:?}");
            if !found.iter().any(|(known, _)| *known == name) {
                found.push((name, ui.rect(act).expect("an action without a place")));
            }
        }
    }
    found
}

/// The five tabs are on the picture by their names, whole and none over another. The words' own boxes cannot be read
/// from here, so this does not show that each name fits inside its tab.
fn five_tabs(player: &Player, page: &str) {
    const NAMES: [&str; 5] = ["Game", "Enhancements", "Display", "Controls", "Advanced"];
    let words = pressed(player);
    let first = words.iter().position(|one| one.first().is_some_and(|word| word == NAMES[0])).expect("no Game tab");
    let names: Vec<String> = words[first..].iter().take(NAMES.len()).map(|one| one.join(" ")).collect();
    assert_eq!(names, NAMES, "the tabs of the {page} page");

    let ui = &player.app.menus.as_ref().expect("no menus").ui;
    let screen = ui.screen();
    assert_eq!((screen.width, screen.height), (MAIN.width as f32, MAIN.height as f32), "the menu is not the whole picture");
    let found = in_view(player);
    let mut tabs: Vec<[f32; 4]> = Vec::new();
    for (n, name) in NAMES.iter().enumerate() {
        let act = format!("Tab({n})");
        let [left, top, wide, high] = found.iter().find(|(known, _)| *known == act).unwrap_or_else(|| panic!("{name} is not in view")).1;
        let (right, bottom) = (left + wide, top + high);
        println!("{page}: {name}: left {left}, right {right}, top {top}, bottom {bottom}");
        assert!(wide > 0.0 && high > 0.0 && left >= 0.0 && top >= 0.0 && right <= screen.width && bottom <= screen.height, "{name} leaves the picture");
        // Nothing cuts it: just inside both far corners it is still this tab.
        for (x, y) in [(left + 1.0, top + 1.0), (right - 1.0, bottom - 1.0)] {
            assert_eq!(ui.under(x, y).map(|under| format!("{under:?}")), Some(act.clone()), "{name} is cut or covered");
        }
        for (other, [l, t, w, h]) in tabs.iter().enumerate() {
            assert!(right <= *l || l + w <= left || bottom <= *t || t + h <= top, "{name} overlaps {}", NAMES[other]);
        }
        if let Some([l, t, ..]) = tabs.last() {
            assert!((top, left) > (*t, *l), "{name} does not follow the tab before it");
        }
        tabs.push([left, top, wide, high]);
    }
}

/// The page is at its top: whether the lowest row in view is whole.
fn last_row_whole(player: &Player) -> bool {
    let rows = in_view(player).into_iter().filter(|(name, _)| name.starts_with("Row("));
    let (name, [_, top, _, high]) = rows.max_by(|a, b| a.1[1].total_cmp(&b.1[1])).expect("no row in view");
    let ui = &player.app.menus.as_ref().expect("no menus").ui;
    let list = ui.scrolled(|act| format!("{act:?}") == name).expect("the rows are in no list");
    let whole = top >= list.top - 0.5 && top + high <= list.bottom + 0.5;
    println!("last row in view {name}: top {top}, bottom {}, list {} to {}, whole: {whole}", top + high, list.top, list.bottom);
    assert_eq!(list.at, 0.0, "the page is not at its top");
    whole
}

/// Goes up or down to the row with this label. The menu shows the help text of the chosen row alone, which tells when it
/// is reached.
fn choose(player: &mut Player, button: u32, label: &str, help: &str) {
    assert!(opening(player).iter().any(|row| row[0] == label), "no row {label} on this page:\n{}", said(player));
    let shown = format!("    words \"{help}\"\n");
    for _ in 0..200 {
        if said(player).contains(&shown) {
            return;
        }
        player.press(&[button]);
    }
    panic!("200 presses did not lead to the row {label}:\n{}", said(player));
}

/// Phantasy Star IV's Enhancements tab in pictures, and the five tabs whole. Only with MDC_FEATURES=1, the cartridge MDC_ROM=<file> and
/// MDC_OUT=<folder>.
#[test]
fn game_features_in_pictures() {
    let on = std::env::var_os("MDC_FEATURES").is_some_and(|on| on == "1");
    let files = ["MDC_ROM", "MDC_OUT"].map(|name| std::env::var_os(name).map(PathBuf::from));
    let (true, [Some(rom), Some(out)]) = (on, files) else { return eprintln!("no MDC_FEATURES=1, cartridge or folder: left out") };
    std::fs::create_dir_all(&out).unwrap();
    let bytes = std::fs::read(&rom).unwrap();
    let copy = mdprogram::rom::classify(&mdcompanion::games::FACTS, &bytes).expect("not a cartridge");
    println!("copy: {}", copy.known.map_or("unknown".into(), |known| format!("{known:?}")));
    println!("version: {}", copy.version);
    let module = mdcompanion::games::of(&bytes).expect("a game without a module");
    let added = games::added(module).expect("a game that does not say what it adds").list;
    let help = |label: &str| added.iter().find(|one| one.label == label).unwrap_or_else(|| panic!("the game does not name {label}")).what;
    // The main screen under the plain name; the second screen is kept beside it.
    let keep = |player: &mut Player, name: &str| {
        player.picture(name);
        std::fs::rename(out.join(format!("{name}-main.png")), out.join(format!("{name}.png"))).unwrap();
    };

    let mut player = Player::new(&rom, "features");
    player.rest();
    player.press(&[pad::A]);
    assert!(matches!(player.app.next(), Next::Frames(_)), "the game does not run");
    // Ten seconds: the pages read the cartridge within the first frames, and the opening is on the screen.
    player.hold(600, 0);
    player.menu();
    keep(&mut player, "game-menu");
    five_tabs(&player, "Game");

    player.press(&[pad::R1]);
    keep(&mut player, "features-top");
    five_tabs(&player, "Enhancements");
    // Asserted at the end, so that the pictures exist either way.
    let whole = last_row_whole(&player);
    let rows = opening(&player);
    for (n, row) in rows.iter().enumerate() {
        // At the right of a row stands when it applies, its present value, or both with a dot between them.
        println!("{}. {} | {}", n + 1, row[0], row[1..row.len() - 1].join(" "));
    }
    for label in ["Shop balance", "Shop comparisons", "Shop supplies"] {
        assert!(rows.iter().any(|row| row[0] == label), "{label} is not on the page");
    }
    choose(&mut player, pad::DOWN, "Shop balance", help("Shop balance"));
    keep(&mut player, "features-shop");
    choose(&mut player, pad::DOWN, "Shop supplies", help("Shop supplies"));
    keep(&mut player, "features-shop-2");

    choose(&mut player, pad::UP, "Shop comparisons", help("Shop comparisons"));
    player.press(&[pad::A]);
    let page = said(&player);
    assert!(page.contains("    words \"Shop comparisons\"\n") && opening(&player).is_empty(), "another page opened:\n{page}");
    keep(&mut player, "features-shop-open");
    player.app.sleep();
    assert!(whole, "the last row in view at the top of Enhancements is cut off");
}

/// Larger files are no cartridges.
const LARGEST: u64 = 8 << 20;

/// The files in this folder and the folders in it that can be a cartridge, by name.
fn cartridges(folder: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    let mut folders = vec![folder.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(&folder).unwrap().flatten() {
            let about = entry.metadata().unwrap();
            if about.is_dir() {
                folders.push(entry.path());
            } else if about.len() <= LARGEST {
                files.push(entry.path());
            }
        }
    }
    files.sort();
    files
}

/// What a game's pages show at the moment: the page, member, item list or class looked at, a search, a view that follows or
/// was moved by hand. None of it has a fixed start, even where it has a value. Starflight's home is here too: the first
/// launch sets it anew.
const FROM_THE_SCENE: [(&str, &[&str]); 4] = [
    ("phantasy-star-4", &["map-heading", "party-sheet", "bag"]),
    ("shining-force-2", &["search", "whole-map", "field-view", "member", "class", "inventory"]),
    ("shadowrun", &["all-stock"]),
    ("starflight", &["home"]),
];

/// Switches that a game's pages name only in some scenes. Named at a first start, they are as they began; else their start
/// is not known here. Shining Force II names its switch once its log is open and no recap is due, Shining in the Darkness
/// once its pages have read the game.
const NAMED_LATER: [(&str, &[&str]); 2] = [
    ("shining-force-2", &["battle-messages"]),
    ("shining-in-the-darkness", &["back", "goal", "how", "missed", "ores", "caster", "spell-kind"]),
];

/// What the game's own code gives for a choice kept in the record of a playthrough, while that record is still empty, or for
/// one that every battle begins anew. The tab names such a choice only once there is a record, or in a battle.
fn in_a_new_record(game: &str, row: &str) -> Option<String> {
    match (game, row) {
        ("shining-force-2", "added/missable") => Some(shining_force_2::pages::missable_at_first().into()),
        ("phantasy-star-4", "added/combinations") => Some(phantasy_star_4::pages::combinations_at_first().into()),
        _ => None,
    }
}

/// What a row of this game is set to before the player chose anything: the choice at a first start with no files of an
/// earlier one. A dash for what has no choice or no fixed start; null where the first start does not tell.
fn first_choice(game: &str, row: &mdmenus::Feature) -> Value {
    let one_of = |list: &[(&str, &[&str])]| list.iter().any(|(id, keys)| *id == game && keys.iter().any(|key| row.id == format!("added/{key}")));
    if one_of(&FROM_THE_SCENE) {
        return json!("\u{2014}");
    }
    if let Some(first) = in_a_new_record(game, &row.id) {
        return json!(first);
    }
    let has_choice = ["tweak/", "own/", "setting/"].iter().any(|kind| row.id.starts_with(kind)) && row.help.is_none();
    match &row.state {
        Some(state) => json!(state),
        None if has_choice || one_of(&NAMED_LATER) => Value::Null,
        None => json!("\u{2014}"),
    }
}

/// A row for the guides of this game. Why a choice does not count now stands in place of the condition, as on the tab.
fn guide_row(game: &str, row: &mdmenus::Feature) -> Value {
    let when = row.note.as_ref().unwrap_or(&row.when);
    let mut out = json!({ "id": row.id, "label": row.label, "default": first_choice(game, row), "condition": when, "description": row.what });
    if let Some(help) = &row.help {
        out["help"] = json!(help);
    }
    let explained = row.explained();
    if explained != [row.what.clone()] {
        out["expanded"] = json!(explained);
    }
    if !row.choices.is_empty() {
        out["options"] = json!(row.choices);
    }
    out
}

/// A line of a Markdown table.
fn table_line(cells: &[&str]) -> String {
    let cells: Vec<String> = cells.iter().map(|cell| cell.trim().replace('|', "\\|").replace('\n', "<br>")).collect();
    format!("| {} |\n", cells.join(" | "))
}

fn words(value: &Value) -> String {
    value.as_str().unwrap_or("").to_string()
}

const GUIDE_HEAD: &str = "| Enhancement | Default | When | What it does |\n| --- | --- | --- | --- |\n";

/// What `guide_row` made, as a line under `GUIDE_HEAD`.
fn guide_line(row: &Value) -> String {
    let mut what = words(&row["description"]);
    if let Some(options) = row["options"].as_array() {
        what += &format!(" Choices: {}.", options.iter().map(words).collect::<Vec<_>>().join(", "));
    }
    table_line(&[&words(&row["label"]), row["default"].as_str().unwrap_or("Not known yet"), &words(&row["condition"]), &what])
}

/// What is different with one screen, as a profile that is no whole list: `partOf` is the id of the profile it changes, `rows`
/// has only the rows that are new or replace those with the same id, `gone` the ids of those that are not there. None where
/// all is the same.
fn on_one_screen(whole: &str, context: &str, two: &[Value], one: &[Value]) -> Option<Value> {
    let rows: Vec<&Value> = one.iter().filter(|row| !two.contains(row)).collect();
    let gone: Vec<&Value> = two.iter().map(|row| &row["id"]).filter(|id| !one.iter().any(|row| row["id"] == **id)).collect();
    let context = format!("{context}, only what differs from two screens");
    (!rows.is_empty() || !gone.is_empty())
        .then(|| json!({ "id": format!("{whole}-one-screen"), "partOf": whole, "context": context, "rows": rows, "gone": gone, "absent": [] }))
}

/// The words for what `on_one_screen` made, under the table of the profile it belongs to.
fn one_screen_table(whole: &Value, part: &Value) -> String {
    let before = whole["rows"].as_array().unwrap();
    let mut lines = String::new();
    let mut said: Vec<String> = Vec::new();
    for row in part["rows"].as_array().unwrap() {
        let line = guide_line(row);
        match before.iter().find(|old| old["id"] == row["id"]) {
            // Only the page about it differs, which the tables leave out. Many rows share such a paragraph: it is said once.
            Some(old) if guide_line(old) == line => {
                let known: Vec<String> = old["expanded"].as_array().into_iter().flatten().map(words).collect();
                for new in row["expanded"].as_array().into_iter().flatten().map(words) {
                    if !known.contains(&new) && !said.contains(&new) {
                        said.push(new);
                    }
                }
            }
            _ => lines += &line,
        }
    }
    if !lines.is_empty() {
        said.push(format!("Only what is different from the table above:\n\n{GUIDE_HEAD}{}", lines.trim_end()));
    }
    let gone = part["gone"].as_array().unwrap();
    let gone: Vec<String> = before.iter().filter(|row| gone.contains(&row["id"])).map(|row| words(&row["label"])).collect();
    if !gone.is_empty() {
        said.push(format!("Not offered on one screen: {}.", gone.join(", ")));
    }
    format!("\n### On one screen\n\n{}\n", said.join("\n\n"))
}

/// The tables of one game's guide, one for each copy with what differs on one screen, from what `guide_row` made.
fn guide_tables(profiles: &[Value], revision: &str) -> String {
    let mut out = format!("<!-- Made by the app from its Enhancements tab, revision {revision}. Not edited by hand. -->\n");
    for profile in profiles.iter().filter(|profile| profile["partOf"].is_null()) {
        out += &format!("\n## {}\n\n{GUIDE_HEAD}", words(&profile["context"]));
        profile["rows"].as_array().unwrap().iter().for_each(|row| out += &guide_line(row));
        match profiles.iter().find(|part| part["partOf"] == profile["id"]) {
            Some(part) => out += &one_screen_table(profile, part),
            None => out += "\nThe same on one screen.\n",
        }
        let absent = profile["absent"].as_array().unwrap();
        if !absent.is_empty() {
            out += "\n### Not in this copy\n\n| Enhancement | Why |\n| --- | --- |\n";
            absent.iter().for_each(|row| out += &table_line(&[&words(&row["label"]), &words(&row["reason"])]));
        }
    }
    out
}

/// The rows of Enhancements on a new device with two screens or with one, ten seconds after the game began. None if they are
/// not what the menu draws, or the game does not run: `wrong` then says why.
fn enhancement_rows(rom: &Path, id: &str, two: bool, wrong: &mut Vec<String>) -> Option<Vec<mdmenus::Feature>> {
    let id = format!("{id}-{}", if two { "two-screens" } else { "one-screen" });
    let mut player = Player::first(rom, &format!("rows-{id}"), two);
    player.rest();
    player.press(&[pad::A]);
    if !matches!(player.app.next(), Next::Frames(_)) {
        wrong.push(format!("{id}: the game does not run"));
        return None;
    }
    // As long as for the pictures of the tab.
    player.hold(600, 0);
    player.menu();
    player.press(&[pad::R1]);
    let rows = player.app.enhancements();
    let drawn: Vec<(String, String)> = opening(&player).iter().map(|row| (row[0].clone(), row[1..row.len() - 1].join(" "))).collect();
    player.app.sleep();

    // As `said` writes words.
    let as_said = |text: &str| text.split_whitespace().collect::<Vec<_>>().join(" ").replace('\\', "\\\\").replace('"', "\\\"");
    let ours: Vec<(String, String)> = rows.iter().map(|row| (as_said(&row.label), as_said(&row.value()))).collect();
    let before = wrong.len();
    if rows.is_empty() {
        wrong.push(format!("{id}: no rows"));
    }
    for at in 0..ours.len().max(drawn.len()) {
        if ours.get(at) != drawn.get(at) {
            wrong.push(format!("{id}, row {}: {:?} is drawn as {:?}", at + 1, ours.get(at), drawn.get(at)));
        }
    }
    let mut ids: BTreeSet<&str> = BTreeSet::new();
    for row in &rows {
        if !ids.insert(&row.id) {
            wrong.push(format!("{id}: two rows are {}", row.id));
        }
    }
    (wrong.len() == before).then_some(rows)
}

/// The rows of the Enhancements tab of every Enhanced game, for the players' guides: `rows.json` for all games and a
/// table `<game's id>.md` for each, as its guide in docs/wiki is named. Only with MDC_ROWS=1, MDC_ROMS=<folder of
/// cartridges, none in a ZIP> and MDC_OUT=<folder>; MDC_REVISION=<commit> is written into the files. The rows are
/// compared with what the menu draws. A copy with a difference is left out of the files, and the case fails.
///
/// The whole list is that of two screens. What differs on one is a second profile, as `on_one_screen` makes it; the copies
/// where nothing does are named in `sameOnOneScreen`.
#[test]
fn enhancement_rows_for_guides() {
    let on = std::env::var_os("MDC_ROWS").is_some_and(|on| on == "1");
    let folders = ["MDC_ROMS", "MDC_OUT"].map(|name| std::env::var_os(name).map(PathBuf::from));
    let (true, [Some(roms), Some(out)]) = (on, folders) else { return eprintln!("no MDC_ROWS=1 or folders: left out") };
    let revision = std::env::var("MDC_REVISION").unwrap_or_default();
    std::fs::create_dir_all(&out).unwrap();

    let facts = &*mdcompanion::games::FACTS;
    let enhanced = |n: usize| facts[n].level() == "Enhanced";
    let mut wrong: Vec<String> = Vec::new();
    let mut copies: BTreeSet<String> = BTreeSet::new();
    let mut found: BTreeSet<usize> = BTreeSet::new();
    let mut games_rows: BTreeMap<usize, Vec<Value>> = BTreeMap::new();
    let mut same: Vec<String> = Vec::new();
    for rom in cartridges(&roms) {
        let bytes = match std::fs::read(&rom) {
            Ok(bytes) => bytes,
            Err(e) => {
                wrong.push(format!("{} could not be read: {e}", rom.display()));
                continue;
            }
        };
        let Ok(copy) = mdprogram::rom::classify(facts, &bytes) else { continue };
        // As in the app's list, where a copy without the game's features has no level.
        let Some(n) = copy.game.filter(|&n| copy.extras && enhanced(n)) else { continue };
        found.insert(n);
        let verified = copy.known == Some(Known::Verified);
        let name = format!("{} {}{}", copy.id, copy.version, if verified { "" } else { " likely" }).to_lowercase();
        let id = name.split(|c: char| !c.is_ascii_alphanumeric()).filter(|part| !part.is_empty()).collect::<Vec<_>>().join("-");
        if !copies.insert(id.clone()) {
            println!("{id}: again in {}", rom.display());
            continue;
        }

        // Both are looked at before either is left out, so that one run says all that is wrong.
        let [rows, one_screen] = [true, false].map(|two| enhancement_rows(&rom, &id, two, &mut wrong));
        let (Some(rows), Some(one_screen)) = (rows, one_screen) else { continue };

        let mut absent: Vec<Value> = Vec::new();
        for one in games::added(mdcompanion::games::GAMES[n]).into_iter().flat_map(|reviewed| reviewed.list) {
            let row = match one.needs {
                Needs::Panel(panel) | Needs::VerifiedPanel(panel) => format!("panel/{panel}"),
                _ => format!("added/{}", one.key),
            };
            let reason = match one.needs {
                Needs::Verified | Needs::VerifiedPanel(_) if !verified => "Needs a verified copy.",
                _ => "The game's pages say that this copy does not have it.",
            };
            if !rows.iter().any(|listed| listed.id == row) {
                absent.push(json!({ "id": row, "label": one.label, "reason": reason }));
            }
        }
        let known = if verified { "verified copy" } else { "likely copy" };
        let context = |screens: &str| {
            let context = format!("{known}, {screens}, {} x {}", MAIN.width, MAIN.height);
            if copy.version.is_empty() { context } else { format!("{}, {context}", copy.version) }
        };
        println!("{id}: {} rows as drawn, {} with one screen, {} not in this copy", rows.len(), one_screen.len(), absent.len());
        let [rows, one_screen] = [rows, one_screen].map(|all| all.iter().map(|row| guide_row(&copy.id, row)).collect::<Vec<Value>>());
        let part = on_one_screen(&id, &context("one screen"), &rows, &one_screen);
        let profiles = games_rows.entry(n).or_default();
        profiles.push(json!({ "id": id, "context": context("two screens"), "rows": rows, "absent": absent }));
        match part {
            Some(part) => {
                println!("{id}: {} rows differ on one screen, {} are gone", part["rows"].as_array().unwrap().len(), part["gone"].as_array().unwrap().len());
                profiles.push(part);
            }
            None => {
                println!("{id}: the same on one screen");
                same.push(id);
            }
        }
    }

    let mut games: Vec<Value> = Vec::new();
    for (n, profiles) in &games_rows {
        let game = facts[*n].game;
        let guide = format!("{}.md", game.id);
        if !Path::new(env!("CARGO_MANIFEST_DIR")).join("../../docs/wiki").join(&guide).is_file() {
            wrong.push(format!("no guide is named {guide}"));
        }
        std::fs::write(out.join(guide), guide_tables(profiles, &revision)).unwrap();
        games.push(json!({ "id": game.id, "title": game.title, "profiles": profiles }));
    }
    let missing = (0..facts.len()).filter(|n| enhanced(*n) && !found.contains(n));
    let missing: Vec<Value> = missing.map(|n| json!({ "id": facts[n].game.id, "title": facts[n].game.title })).collect();
    println!("{} games, missing: {missing:?}", games.len());
    let all = json!({ "schema": 1, "revision": revision, "games": games, "missing": missing, "sameOnOneScreen": same });
    std::fs::write(out.join("rows.json"), serde_json::to_vec_pretty(&all).unwrap()).unwrap();
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}
