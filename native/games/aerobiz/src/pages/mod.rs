// SPDX-License-Identifier: GPL-3.0-only
//! Aerobiz's second screen: any airline's routes and what each earns, the four beside each other, what a winner needs,
//! last quarter's money, the planes built this year, the cities' slots, and before and after while the player chooses a
//! route, a plane or slots.
//!
//! In the game's own look the pages have the white letters and white line of its message window, on the darkest blue.

use crate::panels::{self, date_of, miles, money, number, signed, thousands, Airline, Company, Names, Reader, Views};
use crate::panels::{AIRLINES, AIRLINE_SIZE, CITIES_TO_WIN, QUARTERS_IN_RED};
use crate::{compare, screen};
use mdpages::compare::{Scales, Table};
use mdpages::gamestyle::{self, StyleFacts, StyleWatch};
use mdpages::nav::Wanted;
use mdpages::ui::{when, Look};
use mdpages::{Act, Console, Entry, Game, Kept, Now, Room, Style};
use shared::Bytes;

/// Frames between two looks at the screen's words, and at the memory.
const LOOKS: u32 = 10;
const EVERY: u64 = 8;
/// A page under this many layout units wide, as in the column beside the picture, is too narrow for the tables.
const NARROW: f32 = 90.0;

/// Code c is the ASCII character, from tile $478.
const LOOK: StyleFacts = StyleFacts {
    text: 1,
    back: 0,
    // The message window: a white line round the screen's blue.
    frame: Some([0x404, 0x40a, 0x406, 0x408, 0x000, 0x409, 0x405, 0x40b, 0x407]),
    // Green and red cannot be read on that blue: the pages stand on the same line's darkest one.
    accents: &[("night", 0, 8)],
    still_lines: &[0],
    ..StyleFacts::new(0x478, 0x7a, letter)
};

/// @ is a yen sign, \ and ^ are blocks, _ the registered mark and ` part of a figure.
fn letter(code: usize) -> Option<char> {
    let c = char::from_u32(code as u32)?;
    (code > 0x20 && code <= 0x7a && !matches!(c, '@' | '\\' | '^' | '_' | '`')).then_some(c)
}

/// The US startup copy ($3288) puts $40702 at $FF1000. The small font starts at
/// $FF3112, copied to tile $498 by $373B2. The window loader at $374B0 takes
/// its eight edges from $4E020, and $3308 supplies the first palette line.
fn opening_look(rom: &[u8]) -> Option<Look> {
    if rom.len() != 0x100000 || &rom[0x180..0x18e] != b"GM T-76046 -10" {
        return None;
    }
    // Put the border in unused control codes, leaving tile zero transparent.
    let mut tiles = vec![0; (LOOK.last_code + 1) * 32];
    tiles[4 * 32..12 * 32].copy_from_slice(rom.get(0x4e020..0x4e120)?);
    let letters = &mut tiles[0x20 * 32..];
    letters.copy_from_slice(rom.get(0x42814..0x42814 + letters.len())?);
    let line = tiles.len();
    tiles.extend_from_slice(rom.get(0x4f2e0..0x4f300)?);
    let facts = StyleFacts {
        font_tile: 0,
        frame: Some([4, 10, 6, 8, 0, 9, 5, 11, 7]),
        frame_line: Some(0),
        ..LOOK
    };
    gamestyle::from_rom(&facts, &tiles, 0, line)
}

