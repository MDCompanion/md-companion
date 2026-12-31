// SPDX-License-Identifier: GPL-3.0-only
//! The Strike games' second screen: the level's map, the figures and missions of the pause screen, and what the game's
//! tables say of weapons, missions and co-pilots. Desert Strike has the pause screen's own pages too.

mod figures;
mod hidden;
mod level;
mod marks;
mod picture;
mod status;
mod style;

use crate::facts::Strike;
use crate::map::Kind;
use crate::tactics::Code;
use crate::view::{Reader, StrikeViews};
use crate::wideview::Game as Of;
use hidden::{Hidden, Shot};
use mdpages::gamestyle::StyleWatch;
use mdpages::map::MapView;
use mdpages::ui::{Gesture, Land, Look, Page, Tap};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use picture::Picture;
use shared::serde_json::{self, Value};
use shared::watched::Watched;
use std::cell::Cell;
use std::sync::Arc;

/// What can be pressed.
#[derive(Clone, Debug, PartialEq)]
pub enum Ask {
    Map,
    /// Back to the helicopter.
    Centre,
    /// The map's key, and in it the map's look and one kind of mark.
    Key,
    Simple,
    Hide(String),
    /// The next line of the key alone on the map, or the one before; all of them.
    Step(i32),
    All,
    /// A line of the list of missions, and back to the list.
    Line(usize),
    List,
    Brief(i32),
    /// This line alone, on the whole map.
    OnMap(usize),
    /// The game's Mission page.
    Mission,
    /// An enemy to keep above the table of weapons, by its record; 0 for the nearest.
    Foe(i32),
    Zone,
    Goal(i32),
    Plan(bool),
}

/// Names in `Kept`: the kinds of mark the player hid, one a line; the flat map; the plan is shown; the codes met.
const HIDDEN: &str = "hidden-marks";
const SIMPLE: &str = "simple";
const PLAN: &str = "plan";
const CODES: &str = "codes";

/// The keys of two kinds of mark that are no lines of the game's.
const ZONE_KEY: &str = "zone";
const KEEP_KEY: &str = "keep";

pub struct Pages<G: Of> {
    pub watched: Watched<Reader<G>>,
    strike: &'static Strike,
    hidden: Hidden,
    style: StyleWatch,
    picture: Picture,
    /// The map in squares of one colour, and what it was made of: the campaign's squares and their colours.
    flat: Option<((String, Option<String>), Arc<Land>)>,
    view: MapView,
    /// The whole map is to be shown.
    whole: Cell<bool>,
    /// Kinds of mark that are not shown. The buildings never are: the map draws them already.
    hides: Vec<String>,
    simple: bool,
    plan: bool,
    codes: Vec<Code>,
    /// The campaign that what follows belongs to.
    campaign: i32,
    /// The line of the key shown alone.
    only: Option<usize>,
    key: bool,
    /// The line whose details are shown, the page of its briefing and how many there are.
    line: Option<usize>,
    brief: Cell<(i32, i32)>,
    foe: i32,
    zone: bool,
    goal: i32,
    frame: u64,
    /// The page of the game's pause screen written last, and at which frame.
    shot: Cell<Option<(Shot, u64)>>,
    /// The width of the Mission page as written, and a drag over it: how far, and when it last moved.
    mission_wide: Cell<f32>,
    drag: (f32, f64),
    differs: bool,
}

type P<'a> = Page<'a, Act<Ask>>;

/// What a page is written from.
struct Sight<'a, G: Of> {
    pages: &'a Pages<G>,
    views: &'a StrikeViews,
    room: Room<'a>,
}

impl<G: Of> Clone for Sight<'_, G> {
    fn clone(&self) -> Self {
        *self
    }
}

impl<G: Of> Copy for Sight<'_, G> {}

