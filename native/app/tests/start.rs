// SPDX-License-Identifier: GPL-3.0-only
//! The program with a stand-in for the host: a cartridge starts, is saved to a slot, the program is closed and opened,
//! and the slot loaded: the game goes on exactly as it did after the save. Needs a cartridge: MDC_ROM=<file>. And games
//! start with their widescreen and a Tweak: MDC_ROMS=<file>;<file>...

use mdcompanion::app;
use mdhost::{pad, About, Area, Ask, Canvas, Event, Next, Pad, Picture, Program, Screen, Shell, Size, Step};
use mdprogram::disk::Folder;
use mdprogram::rom::{classify, Facts};
use mdprogram::settings::{tweak_kept_as, GameTraits, Settings};
use mdprogram::store::Store;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

struct Host(Mutex<Sender<()>>);

impl Shell for Host {
    fn ask(&self, _: Ask) {}
    fn wake(&self) {
        let _ = self.0.lock().unwrap().send(());
    }
    fn give_way(&self) {}
}

/// Holds what was drawn last.
#[derive(Default)]
struct Glass {
    colours: Vec<u32>,
    size: (usize, usize),
    area: Option<Area>,
}

const MAIN: Size = Size { width: 1920, height: 1080, per_mm: 15.0 };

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
}

struct Run {
    program: Box<dyn Program>,
    glass: Glass,
    spent: Duration,
    frames: u32,
}

impl Run {
    fn open(folder: &Path, name: &str) -> Run {
        let (wake, woken): (Sender<()>, Receiver<()>) = channel();
        let about = About {
            data: folder.join("data"),
            files: Some(folder.into()),
            model: "Test".into(),
            system: "Test".into(),
            version: "0".into(),
            two_screens: true,
            roms: Vec::new(),
            handheld: false,
            pickers: true,
        };
        let mut program = app::make(about, Arc::new(Host(Mutex::new(wake))));
        for screen in [Screen::Main, Screen::Second] {
            program.event(Event::Screen { screen, size: Some(MAIN) });
        }
        program.event(Event::Named(name.into()));
        program.wake();
        woken.recv_timeout(Duration::from_secs(30)).expect("the cartridge was not read");
        let mut glass = Glass::default();
        while !matches!(program.next(), Next::Frames(rate) if (59.0..61.0).contains(&rate)) {
            // Each tells of something: the games there are, or the cartridge.
            if program.next() == Next::Event {
                woken.recv_timeout(Duration::from_secs(5)).expect("the game does not run");
            }
            program.event(Event::Woken);
            program.draw(Screen::Main, &mut glass);
        }
        Run { program, glass, spent: Duration::ZERO, frames: 0 }
    }

    /// The frame's sound and picture.
    fn frame(&mut self, held: u32) -> (Vec<[i16; 2]>, Vec<u32>) {
        let mut sound = Vec::new();
        let begun = Instant::now();
        self.program.frame(&Step { pads: &[Pad { held, ..Default::default() }], seen: true }, &mut sound);
        self.spent += begun.elapsed();
        self.frames += 1;
        if self.program.changed(Screen::Main) {
            self.program.draw(Screen::Main, &mut self.glass);
        }
        (sound, self.glass.colours.clone())
    }
}

