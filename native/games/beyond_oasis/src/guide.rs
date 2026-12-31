// SPDX-License-Identifier: GPL-3.0-only
//! The way to the next step, the foes in the room, what each weapon and move takes from them, and the spirits' gems.
//!
//! The harm is from the game's own tables and was tried on foes in the running game.

use crate::atlas::{is_gem, Atlas, Way, Ways, CHEST};
use crate::rooms::Flag;
use crate::status::*;
use crate::story::Step;
use mdpages::say;
use shared::Bytes;
use std::ops::RangeInclusive;

/// What the player has opened with a tap.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Guide {
    /// Chests, keys, locks, switches and the spirits' places on the area's map.
    pub signs: bool,
    /// The way to the next step of the story.
    pub way: bool,
    /// How a guardian is beaten.
    pub boss: bool,
    /// Where the gems lie.
    pub gems: bool,
}
say::fields!(Guide { signs, way, boss, gems });

/// Hearts taken from beaten foes, 1 at the start and 200 at most.
const HEARTS: i32 = OBJECTS + 0x96;
/// From how many hearts on a blow by hand takes how much more.
const STRONGER: [(i32, i32); 7] = [(10, 1), (20, 2), (30, 3), (40, 4), (50, 5), (100, 7), (200, 11)];
/// The least and the most one hit takes with each weapon, by item number from 1. Bows and bombs do not grow with the hearts.
const HARM: [[i32; 2]; 12] = [[1, 1], [5, 5], [6, 6], [6, 10], [8, 8], [3, 3], [4, 4], [5, 5], [5, 5], [6, 7], [7, 9], [8, 8]];
const KNIFE: i32 = 1;
const SWORDS: RangeInclusive<i32> = 2..=5;

fn heart_bonus(hearts: i32) -> i32 {
    STRONGER.iter().rev().find(|step| hearts >= step.0).map_or(0, |step| step.1)
}

fn is_by_hand(id: i32) -> bool {
    id == KNIFE || SWORDS.contains(&id)
}

fn harm_of(id: i32, bonus: i32) -> [i32; 2] {
    let harm = HARM.get(id as usize - 1).copied().unwrap_or([1, 1]);
    if is_by_hand(id) { harm.map(|n| n + bonus) } else { harm }
}

fn span([least, most]: [i32; 2]) -> String {
    if least == most { least.to_string() } else { format!("{least} to {most}") }
}

/// The weapon in hand; with none it is the knife.
fn in_hand(ram: &[u8]) -> i32 {
    ram.u8(WEAPONS + ram.u8(WEAPON_CHOSEN) * 2).max(KNIFE)
}

#[derive(Clone)]
pub struct WayView {
    pub goal: &'static str,
    /// The way there, a line each; empty where the story goes on by itself.
    pub way: Vec<String>,
}
say::fields!(WayView { goal, way });

fn room_name(room: i32) -> String {
    format!("room {}", room_label(room))
}

fn way_words(atlas: &Atlas, ram: &[u8], names: &Names, from: i32, way: Option<&Way>) -> Vec<String> {
    let Some(way) = way else { return vec!["The way from here is not on the map.".into()] };
    let (Some(first), Some(last)) = (way.doors.first(), way.doors.last()) else { return vec!["It is done in this room.".into()] };
    let mut out = vec![if first.fall {
        "Fall through the hole here.".into()
    } else {
        format!("Take the way out in the {}{}.", atlas.side_of(first), if first.duck { ", crouching" } else { "" })
    }];
    if way.doors.len() > 1 {
        let end = atlas.area_of(last.to).filter(|&end| atlas.area_of(from) != Some(end));
        out.push(format!("{} rooms on{}.", way.doors.len(), end.map_or(String::new(), |end| format!(", in {end}"))));
    }
    if let Some((key, _)) = way.lock {
        let nearest = atlas.nearest_chest(ram, from, key).map(|room| match atlas.area_of(room) {
            Some(area) if room != from => format!(" The nearest lies in {area}, {}.", room_name(room)),
            _ => " The nearest lies in this room.".into(),
        });
        out.push(format!("A door on the way needs a {}.{}", names.of(key), nearest.unwrap_or_default()));
    }
    out
}

