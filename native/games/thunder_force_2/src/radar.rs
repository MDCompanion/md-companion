// SPDX-License-Identifier: GPL-3.0-only
//! The ship stays in the middle. Each core appears on the nearer side of the wrap.

use crate::ground;
use crate::status::{knows_harm, Reader, MODE, STAGE};
use crate::wideview::in_play;
use mdpages::ui::{Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::marks::{mark, Look, Shape};
use shared::weaponcards::ShipPages;
use shared::Bytes;
use widescreen::{is_dark, Machine};

const STYLE: &str = "
.radar { display: flex; flex-direction: column; height: 100%; font-size: calc(var(--mm) * 4.5); line-height: 1.3; text-align: center; }
.radar .head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 1em; font-weight: bold; }
.radar .near { color: #ffd54a; }
.radar .plot { flex: 1; min-height: 0; width: 100%; }
";

pub struct Panels {
    ship: ShipPages<Reader>,
    lettering: Option<mdpages::ui::Look>,
    cores: Option<ground::Cores>,
    landmarks: Vec<ground::Landmark>,
    /// Whether this copy has the table of harm where the game reads it.
    harm: bool,
    /// The choices: ground enemies and wrecks, and the nearest core.
    enemies: bool,
    nearest: bool,
}

impl Panels {
    pub fn new(rom: &[u8], kept: &Kept) -> Self {
        let [enemies, nearest] = choices(kept);
        Self {
            ship: ShipPages::new(Reader),
            lettering: crate::look::from_rom(rom),
            cores: None,
            landmarks: Vec::with_capacity(256),
            harm: knows_harm(rom),
            enemies,
            nearest,
        }
    }
}

impl shared::pages::Follows for Panels {}

impl Game for Panels {
    type Ask = ();
    const FIRST: &'static str = ShipPages::<Reader>::FIRST;
    const STYLE: Style = Style {
        sheets: &[ShipPages::<Reader>::STYLE.sheets[0], STYLE],
        ..ShipPages::<Reader>::STYLE
    };

    fn look(&self) -> Option<&mdpages::ui::Look> {
        self.lettering.as_ref()
    }

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        [self.enemies, self.nearest] = choices(kept);
        let refresh = self.ship.watched.after_frame(c);
        if refresh || self.cores.is_some() {
            let previous = self.cores.as_ref().map(ground::Cores::sample_key);
            let m = Machine { rom: c.rom, ram: c.ram, vdp: c.vdp };
            self.cores = if c.ram.u16(MODE) == 0 && (1..=5).contains(&c.ram.u16(STAGE))
                && in_play(&m) && !is_dark(c.vdp) && !matches!(c.ram.u8(0x8000), 0 | 3)
            {
                ground::cores(c.ram, self.cores.take(), refresh)
            } else {
                None
            };
            if let Some(cores) = &self.cores {
                if refresh || previous != Some(cores.sample_key()) {
                    cores.landmarks(c.rom, c.ram, &mut self.landmarks);
                }
            }
        }
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.cores = None;
        self.landmarks.clear();
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            "harm" if !self.harm => Now::Absent,
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let mut entries = self.ship.entries();
        entries.push(Entry::new("radar", "Core radar"));
        entries
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut Page<'a, Act<()>>) {
        if id != "radar" {
            return self.ship.page(id, room, p);
        }
        let Some(cores) = &self.cores else {
            return p.say("div", &["status"], "Radar tracks live cores in the top view.");
        };
        let targets = cores.targets();
        let count = targets.len();
        let Some(&nearest) = targets.iter().min_by_key(|[x, y]| x * x + y * y) else {
            return p.say("div", &["status"], "0 cores left");
        };
        let (enemies, nearest) = (self.enemies, self.nearest.then_some(nearest));
        p.el("div", &["radar"], |p| {
            p.el("div", &["head"], |p| {
                let noun = if count == 1 { "core" } else { "cores" };
                p.say("span", &[], &format!("{count} {noun} left"));
                if let Some(nearest) = nearest {
                    p.say("span", &["near"], &format!("Nearest · {}", bearing(nearest)));
                }
            });
            let landmarks: &[_] = if enemies { &self.landmarks } else { &[] };
            p.drawing(&["plot"], move |pen| plot(pen, targets, nearest, landmarks, room.unit));
            if !enemies {
                return p.say("div", &[], "White ship");
            }
            p.say("div", &[], "White ship · Orange ground enemies · Grey wrecks");
            p.say("div", &[], "No walls or flying enemies shown.");
        });
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }
}