#[test]
fn a_game_goes_on_where_it_was_saved() {
    let Some(rom) = std::env::var_os("MDC_ROM").map(PathBuf::from) else { return eprintln!("no cartridge: left out") };
    let folder = std::env::temp_dir().join(format!("mdcompanion-{}", std::process::id()));
    std::fs::create_dir_all(folder.join("roms")).unwrap();
    std::fs::copy(&rom, folder.join("roms/game.gen")).unwrap();

    let mut first = Run::open(&folder, "game.gen");
    // Until there is something to see and to hear.
    let mut lively = 0;
    for n in 0.. {
        assert!(n < 3000, "nothing to be seen or heard");
        let (sound, picture) = first.frame(0);
        let seen = picture.iter().any(|colour| *colour != picture[0]);
        lively = if seen && sound.iter().any(|s| *s != sound[0]) { lively + 1 } else { 0 };
        if n >= 300 && lively >= 30 {
            println!("saved at frame {n}");
            break;
        }
    }
    first.frame(pad::SELECT);
    let saved: Vec<_> = (0..60).map(|n| first.frame(if n == 0 { pad::SELECT | pad::R1 } else { 0 })).collect();
    println!("{:?} a frame, picture {:?} at {:?}", first.spent / first.frames, first.glass.size, first.glass.area);
    first.program.sleep();
    drop(first);

    let mut second = Run::open(&folder, "game.gen");
    second.frame(0);
    second.frame(pad::SELECT);
    let loaded: Vec<_> = (0..60).map(|n| second.frame(if n == 0 { pad::SELECT | pad::L1 } else { 0 })).collect();
    second.program.sleep();
    let colours = saved.last().unwrap().1.iter().collect::<std::collections::HashSet<_>>().len();
    assert!(colours > 1, "the picture is empty");
    for (n, (a, b)) in saved.iter().zip(&loaded).enumerate() {
        assert!(a.1 == b.1, "another picture at frame {n}");
        assert!(a.0 == b.0, "another sound at frame {n}");
    }
    println!("the same for {} frames, {colours} colours; files in {}", saved.len(), folder.display());
}

/// Each game with its first Tweak on. A state saved, loaded and saved again must still name it.
#[test]
fn games_start_with_a_tweak() {
    let Some(roms) = std::env::var_os("MDC_ROMS") else { return eprintln!("no cartridges: left out") };
    let facts = |m: &'static shared::Module| Facts {
        game: m.game,
        cartridges: m.cartridges,
        tweaks: m.tweaks,
        listed: games::listed(m.game.id),
        not_wide: shared::list::not_wide(m.game.id),
    };
    let all: Vec<_> = games::all().map(facts).collect();
    for (n, rom) in std::env::split_paths(&roms).enumerate() {
        let folder = std::env::temp_dir().join(format!("mdcompanion-{}-{n}", std::process::id()));
        std::fs::create_dir_all(folder.join("roms")).unwrap();
        std::fs::copy(&rom, folder.join("roms/game.gen")).unwrap();
        let copy = classify(&all, &std::fs::read(&rom).unwrap()).unwrap();
        let game = all[copy.game.expect("a game known here")];
        let traits = GameTraits::of(&game, copy.extras, &copy.version);
        let tweak = game.tweaks.first();
        let disk = |name: &str| Box::new(Folder::new(folder.join("data").join(name)));
        let mut store = Store::new(disk("saves"), disk("own"));
        let (mut settings, _) = Settings::load(&store);
        if let Some(tweak) = tweak {
            settings.set_raw(&tweak_kept_as(tweak.id, &traits), Some(tweak.choices[0].value));
        }
        for (file, bytes) in settings.to_write() {
            store.set(file, &bytes).unwrap();
        }

        let mut run = Run::open(&folder, "game.gen");
        for n in 0..1200 {
            run.frame(if n % 60 > 55 { pad::START } else { 0 });
        }
        let colours = run.glass.colours.iter().collect::<std::collections::HashSet<_>>().len();
        run.frame(0);
        run.frame(pad::SELECT);
        run.frame(pad::SELECT | pad::R1);
        run.frame(pad::SELECT);
        run.frame(pad::SELECT | pad::L1);
        run.frame(0);
        run.frame(pad::SELECT);
        run.frame(pad::SELECT | pad::R1);
        run.program.sleep();
        let kept = store.get(&format!("save/{}/state0.bin", copy.id)).unwrap().expect("a saved state");
        let on = mdstate::text(mdstate::read(&kept.bytes).unwrap().body, "program/tweaks").unwrap();
        println!("{} {}: {colours} colours, picture {:?}, on: {on:?}, {:?} a frame", copy.title, copy.version, run.glass.size, run.spent / run.frames);
        println!("  files: {:?}", ["save/", "companion/"].map(|kind| store.keys(kind).unwrap()));
        assert_eq!(on, tweak.map_or("", |t| t.choices[0].patch.id));
        assert!(run.glass.size.0 > 0);
    }
}