const SHEET: &str = "
.abiz { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.6); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 5.2); line-height: 1.25; color: #f2f4f8; }
.abiz .p, .abiz .line, .abiz .pick, .abiz .item, .abiz .four, .abiz .bar, .abiz .table { flex: none; }
.abiz .head { flex: none; font-size: calc(var(--mm) * 6.4); line-height: 1.15; font-weight: 650; }
.abiz .line { display: flex; flex-direction: row; justify-content: space-between; align-items: baseline; gap: calc(var(--mm) * 3); }
.abiz .right { white-space: nowrap; text-align: right; }
.abiz .item { border-top: 2px solid #56617a; padding-top: calc(var(--mm) * 1.2); }
.abiz .good { color: #8be9a0; }
.abiz .bad { color: #ffaaa5; }
.abiz .me { color: #9fd0ff; }
.abiz .table { display: grid; }
.abiz .planes { grid-template-columns: auto auto auto auto auto; }
.abiz .cities { grid-template-columns: auto auto auto auto; }
.abiz .c { padding: calc(var(--mm) * 0.7) 0 calc(var(--mm) * 0.7) calc(var(--mm) * 2); text-align: right; white-space: nowrap; }
.abiz .left { text-align: left; padding-left: 0; }
.abiz .sep { border-top: 1px solid #56617a; }
.abiz .entry { display: flex; flex-direction: row; flex-wrap: wrap; column-gap: calc(var(--mm) * 3); }
.abiz .entry .who { flex-basis: 100%; }
.abiz .pick { display: flex; flex-direction: row; flex-wrap: wrap; gap: calc(var(--mm) * 1.2); }
.abiz button { min-height: calc(var(--mm) * 11); box-sizing: border-box; border: 2px solid #56617a; border-radius: calc(var(--mm) * 1.5); background: #1b202b; color: #f2f4f8; padding: 0 calc(var(--mm) * 2); }
.abiz button.on { border-color: #9fd0ff; background: #24406a; color: #ffffff; }
.abiz .four { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 3) calc(var(--mm) * 4); }
.abiz .card { display: flex; flex-direction: column; border-top: 2px solid #56617a; padding-top: calc(var(--mm) * 1.2); }
.abiz .bar { height: calc(var(--mm) * 7); width: 100%; }
.abiz-compare { width: 100%; height: 100%; color: #f2f4f8; }
";

const LOOK_SHEET: &str = "
.look .abiz { box-sizing: border-box; padding: calc(var(--mm) * 1); background: var(--gs-night); color: var(--gs-text); }
.look .abiz button { background: var(--gs-night); color: var(--gs-text); border-color: transparent; border-radius: 0; frame: var(--gs-button-fw); }
.look .abiz button.on { color: #9fd0ff; }
.look .abiz-compare { background: var(--gs-night); color: var(--gs-text); }
";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ask {
    /// Whose routes.
    Airline(u8),
}

type P<'a> = mdpages::ui::Page<'a, Act<Ask>>;

#[derive(Default)]
pub struct Pages {
    reader: Reader,
    views: Views,
    /// The before-and-after table as the pages draw it.
    table: Table,
    look: StyleWatch,
    /// The words on the screen at the last look, and once they held still.
    last: Option<screen::Text>,
    screen: Option<screen::Text>,
    settled: bool,
    looks: u32,
    frame: u64,
    /// The city last talked to about slots, and the airline whose turn it is.
    asked: Option<usize>,
    whose: Option<usize>,
    airline: Option<usize>,
}

impl Pages {
    pub fn new() -> Pages {
        Pages::default()
    }

    pub fn with_rom(mut self, rom: &[u8]) -> Pages {
        if let Some(look) = opening_look(rom) {
            self.look.start_with(look);
        }
        self
    }

    pub fn views(&self) -> &Views {
        &self.views
    }

    /// The words on the screen once they have held still for two looks; true when they are new.
    fn watch(&mut self, c: &Console) -> bool {
        self.looks += 1;
        if self.looks % LOOKS != 0 {
            return false;
        }
        let now = screen::read(c.vdp);
        self.settled = self.last.as_ref() == Some(&now);
        let seen = self.last.as_ref().and_then(|last| screen::settled(last, &now));
        self.last = Some(now);
        let Some(seen) = seen.filter(|seen| self.screen.as_ref() != Some(seen)) else { return false };
        self.screen = Some(seen);
        true
    }

    /// With several players the command screen names the airline whose turn it is, beside its cash.
    fn turn(&mut self, ram: &[u8]) {
        let Some(screen) = &self.screen else { return };
        let cash = screen.small.get(26).is_some_and(|s| {
            s.split('$').skip(1).any(|s| {
                let s = s.strip_prefix('-').unwrap_or(s);
                let rest = s.trim_start_matches(|c: char| c.is_ascii_digit());
                rest.len() < s.len() && rest.starts_with('K')
            })
        });
        let named = screen.small.get(22).and_then(|s| s.get(9..s.len().min(17))).map_or("", str::trim);
        if !cash || named.is_empty() {
            return;
        }
        for n in 0..4 {
            let at = ram.u16(AIRLINES + n * AIRLINE_SIZE + 0x40) as usize;
            if ram.get(at..at + named.len()) == Some(named.as_bytes()) && ram.get(at + named.len()) == Some(&0) {
                self.whose = Some(n as usize);
            }
        }
    }

    fn read(&mut self, c: &Console) {
        self.turn(c.ram);
        let Some((t, names)) = self.reader.tables(c.rom) else { return };
        let company = panels::company(c.ram, &t, self.whose);
        let (compare, page) = match (&self.screen, &company) {
            (Some(screen), Some(company)) => (compare::of(screen, company, &t, self.asked, self.settled), screen::page_for(screen)),
            _ => (None, None),
        };
        self.table = compare.as_ref().map(|c| c.1.table()).unwrap_or_default();
        let (kind, compare) = compare.unzip();
        self.views = Views { names: Some(names), company, compare, kind, page };
    }
}

impl Game for Pages {
    type Ask = Ask;

    const STYLE: Style = Style { sheets: &[SHEET], letters: [5.2, 6.4], look: &[LOOK_SHEET] };
    const STRIP: &'static str = "dashboard";

    fn after_frame(&mut self, c: &Console, _kept: &mut Kept) {
        self.look.after_frame(&LOOK, c);
        let jumped = c.frame != self.frame + 1;
        self.frame = c.frame;
        if jumped {
            (self.looks, self.last) = (0, None);
            self.settled = false;
        }
        let settled = self.settled;
        let new = self.watch(c);
        if new {
            if let (Some(screen), Some((t, _))) = (&self.screen, self.reader.tables(c.rom)) {
                self.asked = compare::city_asked(screen, &t).or(self.asked);
            }
        }
        if jumped || new || (settled != self.settled && self.views.kind == Some("route")) || c.frame % EVERY == EVERY - 1 {
            self.read(c);
        }
    }

    fn look(&self) -> Option<&Look> {
        self.look.look()
    }

    fn added_now(&self, key: &str) -> Now {
        // All the panels need the same city and plane tables.
        if self.views.names.is_none() {
            return Now::Absent;
        }
        if key == "route-airline" {
            if let Some(c) = &self.views.company {
                let who = self.airline.unwrap_or(c.me as usize);
                if let Some(a) = c.airlines.get(who).filter(|a| !a.name.trim().is_empty()) {
                    return Now::Chosen(a.name.clone());
                }
            }
        }
        Now::Unknown
    }

    fn entries(&self) -> Vec<Entry> {
        let mut entries = vec![
            Entry::new("routes", "Routes"),
            Entry::new("airlines", "Airlines"),
            Entry::new("goal", "Goal"),
            Entry::new("money", "Money"),
            Entry::new("planes", "Planes"),
            Entry::new("cities", "Cities"),
        ];
        if let Some(kind) = self.views.kind {
            let tab = match kind {
                "route" => "Route",
                "plane" => "Plane",
                _ => "Slots",
            };
            entries.push(Entry::new("compare", "Before and after").label(Some(tab.into())));
        }
        entries
    }

    /// Before and after while there is a choice, else the page for the screen the game shows.
    fn wanted(&self) -> Option<Wanted> {
        match self.views.kind {
            Some(kind) => Some(Wanted { page: "compare", scene: kind }),
            // Many of the game's screens are for no page: the last one stays.
            None => Some(self.views.page.map_or(Wanted::STAY, |page| Wanted { page, scene: "" })),
        }
    }

    fn page<'a>(&'a self, id: &str, room: Room<'a>, p: &mut P<'a>) {
        if id == "compare" {
            return self.compare(room, p);
        }
        p.el("div", &["abiz"], |p| {
            let (Some(c), Some(names)) = (&self.views.company, &self.views.names) else {
                if id == "dashboard" {
                    return;
                }
                let words = if self.views.names.is_some() {
                    "Start or load a game."
                } else {
                    "These panels need the US version."
                };
                return p.say("div", &["p"], words);
            };
            match id {
                "dashboard" => dashboard(p, c, names),
                "airlines" => airlines(p, c),
                "goal" => goal(p, c, names),
                "money" => last_quarter(p, c),
                "planes" => planes(p, c, names, room.units() < NARROW),
                "cities" => cities(p, c, names, room.units() < NARROW),
                _ => self.routes(p, c, names),
            }
        });
    }

    fn ask(&mut self, ask: Ask, _kept: &mut Kept) -> Option<&'static str> {
        let Ask::Airline(n) = ask;
        self.airline = Some(n.into());
        None
    }
}

fn tone(n: i32) -> &'static str {
    match n.signum() {
        1 => "good",
        -1 => "bad",
        _ => "",
    }
}

fn some(n: i32, one: &str) -> String {
    format!("{} {one}{}", number(n.into()), if n == 1 { "" } else { "s" })
}

/// Words at the left and a figure at the right.
fn line<'a>(p: &mut P<'a>, classes: &[&str], left: &str, head: bool, right: &str, right_class: &str) {
    let mut all = vec!["line"];
    all.extend_from_slice(classes);
    p.el("div", &all, |p| {
        p.say("span", &[when(head, "head")], left);
        p.say("span", &["right", right_class], right);
    });
}

/// A bar filled by `part` of its width, with words on it.
fn bar<'a>(p: &mut P<'a>, words: String, part: f32) {
    p.drawing(&["bar"], move |pen| {
        pen.fill(0.0, 0.0, pen.width, pen.height, [0x2a, 0x32, 0x47, 255]);
        pen.fill(0.0, 0.0, pen.width * part.clamp(0.0, 1.0), pen.height, [0x2f, 0x7a, 0x48, 255]);
        let size = pen.height * 0.72;
        pen.text(&words, pen.height * 0.2, pen.height / 2.0 + size * 0.36, size, [0xf2, 0xf4, 0xf8, 255]);
    });
}

/// A table of which the first column is at the left, with a line above every row but the first. In a narrow page each
/// row has its name on a line of its own, and each figure its label.
fn table<'a>(p: &mut P<'a>, class: &str, heads: &[&str], rows: impl IntoIterator<Item = Vec<String>>, narrow: bool) {
    if narrow {
        for row in rows {
            p.el("div", &["item", "entry"], |p| {
                for (i, cell) in row.iter().enumerate() {
                    if i == 0 {
                        p.say("span", &["who"], cell);
                    } else {
                        p.say("span", &[], &format!("{} {cell}", heads[i]));
                    }
                }
            });
        }
        return;
    }
    p.el("div", &["table", class], |p| {
        for (i, head) in heads.iter().enumerate() {
            p.say("div", &["c", when(i == 0, "left")], head);
        }
        for row in rows {
            for (i, cell) in row.iter().enumerate() {
                p.say("div", &["c", "sep", when(i == 0, "left")], cell);
            }
        }
    });
}

impl Pages {
    fn routes<'a>(&self, p: &mut P<'a>, c: &Company, names: &Names) {
        let who = self.airline.unwrap_or(c.me as usize);
        p.el("div", &["pick"], |p| {
            for (a, n) in c.airlines.iter().zip(0..) {
                p.button(&[when(usize::from(n) == who, "on")], Act::Do(Ask::Airline(n)), |p| p.text(&a.name));
            }
        });
        let Some(a) = c.airlines.get(who) else { return };
        if a.routes.is_empty() {
            return p.say("div", &["p"], &format!("{} has no routes yet.", a.name));
        }
        let (all, worst) = route_summary(a);
        line(p, &[], "Last quarter, less flight costs", false, &signed(all), tone(all));
        if let Some(r) = worst {
            let label = format!("Biggest loss on {} - {}", names.cities[r.from as usize], names.cities[r.to as usize]);
            line(p, &[], &label, false, &thousands(r.sales - r.cost), "bad");
        }
        let mut routes: Vec<_> = a.routes.iter().collect();
        routes.sort_by_key(|r| std::cmp::Reverse(r.sales - r.cost));
        for r in routes {
            let flown = r.carried > 0;
            let earned = r.sales - r.cost;
            let ends = format!("{} - {}", names.cities[r.from as usize], names.cities[r.to as usize]);
            let mut figures = format!(
                "{} {}, {}, ${}",
                r.planes,
                names.planes[r.model as usize].name,
                some(r.flights, "flight"),
                number(r.fare.into())
            );
            if flown {
                figures += &format!(", {}% full", r.full());
            }
            p.el("div", &["item"], |p| {
                let right = if flown { signed(earned) } else { "New".to_string() };
                line(p, &[], &ends, false, &right, if flown { tone(earned) } else { "" });
                p.say("div", &[], &figures);
            });
        }
    }

    fn compare<'a>(&'a self, room: Room<'a>, p: &mut P<'a>) {
        if self.views.compare.is_none() {
            return;
        }
        let night = room.look.and_then(|l| l.accents.iter().find(|a| a.0 == "night")).map(|a| a.1);
        let back = night.unwrap_or([0x14, 0x18, 0x21, 255]);
        let [body, head] = if room.look.is_some() { Self::STYLE.letters } else { [5.2, 6.4] };
        let scales = Scales::of(room.unit.max(5.8), body, head);
        let table = &self.table;
        p.drawing(&["abiz-compare"], move |pen| mdpages::compare::draw(table, scales, pen, back, None, 1.0));
    }
}

