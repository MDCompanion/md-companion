// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of Chuck Rock: the ground of the whole stage in the game's own tiles, and Chuck's place on it. All
//! of it is read from work RAM and video memory.

use crate::look;
use crate::map::{ground, ground_rows, ground_shown, same_code, word, Layers, CAMERA_X, CAMERA_Y, STAGE_HEIGHT};
use mdpages::artmap::{Facts, Picture};
use mdpages::gamestyle::Source;
use mdpages::map::{Follow, Folding, Map, Open};
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Room, Style};
use shared::stagemap::{self, Place, StageMap};
use shared::watched::Watched;
use shared::{Bytes, View};

const WORLD: i32 = 0x05ba;
const STAGE: i32 = 0x05bc;
/// Not zero in a guardian's place, which is one screen.
const GUARDIAN: i32 = 0x05be;
/// Chuck, counted from the first corner of what the game keeps round the camera.
const PLAYER_X: i32 = 0x0680;
const PLAYER_Y: i32 = 0x0684;
/// From there to the middle of Chuck, less the border of seven blocks.
const OFFSET: i32 = 32 - 112;

fn key(ram: &[u8]) -> String {
    format!("stage {}-{}", word(ram, WORLD), word(ram, STAGE))
}

/// Where Chuck is; it means something only while the stage's picture is on the screen.
fn place(ram: &[u8]) -> Place {
    let (screen_x, screen_y) = (word(ram, CAMERA_X), word(ram, CAMERA_Y));
    Place {
        key: key(ram),
        x: ram.s16(PLAYER_X) + (screen_x & !15) + OFFSET,
        y: ram.s16(PLAYER_Y) + (screen_y & !15) + OFFSET,
        screen_x,
        screen_y,
    }
}

pub struct Seen {
    pub at: Option<Place>,
}
say::fields!(Seen { at });

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, _rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { at: Some(place(ram)) }
    }
}

/// The ground alone: what is behind it moves at a speed of its own.
#[derive(Default)]
struct Land {
    length: i32,
}

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        key(c.ram)
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        self.length = Layers::measure(c.ram, c.rom).length;
        (self.length > 320).then_some([self.length as usize, STAGE_HEIGHT as usize])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        let camera = [CAMERA_X, CAMERA_Y].map(|at| word(c.ram, at));
        same_code(c.rom) && word(c.ram, GUARDIAN) == 0 && ground_shown(c.vdp, c.ram, c.rom, camera)
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        ground(c.ram, c.rom, x, y) as u16
    }
}

type P<'a> = Page<'a, Act<()>>;

#[derive(Default)]
struct Terrain {
    serial: String,
    repaint: Option<Picture>,
    blocks: Vec<u8>,
    changed: Option<u64>,
    pending: bool,
}

impl Terrain {
    fn refresh(&mut self, c: &Console, map: &mut StageMap<Land>, at: &Place, sampled: bool) {
        let Some(picture) = map.picture(&at.key) else { return };
        let width = picture.land.width() as usize;
        if self.serial != picture.key {
            self.serial.clone_from(&picture.key);
            self.changed = None;
            let pending = std::mem::take(&mut self.pending);
            let previous = self.repaint.as_mut().filter(|p| {
                pending && p.land.width() == picture.land.width()
                    && p.key.rsplit_once('#').is_some_and(|(stage, _)| stage == at.key.as_str())
            });
            if let Some(view) = previous {
                // Keep the view key through a repaint, even if a pinch arrived while it was drawing.
                view.land.clone_from(&picture.land);
            } else {
                // A different stage or width needs the new picture's view key and row lengths.
                self.repaint = None;
                self.blocks.clear();
                for row in ground_rows(c.ram, width) {
                    self.blocks.extend_from_slice(row);
                }
                return;
            }
        }
        if !sampled || self.pending || self.blocks.is_empty() || !map.view().following() {
            return;
        }
        for (row, old) in ground_rows(c.ram, width).zip(self.blocks.chunks_exact_mut(width / 16 * 2)) {
            if row != &*old {
                old.copy_from_slice(row);
                self.changed = Some(c.frame);
            }
        }
        if self.changed.is_some_and(|frame| c.frame.saturating_sub(frame) >= 60) {
            self.repaint.get_or_insert_with(|| picture.clone());
            self.pending = true;
            self.changed = None;
            map.reset();
        }
    }
}

pub struct Pages {
    pub watched: Watched<Reader>,
    pub(crate) code_matches: bool,
    map: StageMap<Land>,
    terrain: Terrain,
    /// The menu's capitals, once read.
    look: Option<Look>,
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(ratio: f32, run: u32) -> Pages {
        let mut map = StageMap::new(Land::default(), ratio, run);
        map.words[0] = "Enter a stage.";
        Pages { watched: Watched::new(Reader), code_matches: false, map, terrain: Terrain::default(), look: None }
    }
}

impl Game for Pages {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[stagemap::STYLE], letters: [5.2, 6.4], look: &[] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if self.look.is_none() && c.frame % 8 == 0 {
            self.look = look::live(&Source { vram: &c.vdp.vram[..], cram: &c.vdp.cram, reg: &c.vdp.reg[..] });
        }
        self.map.after_frame(c);
        let sampled = self.watched.after_frame(c);
        if let Some(at) = self.watched.seen().and_then(|v| v.at.as_ref()) {
            self.terrain.refresh(c, &mut self.map, at, sampled);
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn added_now(&self, _key: &str) -> mdpages::Now {
        if self.code_matches { mdpages::Now::Unknown } else { mdpages::Now::Absent }
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        let at = seen.at.as_ref().filter(|at| self.map.picture(&at.key).is_some());
        let (Some(at), Some(picture)) = (at, self.terrain.repaint.as_ref()) else {
            return self.map.page(p, room, at, ());
        };
        // Use the stage map's existing view with the first picture's key and the refreshed tiles.
        p.el("div", &["stagemap"], |p| {
            p.grip(&["room"], Act::Do(()), move |pen| {
                let open = Open::At(pen.width / 1024.0);
                let target = Some([at.x as f32, at.y as f32]);
                let map = Map { follow: Follow::After(4.0), fold: Folding::Far, ..Map::new(&picture.key, &picture.land, target, open) };
                self.map.view().draw(pen, room.now, &map, |pen, to| {
                    to.frame(pen, [at.screen_x as f32, at.screen_y as f32, 320.0, 224.0], 1.5 * room.ratio, [255; 4]);
                    let Some(player) = to.target else { return };
                    let radius = 2.1 * room.unit;
                    let [x, y] = to.mark(player, radius);
                    pen.circle(x, y, radius + room.ratio / 2.0, 0.0, [0, 0, 0, 255]);
                    pen.circle(x, y, radius - room.ratio / 2.0, 0.0, [0xff, 0x4a, 0x3d, 255]);
                });
            });
        });
    }

    fn ask(&mut self, _ask: (), _kept: &mut Kept) -> Option<&'static str> {
        None
    }

    fn moved(&mut self, _ask: (), gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.terrain = Terrain::default();
        self.map.reset();
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}