impl WayView {
    pub fn read(atlas: &Atlas, ram: &[u8], names: &Names, from: i32, step: Step, way: Option<&Way>) -> WayView {
        let way = step.room.map_or(Vec::new(), |_| way_words(atlas, ram, names, from, way));
        WayView { goal: step.goal, way }
    }
}

/// The foes by the kind of their record. The record says what a plain hit takes; where it does not, the most seen.
const FOES: [(i32, &str, Option<i32>); 34] = [
    (0x22, "Ogre", None),
    (0x24, "Dragon", Some(20)),
    (0x26, "Foe", None),
    (0x28, "Knight", None),
    (0x2c, "Plop", None),
    (0x30, "Crab", Some(20)),
    (0x36, "Small bug", None),
    (0x38, "Soldier", None),
    (0x58, "Spider", None),
    (0x68, "Zombie", None),
    (0x6c, "Snake", None),
    (0x6e, "Gun turret", None),
    (0x70, "Rider", None),
    (0x72, "Gargoyle", None),
    (0x74, "Worm", None),
    (0x76, "Bat", Some(1)),
    (0x80, "Fish", Some(3)),
    (0x82, "Spark", Some(8)),
    (0x84, "Foe", None),
    (0x86, "Mage", None),
    (0x88, "Red mage", None),
    (0x8a, "Great worm", None),
    (0x8c, "Stone titan", Some(50)),
    (0x8e, "Beast man", None),
    (0x90, "Silver Armlet", Some(50)),
    (0x92, "Flame", Some(16)),
    (0x9c, "Swamp monster", Some(16)),
    (0x9e, "Its hand", Some(16)),
    (0xa2, "Mage", Some(20)),
    (0xa4, "Foe", None),
    (0xa8, "Serpent", None),
    (0xb4, "The eyes", None),
    (0xb6, "False chest", Some(10)),
    (0xb8, "Agito", None),
];
/// How the guardian of a room is beaten.
const GUARDIANS: [(i32, [&str; 2]); 11] = [
    (0x0105, ["Cut its claw first: its grip costs most.", "Step back when it rises to stamp, then strike again."]),
    (0x0205, ["Strike the hands as they come up at the sides, and the head whenever it shows.", "Dytto's storm hits them all."]),
    (0x0401, ["Stand still until one swoops and lands, step aside and strike.", "Take them one at a time."]),
    (0x050a, ["Strike when it stands still or has bounced off a wall, then step back.", "Run when it jumps: rocks fall."]),
    (0x0704, ["Run when it breathes in, and do not jump.", "Only the small snake in its mouth can be hurt."]),
    (0x0804, ["Shoot it from afar with the best bow.", "Use a sword when the head comes close. Efreet is no help."]),
    (0x0a00, ["As before: strike when it stands still, step back.", "Mind the spikes in the floor."]),
    (0x0a0f, ["Shoot from afar with a bow.", "Cut the green smoke with the knife until it is gone."]),
    (
        0x0b0f,
        ["Send the armlet's light at a side eye: the middle one opens.", "One blow with a strong sword, then again. Keep out of its beam."],
    ),
    (0x0c14, ["Beat the strongest of the foes it calls first.", "It moves about: keep a strong sword and Dytto ready."]),
    (
        0x0c15,
        ["Beat the serpents at the sides first: until then the head takes no harm.", "HYPER bombs or the best arrows, then blows on the head."],
    ),
];

#[derive(Clone)]
pub struct FoeRow {
    pub name: &'static str,
    pub count: i32,
    pub hp: i32,
    pub most: i32,
    /// Blows it still takes with the weapon in hand.
    pub blows: String,
    /// What one of its hits takes, empty when that is not known.
    pub harm: String,
    pub guardian: bool,
}
say::fields!(FoeRow { name, count, hp, most, blows, harm, guardian });

