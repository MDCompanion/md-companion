// SPDX-License-Identifier: GPL-3.0-only
//! What the pages show, read from work RAM and the player's own cartridge.

use crate::areas::{
    area_key, area_name, chests_of, has, loaded_area, names_of, place_of, ways_of, whereabouts, Chest, Way, CRYSTAL,
};
use crate::cart::{self, Cartridge, GOLD, HP, HP_MAX, IN_TALK, LEVEL, POWER, RING_ON, TALK};
use crate::foes::{foes, rings, Foes, Rings};
use crate::level::unlit;
use crate::shop::{compare_view, shop_waits, Compare, Gains, Kind};
use crate::story::{goals_of, story_now, Goal, Story, Told};
use shared::opened::Opened;
use shared::{Bytes, View};

const RINGS: [&str; 5] = ["Power", "Shield", "Time", "Heal", "Protect"];
/// The shop types its question letter by letter, up to two seconds: the offer stays that long.
const TYPING: u64 = 180;

/// What a tap has opened, kept between plays; the marks and the hints wait for the first tap.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Guide {
    /// Chests and ways on over the map.
    pub marks: bool,
    /// A tall place shown whole instead of large.
    pub whole: bool,
    /// How to reach the next goal.
    pub how: bool,
    /// Things beside the road not found yet.
    pub missed: bool,
    /// Where the rings are that Adol does not have.
    pub rings: bool,
}
say::fields!(Guide { marks, whole, how, missed, rings });

