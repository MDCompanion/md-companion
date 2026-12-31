// SPDX-License-Identifier: GPL-3.0-only
//! Beyond Oasis's second screen: the room and the joined map of its area, what Ali carries and what each thing would do
//! now, the spirits' commands, the foes, the weapons with their moves, and the spirits' gems. What helps too much waits for
//! a tap.

mod area;
mod cards;
mod sheets;

use crate::guide::Guide;
use crate::view::{Reader, Views};
use mdpages::ui::{Gesture, Look, Page};
use mdpages::{Act, Console, Entry, Game, Kept, Kind, Now, Room, Style, Wanted};
use shared::opened::Opened;
use shared::pages::button_names;
use shared::serde_json;
use shared::watched::Watched;
use shared::writer::{Letters, Writer};
use shared::zoom::{self, Land, Zoom};
use std::cell::Cell;
use std::rc::Rc;

/// What can be pressed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// The area's map itself.
    Area,
    /// All of the area, or only the rooms round Ali.
    Whole,
    Signs,
    Way,
    Boss,
    Gems,
}

/// The rooms visited, in `Kept`: their numbers with spaces between.
const VISITED: &str = "visited";

impl Opened for Guide {
    fn all(&mut self) -> Vec<(&'static str, &mut bool)> {
        vec![("signs", &mut self.signs), ("way", &mut self.way), ("boss", &mut self.boss), ("gems", &mut self.gems)]
    }
}

fn write_rooms(rooms: &[i32]) -> String {
    rooms.iter().map(i32::to_string).collect::<Vec<_>>().join(" ")
}

/// Adds what earlier versions kept.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    if let Some(rooms) = record("visited.json").and_then(|bytes| serde_json::from_slice::<Vec<i32>>(&bytes).ok()) {
        kept.fill(VISITED, &write_rooms(&rooms));
    }
    Guide::earlier(record, kept);
}

pub struct Pages {
    pub watched: Watched<Reader>,
    /// Some(None) for a cartridge without it.
    look: Option<Option<Look>>,
    /// The area's; None until the player has chosen, then Some(None) for all of it.
    zoom: Option<Option<Zoom>>,
    /// How the area's map lay when it was drawn last, for the fingers, and its top on the page.
    lie: Cell<Option<(Land, f32)>>,
    /// Whether it showed only the rooms round Ali. The words of a button follow from it.
    is_near: Cell<bool>,
    changed: Cell<bool>,
    /// The player's names for the console's buttons.
    buttons: [String; 4],
}

type P<'a> = Page<'a, Act<Ask>>;

/// What a page is written from.
#[derive(Clone, Copy)]
struct Sight<'a> {
    pages: &'a Pages,
    views: &'a Views,
    guide: Guide,
    room: Room<'a>,
}

impl Pages {
    /// Read once on opening, or on the first frame for callers without a cartridge at construction.
    pub(crate) fn read_look(&mut self, rom: &[u8]) {
        self.look.get_or_insert_with(|| crate::look::read(rom));
    }

    pub fn new(kept: &Kept) -> Pages {
        let visited = kept.get(VISITED).unwrap_or("").split(' ').filter_map(|room| room.parse().ok()).collect();
        Pages {
            watched: Watched::new(Reader::new(Guide::from_kept(kept), visited)),
            look: None,
            zoom: None,
            lie: Cell::new(None),
            is_near: Cell::new(true),
            changed: Cell::new(true),
            buttons: button_names(kept),
        }
    }

    /// Called as the area's map is drawn.
    fn show_lie(&self, land: Land, top: f32, near: bool) {
        self.lie.set(Some((land, top)));
        if self.is_near.replace(near) != near {
            self.changed.set(true);
        }
    }

    fn change(&mut self, kept: &mut Kept, one: impl FnOnce(&mut Guide)) {
        let reader = &mut self.watched.view;
        one(&mut reader.guide);
        reader.guide.keep(kept);
        reader.tapped = true;
        let guide = reader.guide;
        // The buttons answer at once, and the rest comes with the next look at the game.
        if let Some(views) = self.watched.seen_mut().filter(|views| views.on) {
            Rc::make_mut(views).guide = Some(guide);
        }
    }
}

/// The sizes of letters and headings in the game's look, in layout units.
const LETTERS: [f32; 2] = [5.0, 6.2];

