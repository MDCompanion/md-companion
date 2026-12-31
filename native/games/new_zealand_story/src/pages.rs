// SPDX-License-Identifier: GPL-3.0-only
//! The Map page: the whole maze in the game's own art with the player and the kiwi in its cage, and beside it the time
//! until the chaser comes and the air left under water. The hidden way and the letters are marked once the player asks.

use crate::level::{holds_maze, known_cartridge, loaded_round, maze_entry, maze_size, shown_at};
use crate::picture::{marks, words, words_width};
use crate::status::{self, Point, Status};
use mdpages::artmap::Facts;
use mdpages::map::{Follow, Map, Open};
use mdpages::sheet::Sheet;
use mdpages::ui::{when, Gesture, Look, Own, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style, Wanted};
use shared::lookwatch::LookWatch;
use shared::stagemap::StageMap;
use shared::watched::Watched;
use shared::View;

/// The name of the setting that the button keeps.
const SECRETS: &str = "secrets-shown";
/// Seconds until the map goes back to the player.
const HOLD: f64 = 3.0;

const STYLE: &str = "
.nzs { display: flex; flex-direction: row; height: 100%; font-size: calc(5.2 * var(--mm)); line-height: 1.4; color: #ffffff; background: #10131c; }
.nzs.tall { flex-direction: column; }
.nzs .maze { flex: 1; min-width: 0; min-height: 0; }
.nzs .side { flex: none; display: flex; flex-direction: column; }
.nzs .words { flex: 1; min-height: 0; }
.nzs button { flex: none; height: calc(11 * var(--mm)); margin: 0 calc(1 * var(--mm)) calc(1 * var(--mm)); font-weight: bold; line-height: 1; color: #ffffff; background: #3b2470; border: 2px solid #c9a8ff; border-radius: .4em; }
.nzs button.on { background: #1c4a2c; border-color: #5dff8a; }
.nzs .wait { flex: 1; align-self: center; padding: 0 1em; text-align: center; }
";

// With the game's letters on, the page takes their colours.
const LOOK: &str = "
.look .nzs { color: var(--gs-text); background: var(--gs-back); }
.look .nzs button { color: var(--gs-text); background: var(--gs-back); border-color: var(--gs-text); border-radius: 0; }
.look .nzs button.on { color: var(--gs-back); background: var(--gs-text); }
.look .nzs.walled button { border-color: transparent; frame: var(--gs-button-fw); }
.look .nzs.walled button.on { frame: none; }
";

fn key(number: i32) -> String {
    format!("round-{number}")
}

pub struct Seen {
    pub game: Option<Status>,
    /// The player has asked for the hidden way and the letters.
    pub secrets: bool,
}
say::fields!(Seen { game, secrets });

#[derive(Default)]
pub struct Reader {
    secrets: bool,
}

impl View for Reader {
    type Seen = Seen;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Seen {
        Seen { game: known_cartridge(rom).then(|| status::read(ram)).flatten(), secrets: self.secrets }
    }
}

#[derive(Default)]
struct Land;

impl Facts for Land {
    fn key(&mut self, c: &Console) -> String {
        key(loaded_round(c.ram).unwrap_or(-1))
    }

    fn size(&mut self, c: &Console) -> Option<[usize; 2]> {
        loaded_round(c.ram).map(|_| maze_size(c.ram).map(|side| side as usize))
    }

    fn in_play(&mut self, c: &Console) -> bool {
        known_cartridge(c.rom) && c.vdp.reg[1] & 0x40 != 0 && holds_maze(c.vdp, c.ram, shown_at(c.vdp))
    }

    /// The maze is on plane B.
    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        if layer == 1 {
            maze_entry(c.ram, x, y) as u16
        } else {
            0
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The map is dragged or pinched.
    Map,
    /// Shows and hides the secrets.
    Secrets,
}

type P<'a> = Page<'a, Act<Ask>>;

pub struct Pages {
    pub watched: Watched<Reader>,
    map: StageMap<Land>,
    enemies: Vec<Point>,
    /// Whether the cartridge is one the page reads; None until it was seen.
    known: Option<bool>,
    watch: LookWatch,
    /// The look an earlier run kept, the wall first seen, and the look worn now.
    before: Option<Look>,
    wall: Option<crate::look::Wall>,
    dressed: Option<Look>,
}

impl Pages {
    /// `ratio` is that of the screen; `run` any number, another one each time the program runs.
    pub fn new(kept: &Kept, ratio: f32, run: u32) -> Pages {
        let reader = Reader { secrets: kept.is_on(SECRETS, false) };
        // Only the player's own console is read: the letters come with its title and are kept from then on.
        let watch = LookWatch::new(kept, crate::look::title, u32::MAX, &[]);
        let before = kept.get("look").and_then(Look::read);
        let wall = before.as_ref().and_then(crate::look::wall_of);
        let (watched, map) = (Watched::new(reader), StageMap::new(Land, ratio, run));
        Pages { watched, map, enemies: Vec::new(), known: None, watch, before, wall, dressed: None }
    }
}

/// What earlier versions kept: the button as the player left it, one byte.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(&[shown, ..]) = record(SECRETS).as_deref() {
        kept.fill(SECRETS, if shown == 1 { "on" } else { "off" });
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: [5.2, 6.4], look: &[LOOK] };

    fn look(&self) -> Option<&Look> {
        self.dressed.as_ref()
    }

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        if *self.known.get_or_insert_with(|| known_cartridge(c.rom)) {
            self.watch.after_frame(c);
            if c.frame % 30 == 0 {
                self.wall = self.wall.take().or_else(|| crate::look::wall(c.vdp));
                let letters = self.watch.look().or(self.before.as_ref());
                self.dressed = letters.map(|look| crate::look::walled(look, self.wall.as_ref()));
            }
        }
        self.map.after_frame(c);
        self.watched.after_frame(c);
        // A hit can free a slot between two reads of the slower status panel.
        if let Some(game) = self.watched.seen().and_then(|seen| seen.game.as_ref()) {
            status::enemies(c.ram, game.round, &mut self.enemies);
        } else {
            self.enemies.clear();
        }
    }

    fn added_now(&self, key: &str) -> Now {
        match key {
            // The page draws nothing of a round for another cartridge.
            _ if self.known != Some(true) => Now::Absent,
            "secrets" => Now::Chosen(if self.watched.view.secrets { "On" } else { "Off" }.into()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        vec![Entry::new("map", "Map")]
    }

    fn wanted(&self) -> Option<Wanted> {
        self.watched.seen()?.game.as_ref()?;
        Some(Wanted { page: "map", scene: "" })
    }

    fn page<'a>(&'a self, _id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(seen) = self.watched.seen() else { return };
        let (w, h, unit) = (room.width, room.height, room.unit);
        // A page higher than wide has the words under the maze.
        let tall = w < h;
        let walled = room.look.and_then(crate::look::wall_of).is_some();
        p.el("div", &["nzs", when(tall, "tall"), when(walled, "walled")], |p| {
            let Some(game) = &seen.game else { return p.say("div", &["wait"], "Start a game to see the whole maze.") };
            let round = key(game.round);
            // The maze stays up between scenes, but enemy positions belong only to a live picture.
            let live = self.map.picture(&round);
            let enemies: &[Point] = if live.is_some() { &self.enemies } else { &[] };
            let Some(picture) = live.or_else(|| self.map.built(&round)) else { return p.say("div", &["wait"], "Waiting for the round map.") };
            let size = [picture.land.width(), picture.land.height()];
            let wide = if tall { w } else { words_width(w, h, size, unit) };
            let high = if tall { h - (w * size[1] as f32 / size[0].max(1) as f32 + 0.5).floor().min((h / 2.0).floor()) } else { h };
            let secrets = seen.secrets;
            let look = room.look;
            p.grip(&["maze"], Act::Do(Ask::Map), move |pen| {
                let target = Some([game.you.x as f32, game.you.y as f32]);
                // The whole maze to begin with; a pinch goes closer.
                let map = Map { follow: Follow::After(HOLD), ..Map::new(&picture.key, &picture.land, target, Open::Fit) };
                self.map.view().draw(pen, room.now, &map, |pen, to| marks(pen, to, game, enemies, secrets, look, unit));
            });
            p.sized("div", &["side"], Own { width: Some(wide), height: Some(high), ..Own::default() }, |p| {
                p.drawing(&["words"], move |pen| words(&mut Sheet::dressed(pen, 0, look), game, secrets, look, unit));
                let label = if secrets { "Hide secrets" } else { "Show secrets" };
                p.button(&[when(secrets, "on")], Act::Do(Ask::Secrets), |p| p.text(label));
            });
        });
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Secrets {
            let secrets = !self.watched.view.secrets;
            self.watched.view.secrets = secrets;
            if let Some(seen) = self.watched.seen_mut() {
                seen.secrets = secrets;
            }
            kept.turn(SECRETS, secrets);
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, now: f64) {
        self.map.moved(gesture, now);
    }

    fn set_state(&mut self, _state: &str, _frame: u64) {
        self.map.reset();
        self.enemies.clear();
        // A rewind can keep the maze but change the pickups before the next memory sample.
        if let Some(game) = self.watched.seen_mut().and_then(|seen| seen.game.as_mut()) {
            game.letters.clear();
        }
    }

    fn moving(&self, now: f64) -> bool {
        self.map.moving(now)
    }
}
