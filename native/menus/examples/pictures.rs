// SPDX-License-Identifier: GPL-3.0-only
//! Draws pages of the menus with made-up games into picture files, for looking at:
//! `cargo run --example pictures -- <folder> [part of a name]`

#[path = "../tests/standin/mod.rs"]
mod standin;

use mdmenus::facts::Device;
use mdmenus::shelf::{self, Pictures, Room, STYLE};
use mdmenus::{ScreenSize, Menus};
use mdprogram::keys::Pad;
use mdprogram::saves::Place;
use mdui::memory::Canvas;
use mdui::{Atlas, List, Screen, Ui};
use standin::{desk, handheld, program, StandIn};
use std::path::Path;

const DUO_LOWER: ScreenSize = ScreenSize { width: 1280.0, height: 960.0, ratio: 2.25 };
const FLIP: ScreenSize = ScreenSize { width: 1920.0, height: 1080.0, ratio: 2.25 };
const PC: ScreenSize = ScreenSize { width: 1920.0, height: 1080.0, ratio: 1.0 };

struct Player {
    program: StandIn,
    menus: Menus,
    now: u64,
}

impl Player {
    fn new(glass: ScreenSize, device: Device) -> Player {
        let mut program = program(device);
        program.facts.play.at_title = false;
        let menus = Menus::new(glass, &program).unwrap();
        Player { program, menus, now: 0 }
    }

    /// Presses controller buttons by their numbers, one after another.
    fn press(&mut self, buttons: &[u32]) {
        for &button in buttons {
            for buttons in [0, 1 << button, 0] {
                self.now += 20;
                self.menus.pad(&Pad { buttons, ..Pad::default() }, self.now, &mut self.program);
                self.menus.show(&self.program);
            }
        }
        for _ in 0..60 {
            self.menus.tick(1.0 / 60.0, 0.0, &mut self.program);
        }
    }

    fn save(&mut self, glass: ScreenSize, path: &Path) {
        self.menus.show(&self.program);
        let (list, atlas) = self.menus.drawn();
        write(glass, list, atlas, path);
        for fault in self.menus.faults() {
            println!("{}: {fault}", path.display());
        }
    }
}

fn write(glass: ScreenSize, list: &List, atlas: &mut Atlas, path: &Path) {
    let mut canvas = Canvas::new(glass.width as usize, glass.height as usize);
    canvas.draw(list, atlas);
    let file = std::fs::File::create(path).unwrap();
    let mut png = png::Encoder::new(std::io::BufWriter::new(file), canvas.width as u32, canvas.height as u32);
    png.set_color(png::ColorType::Rgba);
    png.set_depth(png::BitDepth::Eight);
    png.write_header().unwrap().write_image_data(&canvas.pixels).unwrap();
}

/// The saves and Tweaks pages of a second screen.
fn shelves(out: &Path, only: &str) {
    let screen = Screen { width: DUO_LOWER.width, height: DUO_LOWER.height, unit: 8.13, ratio: DUO_LOWER.ratio };
    let page = ".page { box-sizing: border-box; width: 100%; height: 100%; padding: calc(var(--mm) * 2); background: #0b0d12; color: #dfe4ec; }";
    let room = Room { width: screen.width - 4.0 * screen.unit, height: screen.height - 4.0 * screen.unit, unit: screen.unit };
    let mut program = program(handheld());
    program.settings.set_raw("sfp.made-up.house.walking", Some("on"));
    for (name, slots, tweaks) in [("shelf-saves", 3, false), ("shelf-saves-many", 9, false), ("shelf-tweaks", 3, true)] {
        if !name.contains(only) {
            continue;
        }
        for n in 0..slots {
            let known = program.facts.states.slots[n % 2].clone();
            program.facts.states.slots[n] = known;
        }
        let mut ui = Ui::new(screen, None, &[page, STYLE], (0.0, 0.0, "")).unwrap();
        let mut pictures = Pictures::new(192.0, 135.0);
        (0..10).for_each(|n| pictures.ready(Place::Slot(n), &program.facts, &mut ui));
        ui.show(|p| {
            p.el("div", &["page"], |p| {
                if tweaks {
                    shelf::tweaks(p, &program, room, &mut 0, |press| press);
                } else {
                    shelf::saves(p, &program, room, &|n| pictures.of(Place::Slot(n)), |press| press);
                }
            })
        });
        let path = out.join(format!("{name}.png"));
        let (list, atlas) = ui.drawn();
        write(DUO_LOWER, list, atlas, &path);
        for fault in ui.faults() {
            println!("{}: {fault}", path.display());
        }
    }
}

const UP: u32 = 12;
const DOWN: u32 = 13;
const RIGHT: u32 = 15;
const A: u32 = 0;
const R1: u32 = 5;
const SELECT: u32 = 8;
/// Longer than one line under the games.
const SAID: &str = "Import interrupted. Previous saves restored. Save not copied. Original and existing copy kept. Other data copied. ";

fn main() {
    let mut words = std::env::args().skip(1);
    let out = words.next().expect("where do the pictures go?");
    let only = words.next().unwrap_or_default();
    std::fs::create_dir_all(&out).unwrap();
    shelves(Path::new(&out), &only);
    // Name, whether it is the list or the menu, and the buttons pressed there.
    let pages: [(&str, bool, &[u32]); 20] = [
        ("list", true, &[]),
        ("list-said", true, &[]),
        ("list-said-much", true, &[]),
        ("list-search", true, &[3, RIGHT, A]),
        ("list-menu", true, &[SELECT]),
        ("add-games", true, &[SELECT, A]),
        ("add-first", true, &[SELECT, A]),
        ("add-files", true, &[SELECT, A, A, A, DOWN, A]),
        ("game", false, &[]),
        ("features-row", false, &[UP, RIGHT]),
        ("features", false, &[R1]),
        ("features-lower", false, &[R1, UP, UP, UP]),
        ("features-panel", false, &[R1, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, A]),
        ("display", false, &[R1, R1]),
        ("display-lower", false, &[R1, R1, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN, DOWN]),
        ("layout", false, &[R1, R1, DOWN, DOWN, DOWN, DOWN, DOWN, A]),
        ("states", false, &[DOWN, DOWN, DOWN, DOWN, A]),
        ("controls", false, &[R1, R1, R1]),
        ("buttons", false, &[R1, R1, R1, DOWN, DOWN, A]),
        ("quit", false, &[12, 12, RIGHT, A]),
    ];
    for (name, glass, device) in [("duo", DUO_LOWER, handheld as fn() -> Device), ("flip2", FLIP, handheld), ("pc", PC, desk)] {
        for (page, list, presses) in pages {
            let name = format!("{page}-{name}");
            if !name.contains(&only) {
                continue;
            }
            let mut player = Player::new(glass, device());
            if page.starts_with("list-said") {
                let much = if page.ends_with("much") { 12 } else { 1 };
                player.program.facts.list.line = SAID.repeat(much);
            }
            if page == "add-first" {
                let facts = &mut player.program.facts;
                (facts.folder.name, facts.folder.files) = Default::default();
            }
            if list { player.menus.open_list(&player.program) } else { player.menus.open_menu() }
            player.menus.show(&player.program);
            player.press(presses);
            player.save(glass, &Path::new(&out).join(format!("{name}.png")));
        }
    }
}