/// Adds what earlier versions kept.
pub fn earlier(record: &mut dyn FnMut(&str) -> Option<Vec<u8>>, kept: &mut Kept) {
    let mut json = |name| record(name).and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok()).unwrap_or_default();
    let settings = json("settings.json");
    if let Some(hidden) = settings["hidden"].as_array() {
        kept.fill(HIDDEN, &hidden.iter().filter_map(Value::as_str).collect::<Vec<_>>().join("\n"));
    }
    let tactics = json("tactics.json");
    for (name, on) in [(SIMPLE, &settings["simple"]), (PLAN, &tactics["plan"])] {
        if let Some(on) = on.as_bool() {
            kept.fill(name, if on { "on" } else { "off" });
        }
    }
    if let Some(codes) = tactics["codes"].as_array() {
        let code = |c: &Value| Some(Code { campaign: c["campaign"].as_i64()? as i32, letters: c["letters"].as_str()?.into() });
        kept.fill(CODES, &write_codes(&codes.iter().filter_map(code).collect::<Vec<_>>()));
    }
}

fn write_codes(codes: &[Code]) -> String {
    codes.iter().map(|c| format!("{} {}", c.campaign, c.letters)).collect::<Vec<_>>().join("\n")
}

impl<G: Of> Pages<G> {
    /// `ratio` is that of the screen.
    pub fn new(rom: &[u8], kept: &Kept, ratio: f32) -> Pages<G> {
        let code = |line: &str| {
            let (campaign, letters) = line.split_once(' ')?;
            let code = Code { campaign: campaign.parse().ok()?, letters: letters.into() };
            ((G::TACTICS.code_of)(rom, letters) == code.campaign).then_some(code)
        };
        Pages {
            watched: Watched::new(Reader::default()),
            strike: G::STRIKE,
            hidden: Hidden::new(G::STRIKE),
            style: StyleWatch::default(),
            picture: Picture::new(G::STRIKE),
            flat: None,
            view: MapView::new(ratio),
            whole: Cell::new(false),
            hides: kept.get(HIDDEN).unwrap_or("").lines().map(String::from).collect(),
            simple: kept.is_on(SIMPLE, false),
            plan: kept.is_on(PLAN, false),
            codes: kept.get(CODES).unwrap_or("").lines().filter_map(code).collect(),
            campaign: -1,
            only: None,
            key: true,
            line: None,
            brief: Cell::new((0, 1)),
            foe: 0,
            zone: false,
            goal: 0,
            frame: 0,
            shot: Cell::new(None),
            mission_wide: Cell::new(0.0),
            drag: (0.0, 0.0),
            differs: true,
        }
    }

    /// Use the cartridge's pause lettering even before a campaign has started.
    /// The box seen on an earlier pause screen is still round them.
    pub fn with_font(mut self, rom: &[u8], font: usize, palette: usize, kept: &Kept) -> Self {
        if let Some(mut look) = style::from_rom(&self.strike.style, rom, font, palette) {
            mdpages::gamestyle::recall_frame(&mut look, kept);
            self.style.start_with(look);
        }
        self
    }

    /// What was looked at in the last campaign is not in this one.
    fn new_campaign(&mut self, campaign: i32) {
        self.campaign = campaign;
        (self.only, self.line, self.foe, self.goal) = (None, None, 0, 0);
        self.brief.set((0, 1));
    }

    fn reset_views(&mut self) {
        // Even the same campaign can hide missions again. Drop the old view before the next sample.
        self.new_campaign(-1);
        self.watched = Watched::new(Reader::default());
        self.hidden.reset();
        self.picture = Picture::new(self.strike);
        self.flat = None;
        self.whole.set(false);
        self.differs = true;
    }

    fn lay_flat(&mut self) {
        let Some(map) = self.watched.seen().map(|v| &v.map).filter(|m| m.on) else { return };
        if self.flat.as_ref().is_none_or(|f| f.0 .0 != map.squares || f.0 .1 != map.colours) {
            let land = picture::flat(map);
            self.flat = land.map(|land| ((map.squares.clone(), map.colours.clone()), Arc::new(land)));
        }
    }

    /// Keeps the last code met for a campaign: it also holds the score and who is missing.
    fn meet(&mut self, kept: &mut Kept) {
        let Some(code) = self.watched.seen().and_then(|v| v.tactics.code.clone()) else { return };
        if !self.codes.contains(&code) {
            self.codes.retain(|c| c.campaign != code.campaign);
            self.codes.push(code);
            self.codes.sort_by_key(|c| c.campaign);
            kept.set(CODES, &write_codes(&self.codes));
        }
    }

