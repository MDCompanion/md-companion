// SPDX-License-Identifier: GPL-3.0-only
//! Sonic CD (Mega-CD, Europe): two pages for every act, and a wider picture in the first act of Palmtree Panic.

pub mod added;
mod hud;
mod look;
mod now;
mod pages;
#[cfg(test)]
mod paged;

use mdengine::game::{Game, Watches};
use mdengine::genesis::Mem;
use mdengine::renderer::{Image, Renderer};
use mdengine::vdp::Vdp;
use mdpages::ui::{Look, Page};
use mdpages::{Act, Console, Entry, Kept, Room, Style};
use shared::chunked::objects::is_loaded;
use shared::facts::{self, Table};
use shared::pages::{Follows, Pages, Row, Squares, THEME};
use shared::{Bytes, Module, View};
use std::any::Any;
use widescreen::{before, is_dark, plane_row, Asked, Layer, Machine, Margins, Picture, Round, Scene, Spot, Sprite, Wide};

/// MK-4407-00, PAL. Match the complete disc mark before selecting the module. Keep the disc's save id.
pub const DISC_MARK: &str = "AD3FE5AC82FF85EF62E394F1F433FE3F8B194750";

/// Use the guarded Palmtree Panic renderer when the player asks for a wider picture.
pub const WIDESCREEN: bool = true;

pub static MODULE: Module = Module {
    game: &facts::Game {
        id: "cd-4348fb51",
        title: "Sonic CD",
        six_button: false,
        speed_steps: false,
        tall_table: false,
        button_names: Table(&[("A", "Jump"), ("B", "Jump"), ("C", "Jump")]),
        touch_names: Table(&[]),
        right_stick: Table(&[]),
        title_buttons: &[],
        buttons_help: None,
        pad: Table(&[]),
        keys: Table(&[]),
        settings: Table(&[]),
        save: None,
        no_save: false,
        eeprom: None,
    },
    cartridges: &[],
    tweaks: &[],
    picture: || if WIDESCREEN { Box::new(DiscPicture::default()) } else { Box::new(Renderer::new()) },
    view: || Box::new(Nothing),
    pages: Some(&Pages {
        rows: &[HINTS, THEME],
        squares: Squares { left: false, top: false },
        open: |with| {
            let letters = with.disc.and_then(look::letters);
            with.show(Companion { letters, ..Companion::default() })
        },
        earlier: None,
    }),
    hands: None,
    slow_down: None,
    at_title: |_| None,
};

/// What the player is to do next, or where to go. Off until asked for.
const HINTS: Row = Row {
    name: "ending-hints",
    label: "Goal and next act hints",
    choices: &[("off", "Off"), ("on", "On")],
    normal: "off",
    hint: "Say what a Good Future and the good ending still ask of you, how the giant ring opens, and which act follows a special stage.",
};

/// The pages.
#[derive(Default)]
struct Companion {
    now: Option<now::Now>,
    /// Tenths of a second that a sign asks for in all.
    whole: i32,
    /// The player's choice for `HINTS`.
    hints: bool,
    changed: bool,
    /// The disc's letters, and the look once an act has shown its colours.
    letters: Option<look::Letters>,
    look: Option<Look>,
}

impl Follows for Companion {}

impl mdpages::Game for Companion {
    type Ask = ();

    const STYLE: Style = Style { sheets: &[pages::SHEET], letters: [5.0, 6.0], look: &[pages::LOOK] };

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        let rate = if c.vdp.lines_per_frame > 300 { 50 } else { 60 };
        let (now, whole) = (now::read(c.ram, rate), now::whole(rate));
        let hints = kept.is_on(HINTS.name, false);
        self.changed |= (now, whole, hints) != (self.now, self.whole, self.hints);
        (self.now, self.whole, self.hints) = (now, whole, hints);
        // The colours of an act, about twice a second until they were seen.
        if self.look.is_none() && c.frame % 32 == 0 && self.now.is_some_and(|now| matches!(now.what, now::What::Act(_))) {
            self.look = self.letters.as_ref().and_then(|letters| look::dressed(letters, &c.vdp.cram));
            self.changed |= self.look.is_some();
        }
    }

    // The next frame reads the memory of the state that was loaded.
    fn set_state(&mut self, _: &str, _: u64) {
        self.now = None;
        self.changed = true;
    }

    fn changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("travel", "Time travel"), Entry::new("progress", "Progress")]
    }

    fn page<'a>(&'a self, id: &str, _: Room<'a>, p: &mut Page<'a, Act<()>>) {
        if id == "progress" {
            pages::progress(p, self.now.as_ref(), self.hints);
        } else {
            pages::travel(p, self.now.as_ref(), self.whole, self.hints);
        }
    }

    fn ask(&mut self, _: (), _: &mut Kept) -> Option<&'static str> {
        None
    }
}