fn airlines<'a>(p: &mut P<'a>, c: &Company) {
    p.el("div", &["four"], |p| {
        for (a, n) in c.airlines.iter().zip(0..) {
            let planes: i32 = a.fleet.iter().map(|f| f.owned).sum();
            p.el("div", &["card"], |p| {
                p.say("div", &["head", when(n == c.me, "me")], &a.name);
                line(p, &[], "Cash", false, &money(a.cash), if a.cash < 0 { "bad" } else { "" });
                line(p, &[], "Cities, routes", false, &format!("{}, {}", a.cities, a.routes.len()), "");
                line(p, &[], "Planes", false, &planes.to_string(), "");
                line(p, &[], "Flown", false, &number(a.passengers.into()), "");
                line(p, &[], "Profit", false, &signed(a.profit), tone(a.profit));
            });
        }
    });
    p.say("div", &["p"], "Flown (passengers) and profit: last quarter.");
}

fn goal<'a>(p: &mut P<'a>, c: &Company, names: &Names) {
    let g = &c.goal;
    let me = c.mine();
    let left = if c.left > 0 { format!("{} left", some(c.left, "quarter")) } else { "Last quarter".to_string() };
    line(p, &[], &c.date, true, &left, if c.left < 4 { "bad" } else { "" });
    p.say("div", &["p"], &format!("To win, do all of this in one year, April to January, by {}.", c.last));
    let thousands_of = |n: i32| format!("{}K", number(n.into()));
    bar(p, format!("Cities linked: {} of {CITIES_TO_WIN}", g.linked), g.linked as f32 / CITIES_TO_WIN as f32);
    let flown = format!("Passengers: {} of {}", thousands_of(g.passengers), thousands_of(g.wanted));
    bar(p, flown, g.passengers as f32 / g.wanted as f32);
    line(p, &[], "Profit this year, 0 or more", false, &signed(g.profit), tone(g.profit));
    line(p, &[], "Cash, over 0", false, &money(me.cash), if me.cash > 0 { "good" } else { "bad" });
    line(p, &[], "Passengers a year at last quarter's rate", false, &thousands_of(g.last_passengers * 4), "");
    if me.red > 0 {
        let words = format!("Cash under 0: {} of {QUARTERS_IN_RED} quarters before you are bankrupt.", me.red);
        p.say("div", &["p", "bad"], &words);
    }
    let linked: Vec<i32> = me.routes.iter().flat_map(|r| [r.from, r.to]).chain([me.home]).collect();
    let missing: Vec<&str> =
        names.cities.iter().zip(0..).filter(|(_, n)| !linked.contains(n)).map(|(name, _)| name.as_str()).collect();
    // A long list says no more than the bar does.
    if !missing.is_empty() && missing.len() <= 12 && missing.len() as i32 == CITIES_TO_WIN - g.linked {
        p.say("div", &["item"], &format!("Still to link: {}.", missing.join(", ")));
    }
}

