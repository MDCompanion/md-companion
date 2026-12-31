// SPDX-License-Identifier: GPL-3.0-only
//! Which page is shown: the one the game calls for, or the one the player went to.

/// How a page is reached.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    /// By the arrows, by a swipe, and in the list of all pages.
    Page,
    /// Only from another page.
    Detail,
    /// In the list only, to look something up.
    Reference,
    /// In the player's own part of the list: saves, Tweaks and the like. The game never takes it away. By the arrows
    /// too when it stands in `Nav::included`, or when there is no `Page`.
    Player,
}

/// A page that can be opened now.
#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
    pub id: &'static str,
    /// Its name in the list.
    pub title: String,
    /// Its name while it is shown, if that is another.
    pub label: Option<String>,
    pub kind: Kind,
}

impl Entry {
    pub fn new(id: &'static str, title: &str) -> Entry {
        Entry { id, title: title.to_string(), label: None, kind: Kind::Page }
    }

    pub fn label(self, label: Option<String>) -> Entry {
        Entry { label, ..self }
    }

    pub fn kind(self, kind: Kind) -> Entry {
        Entry { kind, ..self }
    }
}

/// The page the game calls for. When the page or the scene is another than before it comes up at once, unless the
/// player is choosing; otherwise only when they have left the pages alone for a while. Once the game calls for none, the
/// page from before comes back. It does not after a call for the game's starting page with no scene: that is where the
/// panel rests, such as the map while walking.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Wanted {
    pub page: &'static str,
    /// What the page is about, for a page that shows several things: a shop, a battle. Else empty.
    pub scene: &'static str,
}

impl Wanted {
    /// No page is called for, and the one that came up stays: a result, or a game that says itself which page follows.
    pub const STAY: Wanted = Wanted { page: "", scene: "" };
}

/// Seconds that a page stays which the player went to.
const HOLD: f64 = 60.0;
/// The scene is over when so many readings in a row call for no page. Fewer are a gap in it.
const OVER: u32 = 3;

#[derive(Debug)]
pub struct Nav {
    entries: Vec<Entry>,
    /// Shown to begin with and when the one shown is gone; the first of all where this is not there.
    first: &'static str,
    shown: &'static str,
    /// Where `back` goes to, from a page the arrows do not reach.
    from: Option<&'static str>,
    pub list: bool,
    /// The pages of `Kind::Player` that the arrows go through too.
    pub included: Vec<&'static str>,
    touched: f64,
    /// What the game called for last, until that scene is over.
    wanted: Option<Wanted>,
    /// How many readings in a row have called for no page.
    quiet: u32,
    /// The page and the `from` that the player had when the game brought up another. None again once they go elsewhere.
    before: Option<(&'static str, Option<&'static str>)>,
}

impl Default for Nav {
    fn default() -> Nav {
        Nav {
            entries: Vec::new(),
            first: "",
            shown: "",
            from: None,
            list: false,
            included: Vec::new(),
            touched: f64::NEG_INFINITY,
            wanted: None,
            quiet: 0,
            before: None,
        }
    }
}

impl Nav {
    /// Begins with the page the player last went to, else with `first`.
    pub fn start(&mut self, page: &str, first: &'static str, entries: Vec<Entry>) {
        self.first = first;
        let of = |id: &str| entries.iter().find(|e| e.id == id && e.kind == Kind::Page);
        let found = of(page).or_else(|| of(first));
        self.shown = found.map_or("", |e| e.id);
        self.entries = entries;
    }