impl Opened for Guide {
    fn all(&mut self) -> Vec<(&'static str, &mut bool)> {
        let Guide { marks, whole, how, missed, rings } = self;
        vec![("marks", marks), ("whole", whole), ("how", how), ("missed", missed), ("rings", rings)]
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Status {
    pub level: i32,
    pub hp: i32,
    pub max: i32,
    pub experience: i32,
    pub gold: i32,
    pub ring: &'static str,
    pub power: i32,
}
say::fields!(Status { level, hp, max, experience, gold, ring, power });

/// None with no game.
pub fn status(ram: &[u8]) -> Option<Status> {
    let max = ram.u16(HP_MAX);
    let hp = ram.u16(HP);
    if max == 0 || hp > max {
        return None;
    }
    let active = ram.u8(RING_ON) & 31;
    Some(Status {
        level: ram.u16(LEVEL) + 1,
        hp,
        max,
        experience: ram.u16(cart::EXPERIENCE),
        gold: ram.u16(GOLD),
        ring: (0..5).find(|i| active & 1 << i != 0).map_or("None", |i| RINGS[i]),
        power: ram.u16(POWER),
    })
}

#[derive(Clone, Debug, PartialEq)]
pub struct Mark {
    pub x: i32,
    pub y: i32,
    pub name: String,
    pub open: bool,
}
say::fields!(Mark { x, y, name, open });

#[derive(Clone, Debug, PartialEq)]
pub struct WayOn {
    pub x: i32,
    pub y: i32,
    pub mark: String,
    pub name: &'static str,
    pub fall: bool,
    pub shut: bool,
    /// It leads to the next goal, told once the player has asked how to get there.
    pub next: bool,
}
say::fields!(WayOn { x, y, mark, name, fall, shut, next });

#[derive(Clone, Debug, PartialEq)]
pub struct MapView {
    /// The place and the part of it, by name.
    pub place: &'static str,
    pub name: &'static str,
    /// Adol, in dots of the picture, and the picture's height (a tall place opens large).
    pub x: i32,
    pub y: i32,
    pub height: i32,
    /// What lights this cave while it is too dark to see.
    pub dark: Option<String>,
    /// Which picture of the ground it is: it changes with the area, its light and a wall that opens.
    pub key: String,
    pub chests: Vec<Mark>,
    pub ways: Vec<WayOn>,
}
say::fields!(MapView { place, name, x, y, height, dark, chests, ways });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Views {
    pub guide: Guide,
    pub map: Option<MapView>,
    pub foes: Option<Foes>,
    pub rings: Option<Rings>,
    pub story: Option<Story>,
    pub status: Option<Status>,
    /// Experience still missing for the next level; none at the highest or with no game.
    pub to_next: Option<i32>,
    pub compare: Option<Compare>,
}
say::fields!(Views { guide, map, foes, rings, story, status, to_next, compare });

/// What the cartridge says, read once.
struct Known {
    cart: Cartridge,
    crystal: String,
    goals: Vec<Goal>,
    ways: Vec<Vec<Way>>,
    chests: Vec<Chest>,
}

#[derive(Default)]
pub struct Reader {
    pub guide: Guide,
    pub gains: Gains,
    /// None until the first look; then none for a cartridge that is not known.
    known: Option<Option<Known>>,
    /// The last offer at a counter, its frame and the gold then.
    held: Option<(Compare, u64, i32)>,
    frame: u64,
}

impl Known {
    fn read(rom: &[u8]) -> Option<Known> {
        let cart = Cartridge::read(rom)?;
        let goals = goals_of(&cart.names);
        let crystal = cart::name(rom, CRYSTAL);
        Some(Known { goals, crystal, ways: ways_of(rom), chests: chests_of(rom), cart })
    }

    fn map(&self, ram: &[u8], guide: Guide, story: Option<&Story>) -> Option<MapView> {
        let at = whereabouts(ram)?;
        let seen = |x: i32| x >= at.left && x < at.left + at.width;
        let chests = self.chests.iter().filter(|c| guide.marks && c.area == at.area).map(|c| {
            let open = has(ram, c.thing);
            let name = if open {
                "Empty".to_string()
            } else if c.thing == CRYSTAL {
                self.crystal.clone()
            } else {
                self.cart.names[c.thing as usize].clone()
            };
            Mark { x: c.x - at.left, y: c.y, name, open }
        });
        let mut ways: Vec<WayOn> = Vec::new();
        if guide.marks || guide.how {
            for w in &self.ways[at.area as usize] {
                if !seen(w.x) {
                    continue;
                }
                let x = w.x - at.left;
                let travel = at.area == 0 && w.to != 1;
                let open = (w.open)(ram);
                let sign = WayOn {
                    x,
                    y: w.y,
                    mark: String::new(),
                    name: if travel { "Travel map" } else { area_name(w.to) },
                    fall: w.fall,
                    shut: !travel && !open,
                    next: guide.how && open && story.and_then(|s| s.next) == Some(*w),
                };
                // One sign per spot, including the bridge's travel map. If a route
                // uses this spot, its label and lock state must belong to that exit.
                match ways.iter_mut().find(|o| o.x == x && o.y == w.y) {
                    Some(twin) if sign.next => *twin = sign,
                    Some(_) => {}
                    None => ways.push(sign),
                }
            }
        }
        // Letter the whole room first. In the shaft, D must stay D when the other
        // ways are hidden. A leads back to the first tunnel.
        ways.sort_by_key(|w| (w.x, w.y));
        for (way, mark) in ways.iter_mut().zip('A'..) {
            way.mark = mark.to_string();
        }
        ways.retain(|w| guide.marks || w.next);
        Some(MapView {
            place: place_of(at.area, names_of(&self.cart.names)),
            name: area_name(at.area),
            x: at.x,
            y: at.y,
            height: at.height,
            dark: unlit(ram).then(|| self.cart.names[24].clone()),
            key: area_key(ram),
            chests: chests.collect(),
            ways,
        })
    }
}

impl Reader {
    /// The cartridge has been looked at and is one the pages know.
    pub fn knows(&self) -> bool {
        matches!(self.known, Some(Some(_)))
    }

    /// Recalculate only the fight between regular page readings, without advancing the shop or item tracker.
    pub fn current_foes(&self, ram: &[u8]) -> Option<Foes> {
        let cart = &self.known.as_ref()?.as_ref()?.cart;
        status(ram).map(|_| foes(ram, cart))
    }
}

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], frame: u64) -> Views {
        // Another moment was loaded: what was seen before did not lead here.
        if frame < self.frame {
            (self.gains, self.held) = (Gains::default(), None);
        }
        self.frame = frame;
        let guide = self.guide;
        let now = status(ram);
        let Some(known) = self.known.get_or_insert_with(|| Known::read(rom)) else {
            return Views { guide, status: now, ..Views::default() };
        };
        let cart = &known.cart;
        let gain = self.gains.look(frame, ram, cart);
        let mut compare = compare_view(ram, rom, cart);
        let gold = ram.u16(GOLD);
        match &self.held {
            _ if compare.as_ref().is_some_and(|c| c.kind == Kind::Buy) => {
                self.held = compare.clone().map(|c| (c, frame, gold));
            }
            Some((held, since, paid))
                if !shop_waits(ram) && ram.u32(TALK) == IN_TALK && gold == *paid && frame - since < TYPING =>
            {
                compare = Some(Compare { place: None, ..held.clone() });
            }
            _ => self.held = None,
        }
        let area = now.as_ref().and_then(|_| loaded_area(rom, ram));
        let mut story = now.as_ref().map(|_| {
            let told = Told {
                goals: &known.goals,
                things: &cart.names,
                crystal: &known.crystal,
                ways: &known.ways,
                chests: &known.chests,
            };
            story_now(&told, ram, area)
        });
        let map = area.and_then(|_| known.map(ram, guide, story.as_ref()));
        if let (Some(story), Some(map)) = (&mut story, &map) {
            if let Some(exit) = map.ways.iter().find(|w| w.next && !w.shut) {
                story.mark_exit(&exit.mark);
            }
        }
        Views {
            guide,
            map,
            foes: now.as_ref().map(|_| foes(ram, cart)),
            rings: now.as_ref().map(|_| rings(ram, cart)),
            to_next: now.as_ref().and_then(|_| cart.to_next(ram)),
            story,
            status: now,
            compare: compare.or(gain),
        }
    }
}