fn route_summary(a: &Airline) -> (i32, Option<&panels::Route>) {
    let (mut sales, mut costs, mut lowest) = (0, 0, 0);
    let mut worst = None;
    for r in a.routes.iter().filter(|r| r.carried > 0) {
        sales += r.sales;
        costs += r.cost;
        let earned = r.sales - r.cost;
        if earned < lowest && r.sales > 0 && r.fare > 0 && r.flights > 0 && r.planes > 0 && r.from != r.to {
            lowest = earned;
            worst = Some(r);
        }
    }
    // Routes can change before the next report. Only name a loss while both totals still agree.
    let reported = a.passengers > 0 && sales == a.sales && costs == a.flight_costs;
    (sales - costs, worst.filter(|_| reported))
}

/// What goes worst for this airline, if anything does.
fn warning(a: &Airline, names: &Names) -> Option<String> {
    if a.red > 0 {
        return Some(format!("Cash under 0: {} of {QUARTERS_IN_RED} quarters.", a.red));
    }
    let r = route_summary(a).1?;
    let [from, to] = [r.from, r.to].map(|city| names.cities.get(city as usize));
    Some(format!("{} - {} loses money.", from?, to?))
}

/// Beside the game's picture on a device with one screen.
fn dashboard<'a>(p: &mut P<'a>, c: &Company, names: &Names) {
    let (a, g) = (c.mine(), &c.goal);
    p.say("div", &["head"], &c.date);
    p.say("div", &["p"], &format!("{} left", some(c.left, "quarter")));
    p.say("div", &["p", when(a.cash < 0, "bad")], &money(a.cash));
    bar(p, format!("Cities {}/{CITIES_TO_WIN}", g.linked), g.linked as f32 / CITIES_TO_WIN as f32);
    bar(p, format!("Flown {}K", g.passengers), g.passengers as f32 / g.wanted as f32);
    if let Some(trouble) = warning(a, names) {
        p.say("div", &["p", "bad"], &trouble);
    }
}

