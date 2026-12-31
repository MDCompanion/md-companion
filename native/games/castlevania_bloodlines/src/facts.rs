// SPDX-License-Identifier: GPL-3.0-only
//! The two hunters, the special items and how the guardians are beaten.
//!
//! The figures are the game's own. The harm of a blow comes from the weapon's records (John $16170, Eric $168C0), of a
//! thrown thing from its own routine ($1B942 on), what a throw costs from $1B812, and every cost was seen on the running
//! game. Reach, walk and jump were measured there, in pixels.

use shared::facts::Table;

pub struct Figures {
    pub name: &'static str,
    pub weapon: &'static str,
    /// By the weapon's strength.
    pub harm: [i32; 4],
    pub reach: [i32; 4],
    /// Straight up from the ground; John has none.
    pub up: Option<&'static [i32]>,
    pub walk: &'static str,
    pub jump: i32,
    pub only: &'static str,
}

pub struct Throw {
    pub harm: i32,
    /// In jewels.
    pub cost: i32,
    /// Said in the table of the one whose looks its name does not tell.
    pub does: Option<&'static str>,
}

pub struct Special {
    pub name: &'static str,
    pub plain: Throw,
    pub strong: Option<Throw>,
}

pub static HUNTERS: &[Figures] = &[
    Figures {
        name: "John Morris",
        weapon: "Whip",
        harm: [4, 6, 8, 10],
        reach: [65, 65, 75, 89],
        up: None,
        walk: "1.5",
        jump: 51,
        only: "Only John: swings from ceilings, whips slantwise in a jump. Lower ways out of 3-3 and 5-3.",
    },
    Figures {
        name: "Eric Lecarde",
        weapon: "Spear",
        harm: [3, 6, 6, 8],
        reach: [67, 71, 83, 83],
        up: Some(&[80, 94, 110, 112]),
        walk: "1.6",
        jump: 51,
        only: "Only Eric: leaps 134 high on the spear, unhurt, stabs up and slantwise. Upper ways out of 3-3 and 5-3.",
    },
];
/// By the game's own number less one: sacred water, axe, boomerang; the last is a burning weapon's.
pub static SPECIALS: &[Special] = &[
    Special {
        name: "Sacred water",
        plain: Throw { harm: 4, cost: 1, does: None },
        strong: Some(Throw { harm: 7, cost: 4, does: Some("spirals") }),
    },
    Special {
        name: "Axe",
        // One less for each foe it goes through.
        plain: Throw { harm: 10, cost: 1, does: None },
        strong: Some(Throw { harm: 8, cost: 4, does: Some("3 axes") }),
    },
    Special {
        name: "Boomerang",
        plain: Throw { harm: 5, cost: 1, does: None },
        strong: Some(Throw { harm: 6, cost: 4, does: Some("3 fly") }),
    },
    Special { name: "Flame", plain: Throw { harm: 8, cost: 8, does: Some("all round") }, strong: None },
];

/// How each is beaten, shown only after a tap. In our own words, after a public guide
/// (castlevaniadungeon.net/games/cvbfaq.txt).
pub static BEATEN: Table<&str, &str> = Table(&[
    ("13", "Stand at the edge of the picture and strike the head when it comes near, slantwise or in a jump."),
    ("26", "Break the body until the red head is in reach. Be in the air when it lands from a jump. Mind the rubble."),
    (
        "31",
        "Back away from its fire. When it howls the glass above breaks: stand clear, then strike from as far as you reach.",
    ),
    ("53", "Strike while she lays eggs. Rearing up means she is about to swoop. Axes reach her well."),
    (
        "57",
        "Slash the small sickles or dodge them. Jump his low sweep, duck the first blade of wind, jump the second. Axes work well.",
    ),
    (
        "58",
        "First: stand beside the light and strike as he comes out. Then: stand under the true one. Last: jump or duck the sickles, axes when the sky is black.",
    ),
    ("60", "He only raises the water. After each hit he goes to the other side: follow and hit again at once."),
    (
        "76",
        "With the mace: stay close to him. With the axe: when it sticks in the ground after his leap, strike and back off.",
    ),
    ("81", "Only the last hit in a set lowers her strength. A new set of spheres resets the count."),
    ("c", "Keep your distance. Duck under the high thrusts, back off when the spear twirls, strike in between."),
    ("76b", "Two or three hits, then back off from the short punches. Duck under the long one."),
    (
        "6d",
        "About three hits break off its attack. Mind the tail and the three stones. Strike when it bounces near the top.",
    ),
    ("4b", "Strike when it lands or stands still. Duck when it flies past, jump over it when it drives."),
    (
        "1d",
        "Strike the spheres of the two faces away, upwards. When the faces are gone, hit the hourglass. Any hit takes the same.",
    ),
    ("8d", "Stay close and strike low. Back off and jump when the tail lashes."),
]);