struct Nothing;

impl View for Nothing {
    type Seen = ();
    fn read(&mut self, _rom: &[u8], _ram: &[u8], _frame: u64) {}
}

/// One of the four scenes of the act. The disc has a file for each, loaded whole into Word RAM; the addresses below lie
/// in it. The routines are the same in all four, only moved, so together these addresses also tell which file is loaded.
struct Stage {
    /// Past, Present or Future, as the game counts them. The two Futures differ by their file.
    era: i32,
    /// The lowest place of the camera.
    bottom: i32,
    /// Where the two routines that look up a block name the table of the chunks.
    chunks: [i32; 2],
    /// Where the drawing of plane B names its list of bands, and that list's place. The Present has another way.
    bands: Option<[i32; 2]>,
    /// The pieces of a ring.
    ring: i32,
}

const PRESENT: i32 = 1;
const LAST_CAMERA_X: i32 = 0x2897;

static STAGES: [Stage; 4] = [
    Stage { era: PRESENT, bottom: 0x710, chunks: [0x3372, 0x33b8], bands: None, ring: 0xa108 },
    Stage { era: 0, bottom: 0x310, chunks: [0x31d0, 0x3216], bands: Some([0x2fc4, 0x3394]), ring: 0x9f60 },
    // Good Future, Bad Future
    Stage { era: 2, bottom: 0x310, chunks: [0x312a, 0x3170], bands: Some([0x2f20, 0x32e8]), ring: 0x9e48 },
    Stage { era: 2, bottom: 0x310, chunks: [0x3140, 0x3186], bands: Some([0x2f36, 0x32fe]), ring: 0x9e3a },
];

const CHUNKS: i32 = 0x10000;
const WORD_RAM: u32 = 0x200000;

/// Plane B in rows of 16 pixels: 0 for one that is drawn whole, 512 pixels long, else 2, 4 or 6 for the camera whose
/// surroundings are drawn, 352 pixels long.
type Bands = [u8; 32];

impl Stage {
    /// The scene that is loaded, if it is one of these and of the era the game is in.
    fn loaded(ram: &[u8], words: &[u8]) -> Option<&'static Stage> {
        let names = |at: i32, to: i32| words.u32(at) == WORD_RAM + to as u32;
        STAGES.iter().find(|s| {
            s.era == ram.u8(0x152e) && s.chunks.iter().all(|&at| names(at, CHUNKS)) && s.bands.is_none_or(|[at, to]| names(at, to))
        })
    }

    /// The running game's own list. Its first entry is for the row above the plane.
    fn bands(&self, words: &[u8]) -> Option<Bands> {
        let [_, list] = self.bands?;
        let from = list as usize + 1;
        let bands: Bands = words.get(from..from + 32)?.try_into().ok()?;
        bands.iter().all(|&band| matches!(band, 0 | 2 | 4 | 6)).then_some(bands)
    }
}

/// The copy of the camera that a band follows.
fn camera(band: u8) -> i32 {
    0x192e + (i32::from(band) / 2 - 1) * 8
}

/// The console repeats a band's scroll every 1024 pixels. The column of the map nearest to its camera, both in cells.
fn near(x: i32, camera: i32) -> i32 {
    x + ((camera - x + 64) & !127)
}

