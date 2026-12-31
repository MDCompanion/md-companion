// SPDX-License-Identifier: GPL-3.0-only
//! The second screen of The Revenge of Shinobi: the ground of the whole stage in the game's own tiles, the player's place,
//! and the doors of the last maze with, on asking, where each comes out.

use crate::boxes::{self, Preview};
use crate::look;
use crate::pieces::same_code;
use crate::plan::Layer;
use crate::wideview::DOING;
use mdpages::artmap::{Builder, Facts, Pace, Picture};
use mdpages::map::{At, Follow, Folding, Map, MapView, Open};
use mdpages::ui::{when, Colour, Gesture, Look, Page, Pen};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::watched::Watched;
use shared::{serde_json, Bytes, View};

const STAGE: i32 = 0xff20;
const PLAYER_X: i32 = 0xc010;
const PLAYER_Y: i32 = 0xc014;
const CAMERA_X: i32 = 0xe090;
const CAMERA_Y: i32 = 0xe0b0;
/// The stage with the doors, counted from 0, and their table: nine words a door, four doors a room.
const MAZE: i32 = 22;
const DOORS: i32 = 0x3bb26;
const ROOMS: i32 = 8;
/// The room that ends the stage: it has no door, and one door leads to it.
const LAST_ROOM: i32 = 8;

/// A door of the last maze, 48 pixels wide and 64 high.
#[derive(Clone, Copy)]
pub struct Door {
    /// Its top left corner, in pixels of the stage.
    pub x: i32,
    pub y: i32,
    /// Where the player comes out.
    pub to_x: i32,
    pub to_y: i32,
    /// Counts the doors of its room, from 0.
    pub nth: usize,
    /// The door to the end of the stage.
    pub out: bool,
}
say::fields!(Door { x, y, to_x, to_y, nth, out });

fn doors(rom: &[u8]) -> Vec<Door> {
    (0..ROOMS * 4)
        .filter_map(|i| {
            let at = DOORS + i * 18;
            let room = rom.u16(at + 4);
            let door = Door {
                x: rom.u16(at),
                y: rom.u16(at + 2),
                to_x: rom.u16(at + 6),
                to_y: rom.u16(at + 8),
                nth: (i & 3) as usize,
                out: room == LAST_ROOM,
            };
            (room <= LAST_ROOM).then_some(door)
        })
        .collect()
}

#[derive(Clone, Copy)]
pub struct Place {
    /// Counted from 0: three to a district.
    pub stage: i32,
    pub x: i32,
    pub y: i32,
    pub screen_x: i32,
    pub screen_y: i32,
}
say::fields!(Place { stage, x, y, screen_x, screen_y });

pub struct Seen {
    pub at: Option<Place>,
    pub doors: Vec<Door>,
}
say::fields!(Seen { at, doors });

#[derive(Default)]
pub struct Reader;

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        let at = (ram.u16(DOING) == 2).then(|| Place {
            stage: ram.u16(STAGE),
            x: ram.s16(PLAYER_X),
            y: ram.s16(PLAYER_Y),
            screen_x: ram.s16(CAMERA_X),
            screen_y: ram.s16(CAMERA_Y),
        });
        let maze = at.is_some_and(|a| a.stage == MAZE) && same_code(rom);
        Seen { at, doors: if maze { doors(rom) } else { Vec::new() } }
    }
}

/// The ground alone: what is behind it moves at a speed of its own.
#[derive(Default)]
struct Ground {
    layer: Layer,
}

impl Facts for Ground {
    fn key(&mut self, c: &Console) -> String {
        format!("stage {}", c.ram.u16(STAGE))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        self.layer = Layer::read(c.ram, 0);
        (self.layer.width > 0 && self.layer.height > 0).then(|| [self.layer.width as usize * 8, self.layer.height as usize * 8])
    }

    fn in_play(&mut self, c: &Console) -> bool {
        same_code(c.rom) && c.ram.u16(DOING) == 2 && c.vdp.reg[1] & 0x40 != 0 && c.ram.u16(STAGE) < 24
    }

    fn cell(&self, c: &Console, _layer: usize, x: i32, y: i32) -> u16 {
        self.layer.entry(c.ram, x, y) as u16
    }
}

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Where the doors lead.
    Lead,
    Boxes,
}