#[derive(Clone)]
pub struct FoesView {
    pub rows: Vec<FoeRow>,
    pub weapon: String,
    pub harm: String,
    pub hp: i32,
    pub hp_max: i32,
    /// How the guardian of this room is beaten.
    pub how: Option<[&'static str; 2]>,
}
say::fields!(FoesView { rows, weapon, harm, hp, hp_max, how });

impl FoesView {
    pub fn read(ram: &[u8], names: &Names, room: i32) -> FoesView {
        let weapon = in_hand(ram);
        let harm = harm_of(weapon, heart_bonus(ram.u16(HEARTS)));
        let how = GUARDIANS.iter().find(|g| g.0 == room).map(|g| g.1);
        let mut rows: Vec<FoeRow> = Vec::new();
        for at in (4..OBJECT_COUNT).map(|i| OBJECTS + i * OBJECT_BYTES) {
            let (kind, hp, most) = (ram.u16(at), ram.u16(at + 0x8a), ram.u16(at + 0x88));
            // A foe that is beaten or not up yet has no health.
            let Some(&(_, name, known)) = FOES.iter().find(|foe| foe.0 == kind && (1..=1000).contains(&hp)) else { continue };
            let plain = Some(ram.u16(at + 0x90)).filter(|&n| n != 0).or(known);
            let blows = |harm: i32| (hp + harm - 1) / harm;
            let row = FoeRow {
                name,
                count: 1,
                hp,
                most: hp.max(most),
                blows: span([blows(harm[1]), blows(harm[0])]),
                harm: plain.map_or(String::new(), |n| n.to_string()),
                guardian: how.is_some() && most >= 50,
            };
            match rows.iter_mut().find(|r| (r.name, r.hp, &r.harm) == (name, hp, &row.harm)) {
                Some(same) => same.count += 1,
                None => rows.push(row),
            }
        }
        rows.sort_by_key(|row| -row.most);
        FoesView { rows, weapon: names.of(weapon), harm: span(harm), hp: ram.u16(HP), hp_max: ram.u16(HP_MAX), how }
    }
}

#[derive(Clone)]
pub struct ArmsRow {
    /// The item's number.
    pub id: i32,
    pub name: String,
    /// Uses left over all of its kind; none without end.
    pub uses: Option<i32>,
    pub harm: String,
    pub held: bool,
    pub in_hand: bool,
}
say::fields!(ArmsRow { id, name, uses, harm, held, in_hand });

/// A weapon lying in the room, beside the one in hand.
#[derive(Clone)]
pub struct Near {
    pub name: String,
    pub uses: i32,
    pub harm: String,
    pub now: String,
}
say::fields!(Near { name, uses, harm, now });

#[derive(Clone)]
pub struct MoveRow {
    /// The presses, with `{A}`, `{B}` and `{C}` for the buttons.
    pub press: &'static str,
    pub does: &'static str,
    pub harm: String,
}
say::fields!(MoveRow { press, does, harm });

/// The number of hearts at which a blow takes more again, and how much.
#[derive(Clone)]
pub struct Next {
    pub at: i32,
    pub bonus: i32,
}
say::fields!(Next { at, bonus });

#[derive(Clone)]
pub struct ArmsView {
    pub rows: Vec<ArmsRow>,
    pub near: Option<Near>,
    pub moves: Vec<MoveRow>,
    pub hearts: i32,
    pub bonus: i32,
    pub next: Option<Next>,
}
say::fields!(ArmsView { rows, near, moves, hearts, bonus, next });

/// A move: its presses, what it does, its harm, and that of its last hit where there are more.
type Move = (&'static str, &'static str, i32, Option<i32>);
const KNIFE_MOVES: &[Move] = &[
    ("{B}", "Stab", 1, None),
    ("Hold {B}, let go", "Strong stab", 4, None),
    ("{B} fast", "Flurry, a hit each", 1, Some(2)),
    ("Run, {B}", "Running stab", 5, None),
    ("Forward x3, {B}", "Lunge", 3, Some(2)),
    ("Back, forward, {B}", "Leap over", 3, Some(6)),
    ("Full circle, {B}", "Spin", 3, None),
    ("{C}, {B}", "Kick in the air", 2, None),
];
/// Those of the plain sword; the others add to it.
const SWORD_MOVES: &[Move] = &[
    ("{B}, {B}", "Two cuts", 5, Some(5)),
    ("{C}, {B}", "Cut in the air", 5, None),
    ("Run, {C}, {B}", "Leaping cut", 6, None),
    ("Circle, back, forward, {B}", "Whirl, last cut", 2, Some(4)),
];

/// The things lying about: eight records from $FF2ABC, kind 8, with the item at +$32 and its uses at +$52.
const LYING: i32 = 0x2abc;
const LYING_BYTES: i32 = 0x5a;

impl ArmsView {
    pub fn read(ram: &[u8], names: &Names) -> ArmsView {
        let hearts = ram.u16(HEARTS);
        let bonus = heart_bonus(hearts);
        let hand = in_hand(ram);
        let row = |id: i32| {
            let slots = (0..WEAPON_SLOTS).map(|i| WEAPONS + i * 2).filter(|&at| ram.u8(at) == id);
            let uses: Vec<i32> = slots.map(|at| ram.u8(at + 1)).collect();
            ArmsRow {
                id,
                name: names.of(id),
                uses: (!uses.contains(&0xff)).then(|| uses.iter().sum()),
                harm: span(harm_of(id, bonus)),
                held: !uses.is_empty(),
                in_hand: id == hand,
            }
        };
        let far = |at: i32| [X, Y].map(|side| (ram.u16(at + side) - ram.u16(OBJECTS + side)).abs()).iter().sum::<i32>();
        let lying = (0..8).map(|i| LYING + i * LYING_BYTES).filter(|&at| ram.u16(at) == 8 && (1..=12).contains(&ram.u16(at + 0x32)));
        let near = lying.min_by_key(|&at| far(at)).map(|at| {
            let id = ram.u16(at + 0x32);
            Near { name: names.of(id), uses: ram.u8(at + 0x52), harm: span(harm_of(id, bonus)), now: span(harm_of(hand, bonus)) }
        });
        // BROAD, DEATH and OMEGA add to every cut what they add to the first.
        let more = if SWORDS.contains(&hand) { harm_of(hand, bonus).map(|n| n - 5) } else { [bonus; 2] };
        let moves = match hand {
            KNIFE => KNIFE_MOVES,
            _ if SWORDS.contains(&hand) => SWORD_MOVES,
            _ => &[],
        };
        let moves = moves.iter().map(|&(press, does, first, last)| {
            let hit = |harm: i32| span(more.map(|n| harm + n));
            let last = last.filter(|&last| last != first).map_or(String::new(), |last| format!(", {}", hit(last)));
            MoveRow { press, does, harm: hit(first) + &last }
        });
        ArmsView {
            rows: (1..=12).map(row).collect(),
            near,
            moves: moves.collect(),
            hearts,
            bonus,
            next: STRONGER.iter().find(|step| step.0 > hearts).map(|&(at, bonus)| Next { at, bonus }),
        }
    }
}

#[derive(Clone)]
pub struct GemRow {
    pub spirit: &'static str,
    pub count: i32,
    pub now: String,
    /// What more gems bring, and from how many on; empty when there is nothing more.
    pub next: String,
}
say::fields!(GemRow { spirit, count, now, next });

/// An area with gems not taken yet, each by its spirit's number.
#[derive(Clone)]
pub struct Left {
    pub area: &'static str,
    pub kinds: Vec<i32>,
}
say::fields!(Left { area, kinds });

#[derive(Clone)]
pub struct GemsView {
    pub rows: Vec<GemRow>,
    pub left: Vec<Left>,
    pub total: usize,
    pub found: usize,
    /// The nearest one, once asked for.
    pub nearest: Option<Vec<String>>,
    /// That the list is short of the gems the game holds; for the page alone.
    pub short: Option<String>,
}
say::fields!(GemsView { rows, left, total, found, nearest });

const MOST_GEMS: i32 = 15;

/// What the page says of a list that lacks places: each spirit has `MOST_GEMS` gems in the game. Only the US copy's list
/// has been compared with the guides.
fn listed_short(us: bool, listed: usize) -> Option<String> {
    let all = SPIRITS.len() * MOST_GEMS as usize;
    (us && listed < all).then(|| format!("{listed} of the {all} gem places are listed."))
}

/// What a spirit does with so many gems, from the spirits' own routines; in two parts, of which the second alone tells the
/// difference.
fn does(spirit: usize, n: i32) -> [String; 2] {
    let quarter = (n + 1) >> 2;
    let more = |what: &str, by: i32| [format!("{what} takes "), if by > 0 { format!("{by} more") } else { "its plain harm".into() }];
    match spirit {
        0 => {
            let share = ["an eighth", "a quarter", "half", "three quarters", "all"].get(quarter as usize).unwrap_or(&"all");
            ["Healing gives ".into(), format!("{share} of your health")]
        }
        1 => more("His fire", quarter),
        2 => more("His claw", n >> 1),
        _ => more("Its bite", quarter),
    }
}

pub struct Gem {
    room: i32,
    kind: i32,
    flag: Flag,
    note: &'static str,
}

/// Every gem whose place is known: those in the rooms' chests, and five that no room's list has. Four of these wait on
/// levels of the Secret Pit, one lies on the Secret Crags.
pub fn all_gems(atlas: &Atlas) -> Vec<Gem> {
    let mut gems: Vec<Gem> = Vec::new();
    for p in &atlas.places {
        for t in atlas.things(p.room).iter().filter(|t| t.kind == CHEST && is_gem(t.item)) {
            let Some(flag) = t.flag.filter(|flag| flag.bank == 1 && gems.iter().all(|g| g.flag.bit != flag.bit)) else { continue };
            gems.push(Gem { room: p.room, kind: t.item - FIRST_GEM, flag, note: if t.after_foes { "beat the foes first" } else { "" } });
        }
    }
    let apart = [
        (0x1000, 0, 0x65, "level 60"),
        (0x1000, 1, 0x66, "level 70"),
        (0x1000, 2, 0x67, "level 80"),
        (0x1000, 3, 0x68, "level 90"),
        (0x1101, 2, 0x6c, ""),
    ];
    gems.extend(apart.map(|(room, kind, bit, note)| Gem { room, kind, flag: Flag { bank: 1, bit }, note }));
    gems
}

impl GemsView {
    /// `ways`: those from the room `from`, when the player wants to know where the gems are.
    pub fn read(atlas: &Atlas, gems: &[Gem], ram: &[u8], names: &Names, from: i32, ways: Option<&Ways>, us: bool) -> GemsView {
        let row = |spirit: usize| {
            let count = ram.u8(STONES + spirit as i32);
            let now = does(spirit, count);
            let next = (count + 1..=MOST_GEMS).find(|&n| does(spirit, n) != now);
            let next = next.map_or(String::new(), |n| format!("{} from {n} on", does(spirit, n)[1]));
            GemRow { spirit: SPIRITS[spirit], count, now: now.concat(), next }
        };
        let open: Vec<&Gem> = gems.iter().filter(|g| !g.flag.is_set(ram)).collect();
        let mut left: Vec<Left> = Vec::new();
        for g in &open {
            let Some(area) = atlas.area_of(g.room) else { continue };
            match left.iter_mut().find(|l| l.area == area) {
                Some(l) => l.kinds.push(g.kind),
                None => left.push(Left { area, kinds: vec![g.kind] }),
            }
        }
        left.iter_mut().for_each(|l| l.kinds.sort());
        let nearest = ways.and_then(|ways| {
            let ways = open.iter().filter_map(|g| Some((g, atlas.way(ram, ways, g.room)?)));
            let (gem, way) = ways.min_by_key(|(_, way)| way.doors.len() + if way.lock.is_some() { 6 } else { 0 })?;
            let away = !way.doors.is_empty();
            let place = if away { format!("{}, {}", atlas.area_of(gem.room)?, room_name(gem.room)) } else { "this room".into() };
            let note = if gem.note.is_empty() { String::new() } else { format!(" ({})", gem.note) };
            let mut words = vec![format!("Nearest: {}'s, in {place}{note}.", SPIRITS[gem.kind as usize])];
            if away {
                words.extend(way_words(atlas, ram, names, from, Some(&way)));
            }
            Some(words)
        });
        GemsView { rows: (0..4).map(row).collect(), left, total: gems.len(), found: gems.len() - open.len(), nearest, short: listed_short(us, gems.len()) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_short_list_is_told_for_the_us_copy_only() {
        assert_eq!(listed_short(true, 57).as_deref(), Some("57 of the 60 gem places are listed."));
        assert_eq!(listed_short(true, 60), None);
        assert_eq!(listed_short(false, 57), None);
    }
}