    pub fn shown(&self) -> &'static str {
        self.shown
    }

    pub fn entries(&self) -> &[Entry] {
        &self.entries
    }

    pub fn entry(&self, id: &str) -> Option<&Entry> {
        self.entries.iter().find(|e| e.id == id)
    }

    fn kind(&self) -> Kind {
        self.entry(self.shown).map_or(Kind::Page, |e| e.kind)
    }

    /// Whether the arrows go through this page.
    fn on_the_way(&self, entry: &Entry) -> bool {
        match entry.kind {
            Kind::Page => true,
            Kind::Player => self.included.contains(&entry.id) || self.entries.iter().all(|e| e.kind != Kind::Page),
            Kind::Detail | Kind::Reference => false,
        }
    }

    fn shown_on_the_way(&self) -> bool {
        self.entry(self.shown).is_none_or(|e| self.on_the_way(e))
    }

    /// The pages in the list, those of the game and those of the player.
    pub fn listed(&self) -> [Vec<&Entry>; 2] {
        let of = |kinds: &[Kind]| kinds.iter().flat_map(|&k| self.entries.iter().filter(move |e| e.kind == k)).collect();
        [of(&[Kind::Page, Kind::Reference]), of(&[Kind::Player])]
    }

    /// Whether the bottom row is needed.
    pub fn row(&self) -> bool {
        self.entries.len() > 1
    }

    /// Whether the arrows lead anywhere.
    pub fn arrows(&self) -> bool {
        self.shown_on_the_way() && self.entries.iter().filter(|e| self.on_the_way(e)).count() > 1
    }

    /// Whether the middle of the row leads back, not to the list.
    pub fn returns(&self) -> bool {
        self.from.is_some() && !self.shown_on_the_way()
    }

    /// Puts the player's page from before in the place of the one the game brought up.
    fn give_back(&mut self) {
        let Some((page, from)) = self.before else { return };
        if self.from.is_some() {
            // The player went on to a page such as the saves. That stays, and back leads to the page from before.
            self.from = Some(page).filter(|p| *p != self.shown).or(from);
        } else {
            (self.shown, self.from) = (page, from);
        }
    }

    /// Takes the pages there are now, and the one the game calls for.
    pub fn update(&mut self, entries: Vec<Entry>, wanted: Option<Wanted>, now: f64) {
        let there = |id: &str| entries.iter().any(|e| e.id == id);
        let first = if there(self.first) { self.first } else { entries.first().map_or("", |e| e.id) };
        let home = if self.first.is_empty() { first } else { self.first };
        if !there(self.from.unwrap_or(self.shown)) {
            self.give_back();
        }
        self.from = self.from.filter(|id| there(id));
        if !there(self.shown) {
            self.shown = self.from.take().unwrap_or(first);
        }
        self.entries = entries;
        let rests = |w: Wanted| w.page == home && w.scene.is_empty();
        let Some(want) = wanted.filter(|w| *w != Wanted::STAY) else {
            if wanted.is_some() && self.wanted.is_some_and(|w| self.entry(w.page).is_some()) {
                (self.quiet, self.before) = (0, None);
                return;
            }
            self.quiet = self.quiet.saturating_add(1);
            if self.quiet >= OVER && !self.wanted.is_some_and(rests) {
                self.give_back();
                (self.wanted, self.before) = (None, None);
            }
            return;
        };
        self.quiet = 0;
        let new = self.wanted.replace(want) != Some(want);
        if self.entry(want.page).is_none() {
            return;
        }
        let busy = self.list || self.kind() == Kind::Player;
        // The player has gone nowhere since the game brought up a page, so the next one takes its place.
        let follows = self.before.is_some() && self.from.is_none();
        if want.page != self.shown {
            if follows || !busy && (new || now - self.touched >= HOLD) {
                self.before = self.before.or(Some((self.shown, self.from)));
                (self.shown, self.from) = (want.page, None);
            } else if self.before.is_some() {
                self.from = Some(want.page);
            }
        }
        if rests(want) || self.before.is_some_and(|b| b.0 == want.page) {
            self.before = None;
        }
    }

    /// The player used a page: it is held from now on.
    pub fn touch(&mut self, now: f64) {
        self.touched = now;
    }

    /// Goes to a page; false when there is none of that name.
    pub fn open(&mut self, page: &str, now: f64) -> bool {
        let Some(entry) = self.entry(page) else { return false };
        let (id, kind) = (entry.id, entry.kind);
        self.touch(now);
        self.list = false;
        let called = self.from.unwrap_or(self.shown);
        if kind == Kind::Page {
            self.from = None;
        } else if id != self.shown {
            // From one such page to another, back still leads to where the player came from.
            self.from = if self.shown_on_the_way() { Some(self.shown) } else { self.from.or(Some(self.shown)) }.filter(|f| *f != id);
        }
        // From the saves or a detail, back still leads to the page the game brought up; any other page is the player's choice.
        if id != called && self.from != Some(called) {
            self.before = None;
        }
        self.shown = id;
        true
    }

    /// To the next page at 1 or the one before at -1, round from the last to the first.
    pub fn step(&mut self, by: isize, now: f64) {
        if self.list || !self.arrows() {
            return;
        }
        let pages: Vec<_> = self.entries.iter().filter(|e| self.on_the_way(e)).map(|e| e.id).collect();
        let at = pages.iter().position(|id| *id == self.shown).unwrap_or(0) as isize;
        self.open(pages[(at + by).rem_euclid(pages.len() as isize) as usize], now);
    }

    /// Closes the list or goes back to where the player came from; false when there is nothing to go back to.
    pub fn back(&mut self, now: f64) -> bool {
        if std::mem::take(&mut self.list) {
            return true;
        }
        let from = self.from.filter(|_| self.returns());
        from.is_some_and(|page| self.open(page, now))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entries() -> Vec<Entry> {
        let of = |id, kind| Entry::new(id, id).kind(kind);
        vec![of("map", Kind::Page), of("party", Kind::Page), of("bag", Kind::Detail), of("saves", Kind::Player)]
    }

    #[test]
    fn the_game_calls_and_the_player_goes() {
        let mut nav = Nav::default();
        let call = |scene| Some(Wanted { page: "map", scene });
        nav.start("party", "", entries());
        nav.update(entries(), None, 0.0);
        assert_eq!(nav.shown(), "party");
        nav.update(entries(), call("walk"), 1.0);
        assert_eq!(nav.shown(), "map");
        // The player's own page stays for a minute, but a fight brings the map's page at once.
        nav.step(-1, 2.0);
        nav.update(entries(), call("walk"), 61.0);
        assert_eq!(nav.shown(), "party");
        nav.update(entries(), call("fight"), 61.5);
        assert_eq!(nav.shown(), "map");
        nav.step(1, 62.0);
        nav.update(entries(), call("fight"), 122.0);
        assert_eq!(nav.shown(), "map");
        // From party to the bag and back.
        nav.step(1, 130.0);
        assert!(nav.open("bag", 130.0) && nav.returns() && !nav.arrows());
        assert!(nav.back(131.0) && nav.shown() == "party" && !nav.back(131.0));
        // Saves are never taken away.
        nav.open("saves", 140.0);
        nav.update(entries(), call("walk"), 900.0);
        assert_eq!(nav.shown(), "saves");
        // A page that is no longer there.
        nav.open("bag", 901.0);
        nav.update(entries().into_iter().filter(|e| e.id != "bag").collect(), None, 902.0);
        assert_eq!(nav.shown(), "party");
        // The arrows come by the saves once the player wants that, and in a game that has nothing else.
        nav.step(1, 903.0);
        assert_eq!(nav.shown(), "map");
        nav.included = vec!["saves"];
        nav.step(-1, 904.0);
        assert!(nav.shown() == "saves" && nav.arrows() && !nav.returns());
        nav.included.clear();
        assert!(!nav.arrows() && nav.returns());
        let own = |id| Entry::new(id, id).kind(Kind::Player);
        nav.update(vec![own("saves"), own("tweaks")], None, 905.0);
        nav.step(1, 906.0);
        assert!(nav.shown() == "tweaks" && nav.arrows() && !nav.returns());
    }

    fn page(id: &'static str) -> Entry {
        Entry::new(id, id)
    }

    /// Pages that are always there, with the map to rest on, the player at their goals.
    fn at_goals() -> (Nav, Vec<Entry>) {
        let mut all = ["map", "goals", "fight", "shop", "level"].map(page).to_vec();
        all.extend(entries().into_iter().filter(|e| matches!(e.kind, Kind::Detail | Kind::Player)));
        let mut nav = Nav::default();
        nav.start("goals", "map", all.clone());
        nav.update(all.clone(), None, 0.0);
        (nav, all)
    }

    fn call(page: &'static str) -> Option<Wanted> {
        Some(Wanted { page, scene: "" })
    }

    /// As many readings without a page as end a scene.
    fn over(nav: &mut Nav, all: &[Entry], now: f64) {
        (0..OVER).for_each(|_| nav.update(all.to_vec(), None, now));
    }

    #[test]
    fn the_page_from_before_comes_back_and_each_scene_brings_its_own() {
        let (mut nav, all) = at_goals();
        nav.update(all.clone(), call("fight"), 1.0);
        assert_eq!(nav.shown(), "fight");
        // The player uses the page without leaving it.
        nav.touch(2.0);
        over(&mut nav, &all, 3.0);
        assert_eq!(nav.shown(), "goals");
        // The next fight is a new one, however short ago the last touch was.
        nav.touch(3.5);
        nav.update(all.clone(), call("fight"), 4.0);
        assert_eq!(nav.shown(), "fight");
        // A page that is there only in the scene.
        let few: Vec<_> = all.iter().filter(|e| e.id != "shop").cloned().collect();
        over(&mut nav, &few, 5.0);
        nav.update(all.clone(), call("shop"), 6.0);
        assert_eq!(nav.shown(), "shop");
        nav.update(few.clone(), None, 7.0);
        assert_eq!(nav.shown(), "goals");
        // Gone for a moment only: it is still the same shop.
        nav.update(all.clone(), call("shop"), 7.1);
        assert_eq!(nav.shown(), "shop");
        over(&mut nav, &few, 8.0);
        assert_eq!(nav.shown(), "goals");
    }

    #[test]
    fn a_page_picked_in_a_scene_stays_through_gaps_and_after_it() {
        let (mut nav, all) = at_goals();
        nav.update(all.clone(), call("fight"), 1.0);
        for _ in 0..OVER - 1 {
            nav.update(all.clone(), None, 1.5);
            assert_eq!(nav.shown(), "fight");
        }
        nav.update(all.clone(), call("fight"), 2.0);
        nav.open("level", 3.0);
        for _ in 0..OVER - 1 {
            nav.update(all.clone(), None, 4.0);
        }
        nav.update(all.clone(), call("fight"), 5.0);
        assert_eq!(nav.shown(), "level");
        over(&mut nav, &all, 6.0);
        assert_eq!(nav.shown(), "level");
    }

    #[test]
    fn scenes_in_a_row_lead_back_to_the_first_page() {
        let (mut nav, all) = at_goals();
        for page in ["fight", "level", "shop"] {
            nav.update(all.clone(), call(page), 1.0);
            assert_eq!(nav.shown(), page);
        }
        over(&mut nav, &all, 2.0);
        assert_eq!(nav.shown(), "goals");
    }

    #[test]
    fn the_saves_and_the_list_stay_and_lead_back_past_the_scene() {
        let (mut nav, all) = at_goals();
        nav.update(all.clone(), call("fight"), 1.0);
        nav.open("saves", 2.0);
        nav.update(all.clone(), call("level"), 3.0);
        assert_eq!(nav.shown(), "saves");
        over(&mut nav, &all, 4.0);
        assert_eq!(nav.shown(), "saves");
        assert!(nav.back(5.0) && nav.shown() == "goals");
        // Back to a fight that is still on, and its page goes with it.
        nav.update(all.clone(), call("fight"), 6.0);
        nav.open("saves", 7.0);
        assert!(nav.back(8.0) && nav.shown() == "fight");
        over(&mut nav, &all, 9.0);
        assert_eq!(nav.shown(), "goals");
        nav.update(all.clone(), call("fight"), 10.0);
        nav.list = true;
        over(&mut nav, &all, 11.0);
        assert!(nav.list && nav.back(12.0) && nav.shown() == "goals");
    }

    #[test]
    fn the_resting_page_and_a_page_that_stays_are_not_taken_back() {
        let (mut nav, all) = at_goals();
        nav.update(all.clone(), call("fight"), 1.0);
        nav.update(all.clone(), call("map"), 2.0);
        over(&mut nav, &all, 3.0);
        assert_eq!(nav.shown(), "map");
        // The walk goes on after a door: no new scene.
        nav.open("goals", 4.0);
        over(&mut nav, &all, 5.0);
        nav.update(all.clone(), call("map"), 6.0);
        assert_eq!(nav.shown(), "goals");
        nav.update(all.clone(), call("fight"), 7.0);
        nav.update(all.clone(), Some(Wanted::STAY), 8.0);
        over(&mut nav, &all, 9.0);
        assert_eq!(nav.shown(), "fight");
        // A page that is gone cannot stay.
        nav.open("goals", 10.0);
        nav.update(all.clone(), call("shop"), 11.0);
        let few: Vec<_> = all.iter().filter(|e| e.id != "shop").cloned().collect();
        (0..OVER).for_each(|_| nav.update(few.clone(), Some(Wanted::STAY), 12.0));
        assert_eq!(nav.shown(), "goals");
        nav.touch(12.5);
        nav.update(all.clone(), call("shop"), 13.0);
        assert_eq!(nav.shown(), "shop");
    }
}