    /// A kind of mark, by its key, is on the map.
    fn shows(&self, key: &str) -> bool {
        key != Kind::Structure.name() && !self.hides.iter().any(|h| h == key)
    }

    fn show_line(&mut self, line: usize) -> Option<&'static str> {
        // Only the optional Plan offers targets ahead of the current briefing.
        let entry = self.watched.seen()?.map.legend.as_ref()?.get(line)?;
        if entry.is_hidden() && !self.plan {
            return None;
        }
        (self.only, self.key) = (Some(line), false);
        // Some missions have targets far apart: the whole map shows them all.
        self.whole.set(true);
        Some("level")
    }
}

impl<G: Of> Game for Pages<G> {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[style::STYLE], letters: [style::BODY, style::HEAD], look: &[style::LOOK] };

    fn after_frame(&mut self, c: &Console, kept: &mut Kept) {
        if c.frame != self.frame + 1 {
            self.reset_views();
        }
        self.frame = c.frame;
        let live = mdpages::gamestyle::StyleFacts { capitals: true, ..self.strike.style };
        self.style.after_frame(&live, c);
        if let Some((shot, _)) = self.shot.get().filter(|&(_, at)| c.frame.abs_diff(at) < SHOWN) {
            self.hidden.want(shot, c.frame);
        }
        self.hidden.after_frame(c, kept.get("look").is_some());
        let looks = self.watched.after_frame(c);
        self.differs |= looks | self.hidden.take_news();
        if looks {
            let map = self.watched.seen().map(|v| (v.map.on, v.map.campaign));
            if let Some((_, campaign)) = map.filter(|&(on, campaign)| on && campaign != self.campaign) {
                self.new_campaign(campaign);
            }
            self.meet(kept);
            self.lay_flat();
        }
        let on = self.watched.seen().is_some_and(|v| v.map.on);
        self.differs |= self.picture.after_frame(c, on);
    }

    fn look(&self) -> Option<&Look> {
        self.hidden.look().or_else(|| self.style.look())
    }

    fn added_now(&self, key: &str) -> Now {
        let chosen = |on: bool| Now::Chosen(if on { "On" } else { "Off" }.into());
        let seen = self.watched.seen();
        match key {
            "marks" if self.hides.is_empty() => Now::Chosen("All shown".into()),
            "marks" => Now::Chosen(format!("{} hidden", self.hides.len())),
            "one-line" => {
                let line = self.only.and_then(|n| seen?.map.legend.as_ref()?.get(n));
                Now::Chosen(line.map_or_else(|| "All".into(), marks::title))
            }
            "map-style" => Now::Chosen(if self.simple { "Simple" } else { "Game art" }.into()),
            "foe" => {
                let foe = seen.and_then(|v| v.tactics.foes.iter().find(|f| f.kind == self.foe));
                Now::Chosen(foe.map_or_else(|| "Nearest".into(), |f| f.name.clone()))
            }
            "zone-shots" => chosen(self.zone),
            "show-plan" => chosen(self.plan),
            _ => Now::Unknown,
        }
    }

    fn entries(&self) -> Vec<Entry> {
        let named = self.watched.seen().filter(|v| v.status.on).map(|v| match &v.status.campaign_name {
            Some(name) => format!("Map: {name}"),
            None => "Map".into(),
        });
        let mut all = vec![Entry { label: named, ..Entry::new("level", "Map") }, Entry::new("status", "Status and missions")];
        if G::SHOTS {
            all.extend([("pause-map", "A-Map"), ("pause-mission", "B-Mission"), ("pause-status", "C-Status")].map(|(id, title)| Entry::new(id, title)));
        }
        all.extend([("weapons", "Weapons"), ("plan", "Plan"), ("crew", "Crew")].map(|(id, title)| Entry::new(id, title)));
        all
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        self.shot.set(None);
        let Some(views) = self.watched.seen() else {
            return p.say("div", &["wait"], "Press Start to begin a campaign");
        };
        let s = Sight { pages: self, views, room };
        match id {
            "status" => status::status(p, s),
            "pause-map" => status::shot(p, s, Shot::Map),
            "pause-mission" => status::shot(p, s, Shot::Mission),
            "pause-status" => status::shot(p, s, Shot::Status),
            "weapons" => figures::weapons(p, s),
            "plan" => figures::plan(p, s),
            "crew" => figures::crew(p, s),
            _ => level::level(p, s),
        }
    }

    fn ask(&mut self, ask: Ask, kept: &mut Kept) -> Option<&'static str> {
        self.differs = true;
        match ask {
            Ask::Map => {}
            Ask::Mission => self.hidden.step(1),
            Ask::Centre => self.view.centre(),
            Ask::Key => self.key = !self.key,
            Ask::Simple => {
                self.simple = !self.simple;
                kept.turn(SIMPLE, self.simple);
            }
            Ask::Hide(key) => {
                match self.hides.iter().position(|h| *h == key) {
                    Some(at) => drop(self.hides.remove(at)),
                    None => self.hides.push(key),
                }
                kept.set(HIDDEN, &self.hides.join("\n"));
            }
            Ask::Step(by) => {
                // All the chosen marks, then each line alone.
                let map = &self.watched.seen()?.map;
                let mut order = vec![None];
                order.extend(marks::lines(map, true).iter().map(|&(line, _)| Some(line)));
                let at = order.iter().position(|&line| line == self.only).unwrap_or(0) as i32;
                self.only = order[(at + by).rem_euclid(order.len() as i32) as usize];
                self.whole.set(true);
            }
            Ask::All => self.only = None,
            Ask::Line(line) => {
                self.line = Some(line);
                self.brief.set((0, 1));
            }
            Ask::List => self.line = None,
            Ask::Brief(by) => {
                let (page, pages) = self.brief.get();
                self.brief.set(((page + by).clamp(0, pages - 1), pages));
            }
            Ask::OnMap(line) => return self.show_line(line),
            Ask::Foe(kind) => self.foe = kind,
            Ask::Zone => self.zone = !self.zone,
            Ask::Goal(mission) => self.goal = mission,
            Ask::Plan(on) => {
                self.plan = on;
                kept.turn(PLAN, on);
            }
        }
        None
    }

    /// A tap on a side of the Mission page steps to that side, as Left and Right do.
    fn tapped(&mut self, ask: Ask, tap: Tap, kept: &mut Kept) -> Option<&'static str> {
        if ask == Ask::Mission && tap.at[0] < self.mission_wide.get() / 2.0 {
            self.hidden.step(-1);
            return None;
        }
        self.ask(ask, kept)
    }

    /// A drag over the Mission page turns it: to the left comes the next target.
    fn moved(&mut self, ask: Ask, gesture: Gesture, now: f64) {
        if ask != Ask::Mission {
            return self.view.moved(gesture, now);
        }
        let (long, at) = self.drag;
        let before = if now - at > NEW_DRAG { 0.0 } else { long };
        let long = before + gesture.by[0];
        let turns = self.mission_wide.get() * TURNS;
        if long.abs() > turns && before.abs() <= turns {
            self.hidden.step(if long < 0.0 { 1 } else { -1 });
        }
        self.drag = (long, now);
    }

    fn changed(&mut self) -> bool {
        // A page of the pause screen stays wanted only while it is written again now and then.
        let stale = self.shot.get().is_some_and(|(_, at)| self.frame.abs_diff(at) >= SHOWN / 2);
        std::mem::take(&mut self.differs) | stale
    }

    fn moving(&self, now: f64) -> bool {
        self.view.moving(now)
    }

    fn wants_copy(&self) -> bool {
        self.hidden.wants_copy()
    }

    fn take_copy(&mut self, rom: &[u8], state: &[u8]) {
        self.hidden.begin(rom, state);
    }

    fn set_state(&mut self, _state: &str, frame: u64) {
        self.reset_views();
        self.frame = frame.saturating_sub(1);
    }
}

/// Frames for which a page of the pause screen counts as on show after it was written.
const SHOWN: u64 = 60;
/// A drag this part of the Mission page's width turns it once; one that pauses for so many seconds is a new one.
const TURNS: f32 = 0.05;
const NEW_DRAG: f64 = 0.3;