/// Radar enemies and Nearest core, as chosen.
fn choices(kept: &Kept) -> [bool; 2] {
    [crate::RADAR_ENEMIES, crate::NEAREST_CORE].map(|row| kept.is_on(row.name, row.normal == "on"))
}

fn bearing([x, y]: [i32; 2]) -> &'static str {
    if x.abs().max(y.abs()) <= 16 {
        "Close"
    } else if x.abs() * 2 < y.abs() {
        if y < 0 { "Up" } else { "Down" }
    } else if y.abs() * 2 < x.abs() {
        if x < 0 { "Left" } else { "Right" }
    } else {
        match (x < 0, y < 0) {
            (true, true) => "Up left",
            (true, false) => "Down left",
            (false, true) => "Up right",
            (false, false) => "Down right",
        }
    }
}

fn plot(pen: &mut Pen, targets: &[[i32; 2]], nearest: Option<[i32; 2]>, landmarks: &[ground::Landmark], unit: f32) {
    let side = pen.width.min(pen.height);
    let dot = (2.0 * unit).min(side / 22.0);
    let half = side / 2.0 - 2.0 * dot;
    if half <= 0.0 {
        return;
    }
    let (x, y) = (pen.width / 2.0, pen.height / 2.0);
    let grid = [53, 91, 113, 255];
    let line = (dot / 7.0).max(1.0);
    pen.fill(x - half, y - half, half * 2.0, half * 2.0, [10, 25, 38, 255]);
    pen.edge(x - half, y - half, half * 2.0, half * 2.0, line, grid);
    pen.line([x - half, y], [x + half, y], line, grid);
    pen.line([x, y - half], [x, y + half], line, grid);
    pen.circle(x, y, half / 2.0, line, grid);
    // Draw cores and the ship last so a cluster of emplacements never hides a target.
    for site in landmarks {
        let [dx, dy] = site.offset.map(|d| d as f32 * half / 1024.0);
        let size = (dot * 0.6).max(2.0);
        let (left, top) = (x + dx - size / 2.0, y + dy - size / 2.0);
        if site.wreck {
            pen.edge(left, top, size, size, line, [146, 161, 169, 255]);
        } else {
            pen.fill(left, top, size, size, [255, 128, 70, 255]);
        }
    }
    for &[dx, dy] in targets {
        let (cx, cy) = (x + dx as f32 * half / 1024.0, y + dy as f32 * half / 1024.0);
        let closest = nearest == Some([dx, dy]);
        let colour = if closest { [255, 213, 74, 255] } else { [112, 202, 255, 255] };
        if closest {
            pen.circle(cx, cy, dot * 1.6, line * 2.0, colour);
        }
        mark(pen, Look { shape: Shape::Diamond, colour, size: dot }, [cx, cy], dot * 2.0, false);
    }
    pen.circle(x, y, dot * 0.84, 0.0, [7, 13, 19, 255]);
    pen.circle(x, y, dot * 0.6, 0.0, [255; 4]);
}

#[test]
fn each_radar_choice_is_off_until_chosen() {
    let mut kept = Kept::default();
    assert_eq!(choices(&kept), [false, false]);
    kept.turn("radar-enemies", true);
    assert_eq!(choices(&kept), [true, false]);
    kept.turn("radar-enemies", false);
    kept.turn("nearest-core", true);
    assert_eq!(choices(&kept), [false, true]);
}