// Sonic Retro's scddisasm, Main CPU Variables, Level/Main and Palmtree Panic/Scroll (Act 1 Present).
// The camera copies are the ones used to update the planes during blanking.
fn steady(m: &Machine, stage: &Stage) -> bool {
    let (ram, v) = (m.ram, m.vdp);
    ram.u8(0x1957) == 1 // level started
        && ram.u16(0x1506) == 0 // zone and act
        && ram.u16(0x1502) == 0 // no restart
        && ram.u8(0x152e) == stage.era && ram.u8(0x1521) == 0 // no warp
        && ram.u16(0x1926) <= LAST_CAMERA_X && ram.u16(0x192a) <= stage.bottom
        // An act runs, and no demo.
        && (stage.era == PRESENT || ram.u32(0xfd08) == WORD_RAM + 0x112 && ram.u16(0x1580) == 0)
        && v.h40() && v.picture_lines == 224 && v.reg[12] & 6 == 0
        && v.reg[2] & 0x38 == 0x30 && v.reg[4] & 7 == 7
        && v.reg[5] == 0x7c && v.reg[11] & 7 == 3 && v.reg[16] == 1
        && !is_dark(v)
}

// Machine exposes the BIOS in its ROM slot. The chunk definitions are instead in the CD's Word RAM.
// Read the current tables once per displayed frame, with no bus reads or writes.
#[derive(Default)]
struct DiscPicture(Wide<Palmtree>);

impl Picture for DiscPicture {
    fn ask(&mut self, asked: Asked) {
        self.0.ask(asked);
        self.0.scene.wanted = asked.width > 320;
    }

    fn spot(&self, x: i32, y: i32) -> Spot {
        self.0.spot(x, y)
    }
}

impl Game for DiscPicture {
    fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        let wanted = self.0.scene.wanted;
        self.0.power_on(mem, watches);
        self.0.scene.wanted = wanted;
    }

    fn before_frame(&mut self, vdp: &mut Vdp, mem: &Mem) {
        let scene = &mut self.0.scene;
        scene.stage = None;
        scene.chunks.clear();
        scene.rings.clear();
        if scene.wanted {
            if let Some(cd) = mem.addon().and_then(|a| (a as &dyn Any).downcast_ref::<mdcd::Cd>()) {
                scene.load(&Machine::new(mem, vdp), cd.unit.word.as_slice());
            }
        }
        self.0.before_frame(vdp, mem);
    }

    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        self.0.render_line(vdp, mem, y);
    }

    fn image(&self) -> Image<'_> {
        self.0.image()
    }
}

#[derive(Default)]
struct Palmtree {
    wanted: bool,
    /// None where the console's picture is shown.
    stage: Option<&'static Stage>,
    /// None in the Present.
    bands: Option<Bands>,
    chunks: Vec<u8>,
    rings: Vec<Sprite>,
}

impl Palmtree {
    fn load(&mut self, m: &Machine, words: &[u8]) {
        let Some(stage) = Stage::loaded(m.ram, words).filter(|s| steady(m, s)) else { return };
        let bands = stage.bands(words);
        let Some(table) = words.get(CHUNKS as usize..0x20000).filter(|_| bands.is_some() == stage.bands.is_some()) else { return };
        self.stage = Some(stage);
        self.bands = bands;
        self.chunks.extend_from_slice(table);
        // The object records still describe the sprite list about to be uploaded.
        self.rings.extend((0xd800..0xf000).step_by(0x40).filter_map(|at| ring(m.ram, words, at, stage.ring)));
    }
}

impl Scene for Palmtree {
    fn before_frame(&mut self, m: &Machine, round: &mut Round) -> Option<Margins> {
        self.stage?;
        let ram = m.ram;
        let x = ram.u16(0x1926);
        round.layers = [Layer::at(x, ram.u16(0x192a)), Layer::at(ram.u16(0x1936), ram.u16(0x1932))];
        // Allow at most one extra strip ahead.
        let extra = (round.asked.width - 320).clamp(0, 80);
        let mut left = before(320, extra, LAST_CAMERA_X + 320, x);
        // The background's cameras are slower. Nothing lies before the map's first column, so they must have come as far as
        // the margin reaches, with the 4 pixels that they may still move back before this picture.
        for &band in self.bands.iter().flatten().filter(|&&band| band != 0) {
            left = left.min((ram.u16(camera(band)) - 4).max(0));
        }
        Some(Margins { left, right: extra - left, ..Default::default() })
    }