/// Name in `Kept`: whether the player asked where the doors lead.
const LEAD: &str = "doors-lead";

pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(bytes) = record(LEAD) {
        let on = bytes.first() == Some(&1) || serde_json::from_slice::<bool>(&bytes).unwrap_or(false);
        kept.fill(LEAD, if on { "on" } else { "off" });
    }
}

const STYLE: &str = "
.rs { display: flex; flex-direction: column; width: 100%; height: 100%; font-size: calc(var(--mm) * 5.4); line-height: 1.15; color: #ffffff; }
.rs .doors { flex: none; height: calc(var(--mm) * 15); box-sizing: border-box; display: flex; align-items: center; gap: calc(var(--mm) * 4); padding: calc(var(--mm) * 1) calc(var(--mm) * 1.5); white-space: nowrap; }
.rs .key { flex: none; display: flex; flex-wrap: wrap; gap: 0 0.5em; justify-content: center; align-items: center; min-height: calc(var(--mm) * 7); padding: calc(var(--mm) * 0.4) calc(var(--mm) * 1.5); font-size: calc(var(--mm) * 5); }
.rs .key .original { color: #ffffff; white-space: nowrap; }
.rs button { height: calc(var(--mm) * 13); padding: 0 calc(var(--mm) * 5); font-weight: bold; color: #ffffff; background: #7a1f1a; border: 2px solid #ffb9a8; border-radius: calc(var(--mm) * 2); }
.rs button.on { background: #1c4a2c; border-color: #5dff8a; }
.rs b { color: #5dff8a; }
.rs .room { flex: 1; min-height: 0; }
.rs .wait { padding: 1em; }
";

/// The game's letters are wide: the row under the map may take two lines.
const LOOK: &str = "
.look .rs .doors { white-space: normal; }
.look .rs .doors b { flex: 1 1 0; min-width: 0; font-weight: normal; }
.look .rs .key { font-size: var(--gs-body); }
.look .rs .key .original { color: var(--gs-text); }
.look .rs button { font-weight: normal; padding: 0 calc(var(--mm) * 3); }
";

/// Pixels of the stage across the page to begin with: about twice what the wide picture shows.
const ACROSS: f32 = 1024.0;
/// Seconds until the map goes back to the player.
const HOLD: f64 = 4.0;
/// The map's own letters, in layout units: Size 4 on the handheld's second screen.
const LETTER: f32 = 5.2;
/// A door on the map, until the player asks where they lead, and the way out.
const WHITE: Colour = [255; 4];
const OUT: Colour = [0x5d, 0xff, 0x8a, 255];
/// The doors of one room are told apart by these.
const LINES: [Colour; 4] = [[0xff, 0xe2, 0x5b, 255], [0x6f, 0xe0, 0xff, 255], [0xff, 0x9a, 0xde, 255], [0xff, 0xa0, 0x4d, 255]];
const PLAYER: Colour = [0xff, 0x4a, 0x3d, 255];
const BLACK: Colour = [0, 0, 0, 255];

fn colour(d: &Door, lead: bool) -> Colour {
    match (lead, d.out) {
        (false, _) => WHITE,
        (true, true) => OUT,
        (true, false) => LINES[d.nth & 3],
    }
}

fn dot(pen: &mut Pen, to: &At, at: [i32; 2], radius: f32, fill: Colour, ratio: f32) {
    let [x, y] = to.mark(at.map(|v| v as f32), radius);
    pen.circle(x, y, radius + ratio / 2.0, 0.0, BLACK);
    pen.circle(x, y, radius - ratio / 2.0, 0.0, fill);
}

fn label_boxes(pen: &mut Pen, to: &At, letter: f32, player: [f32; 2], boxes: &[Preview]) {
    if boxes.is_empty() {
        return;
    }
    let [px, py] = to.mark(player, letter * 0.4);
    let mut used = vec![[px - letter * 0.5, py - letter * 0.5, px + letter * 0.5, py + letter * 0.5]];
    for item in boxes {
        let [x, y] = to.to(item.at);
        if !to.inside([x, y]) {
            continue;
        }
        let ink = if item.label == "Trap" { LINES[3] } else { LINES[0] };
        let (pad, h) = (letter * 0.22, letter * 1.35);
        let w = pen.width_of(item.label, letter) + 2.0 * pad;
        let left = (x - w / 2.0).min(pen.width - w).max(0.0);
        // Keep each label tied to its own pin. If the picture is crowded, leave room to zoom in.
        for top in [y - h - letter * 0.5, y + letter * 0.5] {
            if top < 0.0 || top + h > pen.height || w > pen.width
                || used.iter().any(|&[l, t, r, b]| left < r && left + w > l && top < b && top + h > t)
            {
                continue;
            }
            used.push([left, top, left + w, top + h]);
            pen.line([x, y], [x, top + h / 2.0], pad * 0.55, ink);
            pen.circle(x, y, pad, 0.0, BLACK);
            pen.circle(x, y, pad * 0.75, 0.0, ink);
            pen.fill(left, top, w, h, BLACK);
            pen.text(item.label, left + pad, top + letter, letter, ink);
            break;
        }
    }
}

/// The console's 320 x 224 playfield clipped to the stage's own bounds; none when off the map.
/// Live widescreen coverage is not proved on the page's own frame, so the box stays on the console view.
fn original_view(at: Place, size: [usize; 2]) -> Option<[f32; 4]> {
    let (stage_w, stage_h) = (size[0].min(i32::MAX as usize) as i32, size[1].min(i32::MAX as usize) as i32);
    let left = at.screen_x.max(0);
    let top = at.screen_y.max(0);
    let right = (at.screen_x + 320).min(stage_w);
    let bottom = (at.screen_y + 224).min(stage_h);
    (right > left && bottom > top).then_some([left as f32, top as f32, (right - left) as f32, (bottom - top) as f32])
}

fn marks(pen: &mut Pen, to: &At, room: &Room, at: Place, original: Option<[f32; 4]>, doors: &[Door], lead: bool, boxes: &[Preview]) {
    let ratio = room.ratio;
    let letter = match LETTER * room.unit {
        // The game's own letters in whole multiples of their pixels, ten to their size.
        size if room.look.is_some() => (size / 10.0).floor().max(1.0) * 10.0,
        size => size,
    };
    // The doors the player sees on the console's picture.
    let seen = |d: &Door| {
        lead && d.x + 48 > at.screen_x && d.x < at.screen_x + 320 && d.y + 64 > at.screen_y && d.y < at.screen_y + 224
    };
    for d in doors {
        let thick = if seen(d) || (lead && d.out) { 2.5 } else { 1.5 };
        to.frame(pen, [d.x as f32, d.y as f32, 48.0, 64.0], thick * ratio, colour(d, lead));
    }
    // The player's feet are at their place; a door's arrival is counted the same way.
    let player = [at.x, at.y - 24];
    let mut focus = None;
    let mut overlap = false;
    for d in doors.iter().filter(|d| seen(d)) {
        let from = to.to([(d.x + 24) as f32, (d.y + 32) as f32]);
        let arrival = [d.to_x, d.to_y - 24];
        let end = to.to(arrival.map(|v| v as f32));
        let ink = colour(d, true);
        pen.line(from, end, 2.5 * ratio, ink);
        dot(pen, to, arrival, 5.0 * ratio, ink, ratio);
        if (d.x..d.x + 48).contains(&player[0]) && (d.y..d.y + 64).contains(&player[1]) {
            overlap = focus.is_some();
            focus = Some((from, end, arrival, ink));
        }
    }
    // Trace over crossings only when the red dot sits in exactly one visible doorway.
    if let Some((from, end, arrival, ink)) = focus.filter(|_| !overlap) {
        pen.line(from, end, 6.0 * ratio, BLACK);
        pen.line(from, end, 4.0 * ratio, ink);
        dot(pen, to, arrival, 7.0 * ratio, ink, ratio);
    }
    // Numbers where they would not run together.
    if lead && 96.0 * to.scale[0] >= 1.3 * letter {
        for (n, d) in doors.iter().enumerate() {
            let text = (n + 1).to_string();
            for place in [[d.x + 24, d.y + 32], [d.to_x, d.to_y - 24]] {
                let [x, y] = to.to(place.map(|v| v as f32));
                let (left, base) = (x - pen.width_of(&text, letter) / 2.0, y + letter * 0.35);
                for [dx, dy] in [[-2.0, 0.0], [2.0, 0.0], [0.0, -2.0], [0.0, 2.0]] {
                    pen.text(&text, left + dx * ratio, base + dy * ratio, letter, BLACK);
                }
                pen.text(&text, left, base, letter, colour(d, true));
            }
        }
    }
    if let Some(frame) = original {
        to.frame(pen, frame, 1.5 * ratio, WHITE);
    }
    label_boxes(pen, to, letter, player.map(|v| v as f32), boxes);
    // Smaller among the doors of the maze.
    let radius = if doors.is_empty() { letter * 0.4 } else { 6.0 * ratio };
    dot(pen, to, player, radius, PLAYER, ratio);
}

pub struct Pages {
    pub watched: Watched<Reader>,
    builder: Builder<Ground>,
    view: MapView,
    lead: bool,
    steam: bool,
    /// Whether the code that the map and the doors are read from is there.
    known: bool,
    show_boxes: bool,
    boxes: Vec<Preview>,
    look: Option<Look>,
}

type P<'a> = Page<'a, Act<Ask>>;

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(rom: &[u8], kept: &Kept, ratio: f32, run: u32) -> Pages {
        Pages {
            watched: Watched::new(Reader),
            builder: Builder::new(Ground::default(), Pace::default(), run),
            view: MapView::new(ratio),
            lead: kept.is_on(LEAD, false),
            steam: boxes::steam(rom),
            known: same_code(rom),
            show_boxes: false,
            boxes: Vec::new(),
            look: None,
        }
    }

    /// The game's look from its cartridge, so that already the first words wear it.
    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        self.look = look::from_rom(rom);
        self
    }

    fn map<'a>(&'a self, p: &mut P<'a>, seen: &'a Seen, at: Place, picture: &'a Picture, room: Room<'a>) {
        let maze = !seen.doors.is_empty();
        let lead = self.lead;
        let boxes = &self.boxes;
        let original = original_view(at, [picture.land.width(), picture.land.height()]);
        p.grip(&["room"], Act::Do(Ask::Map), move |pen| {
            // The maze is shown whole, a long, low stage whole in rows, any other round the player.
            let open = if maze { Open::Fit } else { Open::At(pen.width / ACROSS) };
            let target = Some([at.x as f32, at.y as f32]);
            let map = Map { follow: Follow::After(HOLD), fold: Folding::Far, ..Map::new(&picture.key, &picture.land, target, open) };
            self.view.draw(pen, room.now, &map, |pen, to| marks(pen, to, &room, at, original, &seen.doors, lead, boxes));
        });
        if original.is_some() {
            p.el("div", &["key"], |p| {
                p.say("span", &["original"], "□ Original view");
            });
        }
        if maze {
            p.el("div", &["doors"], |p| {
                p.button(&[when(lead, "on")], Act::Do(Ask::Lead), |p| {
                    p.text(if lead { "Hide where doors lead" } else { "Show where doors lead" });
                });
                if lead {
                    p.say("b", &[], "Green: the way out");
                }
            });
        } else if self.steam && at.stage != MAZE {
            p.el("div", &["doors"], |p| {
                p.button(&[when(self.show_boxes, "on")], Act::Do(Ask::Boxes), |p| {
                    p.text(if self.show_boxes { "Hide box contents" } else { "Show nearby box contents" });
                });
            });
        }
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[LOOK] };

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.watched.after_frame(c);
        self.builder.after_frame(c);
        // The map's usual four-frame sample could leave a reward behind after the hit.
        self.boxes.clear();
        if self.show_boxes {
            let stage = c.ram.u16(STAGE);
            let same_stage = self.watched.seen().and_then(|s| s.at).is_some_and(|a| a.stage == stage);
            if same_stage && stage != MAZE && self.builder.facts.in_play(c) && !self.builder.facts.dark(c) {
                boxes::read(c.rom, c.ram, stage, &mut self.boxes);
            }
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            _ if !self.known => Now::Absent,
            "boxes" if !self.steam => Now::Absent,
            "boxes" => chosen(self.show_boxes),
            "lead" => chosen(self.lead),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let seen = self.watched.seen();
        p.el("div", &["rs"], |p| {
            let Some((seen, at)) = seen.and_then(|seen| Some((seen, seen.at?))) else {
                return p.say("div", &["wait"], "Enter a stage.");
            };
            let key = format!("stage {}#", at.stage);
            let Some(picture) = self.builder.picture().filter(|picture| picture.key.starts_with(&key)) else {
                return p.say("div", &["wait"], "Drawing the stage");
            };
            self.map(p, seen, at, picture, room);
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Lead {
            self.lead = !self.lead;
            kept.turn(LEAD, self.lead);
        } else if ask == Ask::Boxes && self.steam {
            self.show_boxes = !self.show_boxes;
            self.boxes.clear();
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.view.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.builder.reset();
        self.boxes.clear();
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdengine::vdp::Vdp;
    use mdpages::ui::{Land, List, Screen, Ui, ROUND};
    use mdpages::Surface;
    use shared::pages::PictureShown;
    use std::sync::Arc;

    const SCREEN: Screen = Screen { width: 1024.0, height: 1050.0, unit: 8.0, ratio: 2.0 };

    fn write_u16(ram: &mut [u8], at: i32, value: u16) {
        let at = at as usize;
        ram[at..at + 2].copy_from_slice(&value.to_be_bytes());
    }

    fn place(stage: i32, x: i32, y: i32, screen_x: i32, screen_y: i32) -> Place {
        Place { stage, x, y, screen_x, screen_y }
    }

    fn picture(stage: i32, width: usize, height: usize) -> Picture {
        let land = Land::new(width / 8, vec![0; (width / 8) * (height / 8)], vec![[16, 16, 16, 255]; 64]).unwrap();
        Picture { key: format!("stage {stage}#0"), land: Arc::new(land) }
    }

    fn white_frames(list: &List) -> Vec<[f32; 4]> {
        list.shapes
            .iter()
            .filter(|s| s.kind == ROUND && s.round == 0.0 && s.thick > 0.0 && s.colour == WHITE)
            .map(|s| s.to)
            .collect()
    }

    fn render_map(pages: &Pages, seen: &Seen, at: Place, made: &Picture, screen: Screen) -> (String, Vec<[f32; 4]>) {
        let mut ui = Ui::<Act<Ask>>::new(
            screen,
            None,
            Pages::STYLE.sheets,
            (Pages::STYLE.letters[0], Pages::STYLE.letters[1], ""),
        )
        .unwrap();
        let room = Room::plain(screen, 1.0);
        ui.show(|p| p.el("div", &["rs"], |p| pages.map(p, seen, at, made, room)));
        assert!(ui.faults().is_empty(), "{:?}", ui.faults());
        (ui.said(), white_frames(ui.list()))
    }

    #[test]
    fn original_view_clips_to_stage_edges_and_narrow_rooms() {
        assert_eq!(original_view(place(0, 960, 160, 800, 16), [4096, 256]), Some([800.0, 16.0, 320.0, 224.0]));
        assert_eq!(original_view(place(0, 160, 160, 0, 0), [4096, 256]), Some([0.0, 0.0, 320.0, 224.0]));
        assert_eq!(original_view(place(0, 3900, 160, 3776, 32), [4096, 256]), Some([3776.0, 32.0, 320.0, 224.0]));
        // Never extend into black space past either edge or in a narrow room.
        assert_eq!(original_view(place(0, 100, 120, -24, 0), [4096, 256]), Some([0.0, 0.0, 296.0, 224.0]));
        assert_eq!(original_view(place(0, 4000, 120, 3900, 0), [4096, 256]), Some([3900.0, 0.0, 196.0, 224.0]));
        assert_eq!(original_view(place(0, 128, 120, -32, 0), [256, 224]), Some([0.0, 0.0, 256.0, 224.0]));
        assert_eq!(original_view(place(0, 5100, 120, 5000, 0), [4096, 256]), None);
        assert_eq!(original_view(place(0, 0, 0, 0, 0), [0, 0]), None);
    }

    #[test]
    fn map_labels_original_view_and_ignores_wide_stale_or_masked_picture_shown() {
        let mut kept = Kept::default();
        let wide = PictureShown { left: 80, top: 0, width: 480, height: 224, aspect: 1.0 };
        kept.set("picture", &wide.write());
        let mut pages = Pages::new(&[], &kept, SCREEN.ratio, 1);

        let mut ram = vec![0u8; 0x10000];
        write_u16(&mut ram, DOING, 2);
        write_u16(&mut ram, STAGE, 0);
        write_u16(&mut ram, PLAYER_X, 360);
        write_u16(&mut ram, PLAYER_Y, 160);
        write_u16(&mut ram, CAMERA_X, 200);
        write_u16(&mut ram, CAMERA_Y, 64);
        // Dark/unmatched VDP with wide PictureShown still in Kept (masked black sides).
        let vdp = Vdp::new(false);
        let console = Console { rom: &[], ram: &ram, more: &[], vdp: &vdp, battery: &[], frame: 3 };
        pages.after_frame(&console, &mut kept);

        // Stale torn previous-frame PictureShown also must not widen the box.
        let stale = PictureShown { left: 80, top: 0, width: 640, height: 224, aspect: 1.0 };
        kept.set("picture", &stale.write());
        let console2 = Console { rom: &[], ram: &ram, more: &[], vdp: &vdp, battery: &[], frame: 7 };
        pages.after_frame(&console2, &mut kept);

        let made = picture(0, 1024, 512);
        let sampled = pages.watched.seen().unwrap();
        let at = sampled.at.unwrap();
        let (said, before) = render_map(&pages, sampled, at, &made, SCREEN);
        assert_eq!(said.matches("□ Original view").count(), 1, "{said}");
        assert_eq!(before.len(), 1);
        assert!((before[0][2] - 320.0).abs() <= 1.0 && (before[0][3] - 224.0).abs() <= 1.0, "{before:?}");

        // Camera movement shifts the box without widening it.
        let moved = place(0, 520, 160, 360, 64);
        let (_, after) = render_map(&pages, sampled, moved, &made, SCREEN);
        assert_eq!(after.len(), 1);
        assert!((after[0][0] - before[0][0] - 160.0).abs() <= 1.0, "{before:?} {after:?}");
        assert!((after[0][2] - 320.0).abs() <= 1.0);

        // Edge clipping keeps the frame inside the stage, and off-stage hides frame and label.
        let edge = place(0, 960, 160, 800, 64);
        let (_, clipped) = render_map(&pages, sampled, edge, &made, SCREEN);
        assert_eq!(clipped.len(), 1);
        assert!((clipped[0][2] - 224.0).abs() <= 1.0, "{clipped:?}");

        let off = place(0, 2000, 160, 2000, 64);
        let (off_said, off_frames) = render_map(&pages, sampled, off, &made, SCREEN);
        assert!(!off_said.contains("Original view"), "{off_said}");
        assert!(off_frames.is_empty(), "{off_frames:?}");
    }

    #[test]
    fn folded_rows_split_outline_and_zoom_unfolds_following_camera() {
        let kept = Kept::default();
        let mut pages = Pages::new(&[], &kept, SCREEN.ratio, 1);
        let made = picture(0, 4096, 224);
        let at = place(0, 1020, 160, 900, 0);
        let seen = Seen { at: Some(at), doors: Vec::new() };

        // On a long low stage folded into four 1024-pixel rows, a 320-pixel frame at x = 900 splits across rows 0 and 1.
        let (said, folded) = render_map(&pages, &seen, at, &made, SCREEN);
        assert_eq!(said.matches("□ Original view").count(), 1, "{said}");
        assert_eq!(folded.len(), 2, "{folded:?}");
        assert!((folded[0][2] - 124.0).abs() <= 1.0 && (folded[1][2] - 196.0).abs() <= 1.0, "{folded:?}");
        assert!(folded[1][1] > folded[0][1], "{folded:?}");

        // Zooming in unfolds the map to one scaled 320 x 224 box.
        pages.moved(Ask::Map, Gesture { at: [960.0, 120.0], by: [0.0, 0.0], zoom: 2.5 }, 1.0);
        let (_, zoomed) = render_map(&pages, &seen, at, &made, SCREEN);
        assert_eq!(zoomed.len(), 1, "{zoomed:?}");
        assert!((zoomed[0][2] - 800.0).abs() <= 1.0 && (zoomed[0][3] - 560.0).abs() <= 1.0, "{zoomed:?}");

        assert!(Surface::new(pages, SCREEN, kept).is_ok());
    }
}