fn last_quarter<'a>(p: &mut P<'a>, c: &Company) {
    let a = c.mine();
    let cash = |p: &mut P<'a>| line(p, &["item"], "Cash now", false, &money(a.cash), if a.cash < 0 { "bad" } else { "" });
    if a.spent == 0 {
        p.say("div", &["p"], "Finances appear after the first quarter.");
        return cash(p);
    }
    p.say("div", &["head"], "Last quarter");
    line(p, &[], "Route sales", false, &money(a.sales), "");
    if a.hotel_sales != 0 {
        line(p, &[], "Hotel sales", false, &money(a.hotel_sales), "");
    }
    for (label, units) in [
        ("Flights", a.flight_costs),
        ("Repairs", a.repairs),
        ("Adverts", a.adverts),
        ("Service", a.service),
        ("Slot fees", a.slot_fees),
        ("Branch offices", a.office_fees),
        ("Running hotels", a.hotel_costs),
    ] {
        if units != 0 {
            line(p, &[], label, false, &money(-units), "");
        }
    }
    line(p, &["item"], "Profit", true, &signed(a.profit), tone(a.profit));
    cash(p);
}

fn planes<'a>(p: &mut P<'a>, c: &Company, names: &Names, narrow: bool) {
    let mine = c.mine();
    let rows = names.planes.iter().zip(0..).filter_map(|(plane, model)| {
        let own = mine.fleet.iter().find(|f| f.model == model);
        let built = plane.first <= c.year && c.year <= plane.last;
        (built || own.is_some()).then(|| {
            vec![
                plane.name.clone(),
                plane.seats.to_string(),
                miles(plane.range),
                if built { format!("${}M", (plane.price + 50) / 100) } else { "-".to_string() },
                own.map_or("-".to_string(), |f| format!("{}/{}", f.spare, f.owned)),
            ]
        })
    });
    table(p, "planes", &["Plane", "Seats", "Miles", "Price", "Yours"], rows, narrow);
    for o in &mine.orders {
        let name = &names.planes[o.model as usize].name;
        p.say("div", &["p"], &format!("Ordered: {} {name}, here in {}.", o.count, date_of(o.turn)));
    }
    p.say("div", &["p"], &format!("Built in {}, and those you own. Yours: on no route / all.", c.year));
}

fn cities<'a>(p: &mut P<'a>, c: &Company, names: &Names, narrow: bool) {
    let me = c.me as usize;
    let mut order: Vec<_> = c.cities.iter().zip(&names.cities).collect();
    order.sort_by_key(|(city, name)| (std::cmp::Reverse(city.held[me]), name.to_ascii_lowercase()));
    p.say("div", &["p"], "Yours: slots not flown / held. Fee: a slot, every quarter. Open: nobody holds them.");
    let rows = order.into_iter().map(|(city, name)| {
        let (held, flown) = (city.held[me], city.flown[me]);
        let yours = if held > 0 { format!("{}/{held}", held - flown) } else { "-".to_string() };
        vec![name.clone(), yours, thousands(city.fee), (city.slots - city.taken).max(0).to_string()]
    });
    table(p, "cities", &["City", "Yours", "Fee", "Open"], rows, narrow);
}
