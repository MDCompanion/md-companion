// SPDX-License-Identifier: GPL-3.0-only
//! Everything the pages show, read from memory; `draw` has the pages.

pub mod battle;
mod cart;
pub mod compare;
pub mod explored;
mod gear;
mod goals;
mod level;
mod party;
pub mod story;
mod techniques;

use crate::land;
use crate::ram::*;
use crate::wideview::LAYOUT;
use battle::Fight;
use cart::Cart;
use compare::Compare;
use explored::{leader, Ground, CORNER};
use level::Levels;
use mdpages::artmap::Picture;
use mdpages::say;
use mdpages::ui::Look;
use shared::pages::PictureShown;
use shared::starpages::marks::{Chest, Screen, Stands};
use shared::starpages::{Area, Art, Enemy, Member, Scene};
use shared::{blockmap, Bytes};
use story::{Family, Worlds};

/// What the player asked to be shown on the Family and Worlds pages.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Asked {
    /// What each marriage brings.
    pub brings: bool,
    /// How the story goes on down each line.
    pub endings: bool,
    /// What opens a shut tunnel.
    pub gates: bool,
    /// What is in the chests.
    pub insides: bool,
}
say::fields!(Asked { brings, endings, gates, insides });

#[derive(Clone, PartialEq)]
pub struct Views {
    pub party: Vec<Member>,
    pub scene: Scene,
    pub area: Area,
    /// Only in a battle.
    pub enemies: Option<Vec<Enemy>>,
    pub fight: Option<Fight>,
    pub family: Option<Family>,
    pub worlds: Option<Worlds>,
    pub compare: Option<Compare>,
    /// Never in a battle.
    pub goal: Option<&'static str>,
    pub art: Art,
    pub loading: bool,
    pub map_style: &'static str,
    pub unexplored: &'static str,
    pub asked: Asked,
}
say::fields!(Views { party, scene, area, enemies, fight, family, worlds, compare, goal, art, loading, map_style, unexplored, asked });

/// Where the party stands and what the console shows.
#[derive(Clone, Copy)]
struct Spot {
    party: Option<Stands>,
    screen: Screen,
}

#[derive(Default)]
pub struct Reader {
    /// The game's picture on the main screen.
    pub picture: PictureShown,
    pub ground: Ground,
    pub levels: Levels,
    /// The look the pages wear, none for the plain one.
    pub worn: Option<Look>,
    /// Looked for once.
    cart: Option<Option<Cart>>,
    /// The world the party was last seen in: a menu, a counter and a battle belong to none.
    world: Option<i32>,
    /// Those of the last map walked.
    spot: Option<Spot>,
    chests: Vec<Chest>,
}

fn spot(ram: &[u8], picture: PictureShown) -> Spot {
    let [columns, rows] = (LAYOUT.size)(ram);
    let [x, y] = leader(ram);
    let angle = match ram.u8(LEADER + FACING) {
        0 => 270,
        1 => 0,
        3 => 180,
        _ => 90,
    };
    let inside = (0..columns * 32).contains(&x) && (0..rows * 32).contains(&y);
    let [left, top] = (LAYOUT.cameras)(ram)[0];
    Spot { party: inside.then_some(Stands { x, y, angle }), screen: Screen::at(left, top, picture) }
}

/// The objects whose routine is the chests' ($17F3E, on the Japanese copy $17DB8). It keeps the chest's number at +$32.
fn chests(ram: &[u8], japanese: bool) -> Vec<Chest> {
    let routine = if japanese { 0x17db8 } else { 0x17f3e };
    let [columns, rows] = (LAYOUT.size)(ram);
    let all = (0xc300..0xc980).step_by(0x40).filter(|&at| ram.u8(at) & 0x80 != 0 && ram.u32(at + 4) == routine);
    let chest = |at: i32| Chest { x: ram.u16(at + X) - CORNER, y: ram.u16(at + Y) - CORNER, opened: opened(ram, ram.u8(at + 0x32)), white: false };
    all.map(chest).filter(|c| (0..columns * 32).contains(&c.x) && (0..rows * 32).contains(&c.y)).collect()
}

impl Reader {
    /// Another moment was loaded.
    pub fn reset(&mut self) {
        self.ground.reset();
        self.levels.reset();
        self.world = None;
        self.spot = None;
        self.chests.clear();
    }

    /// Whether the copy's code is one the pages know, and whether the enemies' tables and the chests' list were found in
    /// it. All true until the cartridge has been looked at.
    pub fn tables(&self) -> [bool; 3] {
        let found = |cart: &Option<Cart>| cart.as_ref().map_or([false; 3], |c| [true, c.foes.is_some(), c.chests.is_some()]);
        self.cart.as_ref().map_or([true; 3], found)
    }

    /// `picture`: the last map made in the game's own tiles. `simple`, `hidden`: the player's choices on the map.
    pub fn look(&mut self, rom: &[u8], ram: &[u8], frame: u64, picture: Option<&Picture>, [simple, hidden]: [bool; 2], asked: Asked) -> Views {
        let cart = self.cart.get_or_insert_with(|| Cart::find(rom));
        if let Some(cart) = cart.as_mut().filter(|cart| cart.look != self.worn) {
            cart.look.clone_from(&self.worn);
        }
        let cart = cart.as_ref();
        let japanese = crate::japanese::is_japanese(rom);
        let battle = in_battle(ram);
        let walking = (LAYOUT.on_map)(ram) && no_window(ram) && !battle;
        self.ground.look(ram);
        if walking {
            self.spot = Some(spot(ram, self.picture));
            if free(ram) {
                self.chests = chests(ram, japanese);
            }
        }
        // The levels are watched whatever else shows, so that the figures before one are always known.
        let level = cart.and_then(|cart| self.levels.look(frame, rom, ram, cart));
        self.world = cart.and_then(|cart| cart.worlds.get(&ram.u16(SCENE)).copied()).or(self.world);
        let area = self.ground.area();
        let key = blockmap::key(land::NAME, area.map, area.width / 4, area.height / 4);
        let picture = picture.filter(|p| area.on && p.key.split('#').next() == Some(&key));
        let art = picture.map_or_else(Art::default, |p| Art {
            on: true,
            key: p.key.clone(),
            width: p.land.width() as i32,
            height: p.land.height() as i32,
            party: self.spot.and_then(|s| s.party),
            screen: self.spot.map(|s| s.screen),
            chests: self.chests.clone(),
            places: Vec::new(),
        });
        Views {
            party: party::party(ram, japanese, self.worn.as_ref()),
            scene: if battle { Scene::Battle } else if walking { Scene::Walking } else { Scene::Other },
            enemies: battle.then(|| party::enemies(rom, ram, japanese, self.worn.as_ref())),
            fight: cart.filter(|_| battle).and_then(|cart| battle::fight(rom, ram, cart)),
            family: cart.and_then(|cart| story::family(rom, ram, cart)),
            worlds: cart.and_then(|cart| story::worlds(rom, ram, cart, self.world.unwrap_or(-1))),
            compare: cart.and_then(|cart| compare::compare(rom, ram, cart)).or(level),
            goal: if battle { None } else { goals::goal(ram) },
            loading: area.on && !art.on,
            map_style: if simple { "simple" } else { "art" },
            unexplored: if hidden { "hidden" } else { "shown" },
            area,
            art,
            asked,
        }
    }
}