    fn ready(&mut self, m: &Machine, round: &mut Round) -> bool {
        round.extras.clear();
        if !self.stage.is_some_and(|stage| steady(m, stage)) {
            return false;
        }
        // Blanking has now latched the camera and uploaded the sprites and their tiles.
        hud::move_display(m, round);
        let (x, y) = (m.ram.u16(0x1926), m.ram.u16(0x192a));
        let margins = round.margins;
        for mut s in self.rings.iter().copied() {
            s.x -= x;
            s.y = ((s.y - y + 1024) & 2047) - 1024;
            // The game culls rings before scrolling. A skipped ring can now straddle the
            // edge, so keep its visible part. The renderer clips extras to the margins.
            let end = s.x + s.width();
            let left = margins.left > 0 && s.x < 0 && end > -margins.left;
            let right = margins.right > 0 && end > 320 && s.x < 320 + margins.right;
            if (left || right) && s.y < 224 && s.y + s.height() > 0 && is_loaded(m, &s) {
                round.extras.push(s);
            }
        }
        true
    }

    fn lines(&self, _m: &Machine) -> Option<u64> {
        // The renderer already keys each line by its foreground scroll.
        Some(1)
    }

    fn line(&mut self, _m: &Machine, round: &Round, _y: i32, line: &mut widescreen::Line) {
        // The camera can move after the margins were chosen. Clip only the excess outside the act.
        let x = round.at[0].x;
        let left = (round.margins.left - x).clamp(0, round.margins.left);
        let right = (round.margins.right + x - LAST_CAMERA_X).clamp(0, round.margins.right);
        let end = line.dots.len() - right as usize;
        line.dots[..left as usize].fill(widescreen::BLACK);
        line.dots[end..].fill(widescreen::BLACK);
    }

    fn cells(&mut self, m: &Machine, _round: &Round, layer: usize, x: i32, y: i32, row: &mut [i32]) {
        if let (1, Some(bands)) = (layer, &self.bands) {
            let band = bands[(y >> 1 & 31) as usize];
            if band == 0 {
                return plane_row(m.vdp, layer, x, y, row);
            }
            for (col, cell) in (near(x, m.ram.u16(camera(band)) >> 3)..).zip(row) {
                if col >= 0 {
                    *cell = tile(m.ram, &self.chunks, layer, col, y);
                }
            }
            return;
        }
        // The clouds, water and static ridges have complete 512-pixel rows. The two moving
        // mountain bands only have a 352-pixel strip, so use the actual map there as on plane A.
        let line = (y * 8) & 2047;
        if layer == 1 && !(1120..1280).contains(&line) && !(1728..1888).contains(&line) {
            plane_row(m.vdp, layer, x, y, row);
            return;
        }
        for (col, cell) in (x..).zip(row) {
            if col >= 0 {
                *cell = tile(m.ram, &self.chunks, layer, col, y);
            }
        }
    }
}

// In the Present $209DBE and $209E78. Only uncollected, stationary rings omitted by the
// sprite builder. Once the game sets bit 7, leave the whole piece to its sprite list.
fn ring(ram: &[u8], words: &[u8], at: i32, map: i32) -> Option<Sprite> {
    if ram.u8(at) != 0x10 || ram.u8(at + 1) != 4 || ram.u8(at + 0x24) != 2 || ram.u8(at + 0x20) != 0x47
        || ram.u32(at + 4) != WORD_RAM + map as u32 || ram.u16(at + 2) != 0xa7ae
    {
        return None;
    }
    // The four spinning frames each have a single five-byte piece in CD Word RAM.
    let frame = ram.u8(at + 0x1a);
    let piece = map + words.s16(map + frame * 2);
    if frame >= 4 || piece != map + 0x12 + frame * 6 || words.u8(piece) != 1 {
        return None;
    }
    Some(Sprite {
        x: ram.u16(at + 8) + words.u8(piece + 5) as i8 as i32,
        y: ram.u16(at + 12) + words.u8(piece + 1) as i8 as i32,
        size: words.u8(piece + 2),
        attr: (ram.u16(at + 2) + words.u16(piece + 3)) & 0xffff,
        bank: false,
    })
}