const STYLE: &str = "
.oasis { width: 100%; height: 100%; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); padding-right: calc(var(--mm) * 1.5); overflow: auto; font-size: calc(var(--mm) * 5.2); line-height: 1.3; color: #dfe4ec; }
.oasis > * { flex: none; }
.oasis.page { padding-right: 0px; overflow: hidden; }
.oasis.page .sheet { flex: 1; min-height: 0; width: 100%; }
.oasis b { font-weight: bold; color: #f2d488; }
.oasis h3 { font-weight: bold; font-size: calc(var(--mm) * 6.4); }
.oasis .bars { display: grid; grid-template-columns: auto 1fr auto; gap: calc(var(--mm) * 2) calc(var(--mm) * 3); align-items: center; }
.oasis .bar { height: calc(var(--mm) * 5); background: #2a2f3c; overflow: hidden; }
.oasis .bar > div { height: 100%; }
.oasis .hp > div { background: #d84040; }
.oasis .sp > div { background: #4080e0; }
.oasis .buttons { display: flex; gap: calc(var(--mm) * 1.5); }
.oasis button { min-height: calc(var(--mm) * 12); padding: 0 calc(var(--mm) * 2.5); color: #ffffff; background: #2a2614; border: 2px solid #a58b51; border-radius: calc(var(--mm) * 1); white-space: nowrap; align-items: center; justify-content: center; }
.oasis .decision { border: 1px solid #a58b51; border-radius: calc(var(--mm) * 0.5); padding: calc(var(--mm) * 1.2); display: flex; flex-direction: column; gap: calc(var(--mm) * 0.6); }
.oasis .capacity { display: flex; justify-content: space-between; }
.oasis .slots { display: grid; grid-template-columns: repeat(2, 1fr); gap: calc(var(--mm) * 0.4); }
.oasis .slots.wide { grid-template-columns: repeat(4, 1fr); }
.oasis .slot { display: flex; flex-direction: column; border: 1px solid transparent; padding: calc(var(--mm) * 0.5); }
.oasis .slot.selected { border-color: #d6ba6e; background: rgba(168,140,60,.12); }
.oasis .slot.empty { opacity: .55; }
.oasis .line { display: flex; flex-wrap: wrap; gap: calc(var(--mm) * 0.7) calc(var(--mm) * 3); align-items: baseline; }
.oasis .waste { color: #efbd70; }
.oasis .warning { color: #ffad9a; }
.oasis .current { color: #f2d488; }
.oasis .spirit-card { display: flex; flex-direction: column; gap: calc(var(--mm) * 0.3); border: 1px solid #657184; padding: calc(var(--mm) * 0.6); line-height: 1.12; }
.oasis .spirit-card.active { border-color: #d6ba6e; }
.oasis .actions { display: grid; grid-template-columns: repeat(3, 1fr); gap: calc(var(--mm) * 0.5) calc(var(--mm) * 1.5); }
.oasis .gesture { display: flex; flex-direction: column; }
";

/// The bars are the game's: health in its red, spirit points in its blue, their figures in the gold of the bars' frames.
const LOOK: &str = "
.look .oasis { gap: calc(var(--mm) * 2); color: var(--gs-text); }
.look .oasis h3 { font-size: var(--gs-head); }
.look .oasis b, .look .oasis .current { color: var(--gs-gold); }
.look .oasis .bar { height: calc(var(--mm) * 6); background: var(--gs-back); border: calc(var(--mm) * 0.5) solid var(--gs-gold); }
.look .oasis .hp > div { background: var(--gs-health); }
.look .oasis .sp > div { background: var(--gs-spirit); }
.look .oasis .number { font-size: var(--gs-large); color: var(--gs-gold); }
.look .oasis .decision, .look .oasis .slot.selected, .look .oasis .spirit-card.active { border-color: var(--gs-gold); }
";

/// A button for something that a tap opens or puts away.
fn guide_button(p: &mut P, ask: Ask, on: bool, show: &str, hide: &str) {
    p.button(&[], Act::Do(ask), |p| p.text(if on { hide } else { show }));
}

/// A page of writing, with a button under it for something to open: what it asks for, whether it is open, and its names.
fn written<'a>(p: &mut P<'a>, s: Sight<'a>, button: Option<(Ask, bool, &str, &str)>, write: impl Fn(&mut Writer, i32) -> bool + 'a) {
    let letters = Letters::of(&s.room, LETTERS);
    p.el("div", &["oasis page"], |p| {
        p.drawing(&["sheet"], move |pen| Writer::fit(pen, letters, &write));
        if let Some((ask, on, show, hide)) = button {
            p.el("div", &["buttons"], |p| guide_button(p, ask, on, show, hide));
        }
    });
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[STYLE], letters: LETTERS, look: &[LOOK] };
    const FIRST: &'static str = "area";

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        self.read_look(c.rom);
        let before = self.watched.view.visited.len();
        if self.watched.after_frame(c) {
            self.changed.set(true);
            self.buttons = button_names(kept);
        }
        if self.watched.view.visited.len() != before {
            kept.set(VISITED, &write_rooms(&self.watched.view.visited));
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.as_ref()?.as_ref()
    }

    fn added_now(&self, key: &str) -> Now {
        let reader = &self.watched.view;
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        match key {
            "recovery" | "cannot-use" | "dytto" | "weapon-compare" | "forward" if !reader.knows_menus() => Now::Absent,
            "panel-area" | "panel-foes" | "panel-weapons" | "panel-gems" | "signs" | "way" | "whole-map" | "how" | "where" | "lying"
            | "moves" | "hearts" | "guardian" | "low-health" | "rooms-kept"
                if !reader.knows_rooms() =>
            {
                Now::Absent
            }
            "signs" => chosen(reader.guide.signs),
            "way" => chosen(reader.guide.way),
            "how" => chosen(reader.guide.boss),
            "where" => chosen(reader.guide.gems),
            "whole-map" => chosen(!self.is_near.get()),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let views = self.watched.seen();
        let room = views.and_then(|views| views.room.as_ref()).map(|room| format!("Room {}", crate::status::room_label(room.room)));
        let guide = views.is_some_and(|views| views.status.is_some()).then(|| Entry::new("status", "Guide").kind(Kind::Reference));
        let others = [("items", "Items"), ("spirits", "Spirits"), ("area", "Area"), ("foes", "Foes"), ("weapons", "Weapons"), ("gems", "Gems")];
        let map = Entry::new("map", "Map").label(room);
        [map].into_iter().chain(guide).chain(others.map(|(id, title)| Entry::new(id, title))).collect()
    }

    /// The items come forward while the pause menu shows them or the weapons.
    fn wanted(&self) -> Option<Wanted> {
        let menu = self.watched.seen()?.inventory.as_ref()?.menu;
        menu.map(|_| Wanted { page: "items", scene: "" })
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        let Some(views) = self.watched.seen() else { return };
        let guide = views.guide.unwrap_or_default();
        let s = Sight { pages: self, views, guide, room };
        match (id, &**views) {
            ("map", _) => area::room(p, s),
            ("area", Views { area: Some(v), .. }) => area::area(p, s, v),
            // A cartridge copy without maps falls through to the line that says which copies are known.
            ("area", Views { on: true, .. }) if self.watched.view.knows_rooms() => written(p, s, None, |w, _| w.say("This room is on no map.")),
            ("status", Views { status: Some(v), .. }) => cards::status(p, v),
            ("status", _) => p.el("div", &["oasis"], |p| p.say("div", &[], "Not in play: the card fills once Ali walks.")),
            ("items", Views { inventory: Some(v), .. }) => cards::inventory(p, s, v),
            ("items", Views { status: Some(v), .. }) => cards::items(p, v),
            ("spirits", Views { status: Some(v), .. }) => cards::spirits(p, v, &self.buttons),
            ("items" | "spirits", _) => p.el("div", &["oasis"], |p| p.say("div", &[], "Not in play.")),
            ("foes", Views { foes: Some(v), .. }) => {
                let button = v.how.map(|_| (Ask::Boss, guide.boss, "Show how", "Hide how"));
                written(p, s, button, move |w, _| sheets::foes(w, v, guide));
            }
            ("weapons", Views { arms: Some(v), .. }) => written(p, s, None, |w, _| sheets::arms(w, v, &self.buttons)),
            ("gems", Views { gems: Some(v), .. }) => {
                let button = (Ask::Gems, guide.gems, "Show where", "Hide where");
                written(p, s, Some(button), move |w, less| sheets::gems(w, v, guide, less > 0));
            }
            (_, Views { on: true, .. }) => written(p, s, None, |w, _| w.say("This page needs one of the six known cartridges.")),
            _ => written(p, s, None, |w, _| w.say("Not in play.")),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        self.changed.set(true);
        match ask {
            Ask::Area => {}
            Ask::Whole => {
                let (land, _) = self.lie.get()?;
                // Near again even where the whole area shows almost as large.
                let near = area::near(&land).unwrap_or(Zoom { cell: (land.plan(None).cell * 1.5).ceil(), centre: None });
                self.zoom = Some((!self.is_near.get()).then_some(near));
            }
            Ask::Signs => self.change(kept, |g| g.signs = !g.signs),
            Ask::Way => self.change(kept, |g| g.way = !g.way),
            Ask::Boss => self.change(kept, |g| g.boss = !g.boss),
            Ask::Gems => self.change(kept, |g| g.gems = !g.gems),
        }
        None
    }

    fn moved(&mut self, _ask: Ask, gesture: Gesture, _now: f64) {
        let Some((land, top)) = self.lie.get() else { return };
        let zoom = self.zoom.unwrap_or_else(|| area::near(&land));
        let at = [gesture.at[0], gesture.at[1] - top];
        self.zoom = Some(zoom::moved(|zoom| land.plan(zoom), zoom, land.room, Gesture { at, ..gesture }));
        self.changed.set(true);
    }

    fn changed(&mut self) -> bool {
        self.changed.take()
    }
}