// Level/Block Draw. A 256-pixel chunk holds 16 by 16 blocks. A flip swaps the two cells and flips each.
fn tile(ram: &[u8], chunks: &[u8], layer: usize, x: i32, y: i32) -> i32 {
    let layout = 0xa000 + ((y >> 5) & 7) * 128 + layer as i32 * 64;
    let number = ram.u8(layout + ((x >> 5) & 63)) & 0x7f;
    if number == 0 {
        return 0;
    }
    let block = chunks.u16((number - 1) * 512 + ((y >> 1) & 15) * 32 + ((x >> 1) & 15) * 2);
    let dx = (x ^ (block >> 11)) & 1;
    let dy = (y ^ (block >> 12)) & 1;
    ram.u16(0x2000 + (block & 0x3ff) * 8 + dy * 4 + dx * 2) ^ (block & 0x1800)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_ring_yields_to_the_game_and_stays_gone_after_collection() {
        let mut slot = [0u8; 64];
        slot[0] = 0x10;
        slot[1] = 4;
        slot[2..4].copy_from_slice(&0xa7aeu16.to_be_bytes());
        slot[4..8].copy_from_slice(&0x20a108u32.to_be_bytes());
        slot[8..10].copy_from_slice(&367u16.to_be_bytes());
        slot[0x1a] = 1;
        slot[0x20] = 0x47;
        slot[0x24] = 2;
        let mut words = vec![0u8; 0xa126];
        words[0xa10b] = 0x18;
        words[0xa120] = 1;
        words[0xa125] = (-7i8) as u8;
        assert_eq!(ring(&slot, &words, 0, 0xa108).unwrap().x, 360);
        slot[1] |= 0x80;
        assert!(ring(&slot, &words, 0, 0xa108).is_none());
        slot[1] = 4;
        slot[0x24] = 4;
        assert!(ring(&slot, &words, 0, 0xa108).is_none());
    }

    /// Word RAM as a scene's file leaves it, as far as `Stage` looks.
    fn file(stage: &Stage) -> Vec<u8> {
        let mut words = vec![0u8; 0x40000];
        let mut name = |at: i32, to: i32| words[at as usize..at as usize + 4].copy_from_slice(&(WORD_RAM + to as u32).to_be_bytes());
        stage.chunks.iter().for_each(|&at| name(at, CHUNKS));
        stage.bands.iter().for_each(|&[at, to]| name(at, to));
        words
    }

    #[test]
    fn a_scene_counts_only_with_its_own_file_and_era() {
        let mut ram = vec![0u8; 65536];
        for stage in &STAGES {
            let words = file(stage);
            for era in [0, 1, 2, 0x80, 0x82] {
                ram[0x152e] = era;
                let found = Stage::loaded(&ram, &words).map(|s| s.ring);
                assert_eq!(found, (stage.era == i32::from(era)).then_some(stage.ring));
            }
        }
        // While the disc loads the next file.
        ram[0x152e] = 0;
        assert!(Stage::loaded(&ram, &vec![0; 0x40000]).is_none());
        // A list that is not one of bands.
        let mut words = file(&STAGES[1]);
        assert!(STAGES[1].bands(&words).is_some());
        words[0x3394 + 9] = 3;
        assert!(STAGES[1].bands(&words).is_none());
    }

    #[test]
    fn a_band_is_read_beside_its_own_camera() {
        assert_eq!([2, 4, 6].map(camera), [0x192e, 0x1936, 0x193e]);
        // The camera at column 150, and the margin's first column ten before it: what the scroll says lies 128 columns off.
        assert_eq!([12, 140, 268].map(|x| near(x, 150)), [140; 3]);
        assert_eq!(near(190, 150), 190);
    }

    #[test]
    fn palmtree_block_flips_swap_cells_and_reverse_their_art() {
        let mut ram = vec![0; 65536];
        ram[0xa040] = 1;
        ram[0x200e..0x2010].copy_from_slice(&42u16.to_be_bytes());
        let chunk = 0x1801u16.to_be_bytes();
        assert_eq!(tile(&ram, &chunk, 1, 0, 0), 42 | 0x1800);
        assert_eq!(tile(&ram, &chunk, 0, 0, 0), 0);
    }
}
