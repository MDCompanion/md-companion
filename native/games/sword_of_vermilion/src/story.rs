// SPDX-License-Identifier: GPL-3.0-only
//! The story from the first house to the last throne: where it goes next and what to bring. Spoilers all through.
//!
//! Order and places follow the game's own "it happened" bytes, named after the public disassembly
//! (RAMPKORV/sword-of-vermilion-disassembly) and read again in the cartridge: which conversation or victory sets each one,
//! and where the caves' people stand ($20780). Doors, guides and hiding places also from Mike's RPG Center (mikesrpgcenter.com/vermilion). All of it in our own words.

use crate::atlas::{RINGS, RINGS_HELD, TOWNS_SEEN as BEEN};
use shared::Bytes;
use Done::{All, Any};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
    pub x: i32,
    pub y: i32,
    pub name: &'static str,
}
say::fields!(Place { x, y, name });

/// Entrances on the land.
const WYCLIF: Place = Place { x: 8, y: 108, name: "Wyclif" };
const PEAK: Place = Place { x: 7, y: 125, name: "Peak Cave" };
const PARMA: Place = Place { x: 23, y: 69, name: "Parma" };
const TROY: Place = Place { x: 53, y: 76, name: "Cave of Troy" };
const WATLING: Place = Place { x: 104, y: 83, name: "Watling" };
const VERLIN: Place = Place { x: 100, y: 58, name: "Verlin's Cave" };
const DEEPDALE: Place = Place { x: 68, y: 119, name: "Deepdale" };
const BREMEN: Place = Place { x: 34, y: 98, name: "Bremen's Cave" };
const STOW: Place = Place { x: 186, y: 116, name: "Stow" };
const SANGUIOS: Place = Place { x: 157, y: 109, name: "Sanguios Cave" };
const ASTI: Place = Place { x: 202, y: 89, name: "Asti's Cave" };
const KELTWICK: Place = Place { x: 228, y: 68, name: "Keltwick" };
const BLAZON: Place = Place { x: 193, y: 71, name: "Blazon's Cave" };
const NORTH: Place = Place { x: 221, y: 60, name: "Cave to Malaga" };
const MALAGA: Place = Place { x: 196, y: 37, name: "Malaga" };
const HARMONY: Place = Place { x: 253, y: 49, name: "Harmony Cave" };
const BARROW: Place = Place { x: 233, y: 4, name: "Barrow" };
const BURGANDY: Place = Place { x: 193, y: 30, name: "Cave of Burgandy" };
const TADCASTER: Place = Place { x: 154, y: 21, name: "Tadcaster" };
const DARMON: Place = Place { x: 129, y: 2, name: "Darmon's Cave" };
const HELWIG: Place = Place { x: 102, y: 14, name: "Helwig" };
const METHUEN: Place = Place { x: 66, y: 30, name: "Methuen's Cave" };
const SWAFFHAM: Place = Place { x: 23, y: 6, name: "Swaffham" };
const IVORY: Place = Place { x: 45, y: 29, name: "Ivory Cave" };
const RUBY: Place = Place { x: 2, y: 23, name: "Ruby Cave" };
const SAPPHIRE: Place = Place { x: 1, y: 13, name: "Sapphire Cave" };
const EXCALABRIA: Place = Place { x: 90, y: 36, name: "Excalabria" };
const HASTINGS: Place = Place { x: 149, y: 35, name: "Hastings" };
const WHISBY: Place = Place { x: 189, y: 33, name: "Whisby Cave" };
const CARTAHENA: Place = Place { x: 168, y: 87, name: "Cartahena" };
const THULE: Place = Place { x: 190, y: 94, name: "Thule Cave" };
const LONE_TREE: Place = Place { x: 253, y: 55, name: "The lone tree" };

/// Bytes in RAM that are not 0 once something is done.
enum Done {
    Any(&'static [i32]),
    All(&'static [i32]),
}

struct Step {
    done: Done,
    /// There is no way round it. Any other step passed over counts as done once a later one of these is.
    must: bool,
    aim: &'static str,
    /// Where to look, who to ask, what to bring: shown when asked for.
    how: &'static [&'static str],
    at: Place,
}

static STEPS: &[Step] = &[
    Step {
        done: Any(&[0xc720]),
        must: false,
        aim: "Go to your father in Wyclif",
        how: &["Blade lies upstairs in the northwest house. Face him by the bed and choose Talk."],
        at: WYCLIF,
    },
    Step {
        done: Any(&[0xc818]),
        must: true,
        aim: "Find the ring hidden in Peak Cave",
        how: &[
            "Buy a sword in Wyclif and wear it. The man outside the church has a map of the road south.",
            "Bring candles. Use Show signs to find the map chest. Face west. Open, then Take.",
            "The old man with the ring stands in the northwest, behind a door you open from the south.",
        ],
        at: PEAK,
    },
    Step {
        done: Any(&[BEEN + 1]),
        must: false,
        aim: "Go north to Parma",
        how: &["The man behind the equipment shop in Wyclif gives the map of the way."],
        at: PARMA,
    },
    Step {
        done: Any(&[0xc722]),
        must: false,
        aim: "Ask the king of Parma for his ring",
        how: &["He sits in the castle."],
        at: PARMA,
    },
    Step {
        done: Any(&[0xc726]),
        must: false,
        aim: "Bring the king the Treasure of Troy",
        how: &[
            "Two people in Parma give maps: one of the west, where the foes are weaker, and one of the east.",
            "The Cave of Troy lies east. The treasure is on floor 2, in the northeast corner.",
            "Bring a Lantern and a free place in your bag.",
        ],
        at: TROY,
    },
    Step {
        done: Any(&[0xc724]),
        must: false,
        aim: "Take the Treasure of Troy to the king",
        how: &[
            "Rest and save in the church first: once he has it, his guards keep you in the castle.",
            "He asks you to settle in Parma, and goes on asking until you say Yes.",
        ],
        at: PARMA,
    },
    Step {
        done: Any(&[0xc723]),
        must: false,
        aim: "The guards bar the way: face the king again",
        how: &["Talk to him twice. He turns into the Blue Dragon: 1,000 HP."],
        at: PARMA,
    },
    Step {
        done: Any(&[0xc725]),
        must: true,
        aim: "Find the true king of Parma",
        how: &[
            "He is held in the dungeon under the castle. Say No when he asks you to stay, and he gives the Ring of Sky.",
        ],
        at: PARMA,
    },
    Step {
        done: Any(&[BEEN + 2]),
        must: false,
        aim: "Go east to Watling",
        how: &["The man in the house by Parma's gate gives the map. The way passes the Cave of Troy."],
        at: WATLING,
    },
    Step {
        done: Any(&[0xc73e]),
        must: false,
        aim: "Learn why Watling has no young people",
        how: &["The man in the northeast house tells it and gives the map to Verlin's Cave."],
        at: WATLING,
    },
    Step {
        done: Any(&[0xc729]),
        must: false,
        aim: "Destroy the thief of youth in Verlin's Cave",
        how: &[
            "The cave lies north of Watling. He waits on floor 2, in the northeast: the Grey Cyclops, 1,500 HP.",
        ],
        at: VERLIN,
    },
    Step {
        done: Any(&[BEEN + 3]),
        must: false,
        aim: "Go southwest to Deepdale",
        how: &["The villager outside Watling's church now gives the map."],
        at: DEEPDALE,
    },
    Step {
        done: Any(&[0xc72b]),
        must: false,
        aim: "Ask for the king of Deepdale",
        how: &["He is not in his castle. The men there say so, and that he likes to go about in disguise."],
        at: DEEPDALE,
    },
    Step {
        done: Any(&[0xc72c]),
        must: false,
        aim: "Find what the king of Deepdale likes best",
        how: &[
            "Truffles. The man beside the throne room gives the map to Bremen's Cave, in the northwest.",
            "They grow on floor 2, in the north half. Keep a place free in your bag.",
        ],
        at: BREMEN,
    },
    Step {
        done: Any(&[0xc72d]),
        must: true,
        aim: "Bring the truffles to the king of Deepdale",
        how: &["He is the man in the house by the town's entrance. He gives the Ring of Wind."],
        at: DEEPDALE,
    },
    Step {
        done: Any(&[BEEN + 4]),
        must: false,
        aim: "Go far east to Stow",
        how: &[
            "The villager outside Deepdale's church gives the map. Sanguios Cave lies on the way: Stow first.",
        ],
        at: STOW,
    },
    Step {
        done: Any(&[0xc72e, 0xc766]),
        must: false,
        aim: "Look into the cave on the way to Stow",
        how: &[
            "In Stow nobody has time. Go west to Sanguios Cave: a girl on floor 2, in the northwest corner, sells a book for 1,000 kims.",
            "You must buy it to go on, and you will not keep it. Have a place free among your eight books.",
        ],
        at: SANGUIOS,
    },
    Step {
        done: Any(&[0xc72f]),
        must: false,
        aim: "See the king of Stow",
        how: &["He takes the book and all your rings and calls you a thief. The rings come back later."],
        at: STOW,
    },
    Step {
        done: Any(&[0xc730]),
        must: false,
        aim: "Prove your innocence: find who sold you the book",
        how: &[
            "The girl is still in Sanguios Cave. Do not believe her. She turns into the Blue Demon: two heads of 2,800 HP.",
        ],
        at: SANGUIOS,
    },
    Step {
        done: Any(&[0xc77f]),
        must: false,
        aim: "Go back to the king of Stow",
        how: &["The town was attacked while you were away. The tavern keeper then has the map to Asti's Cave."],
        at: STOW,
    },
    Step {
        done: Any(&[0xc731]),
        must: true,
        aim: "Win back your rings in Asti's Cave",
        how: &[
            "The cave lies north of Stow. The demon waits in the middle of floor 2: two heads of 3,500 HP. The Ring of Fire is yours with it.",
        ],
        at: ASTI,
    },
    Step {
        done: Any(&[BEEN + 5, 0xc732]),
        must: false,
        aim: "Stow needs a doctor: Basil in Keltwick",
        how: &["Tell the king of Stow that the rings are safe, and he gives the map. Keltwick lies northeast."],
        at: KELTWICK,
    },
    Step {
        done: Any(&[0xc732]),
        must: false,
        aim: "Bring Doctor Basil to Stow",
        how: &[
            "He sleeps upstairs at Keltwick's inn. Buy the Alarm Clock in the item shop, use it beside him, then Talk.",
        ],
        at: KELTWICK,
    },
    Step {
        done: Any(&[0xc733]),
        must: false,
        aim: "Go back to the king of Stow",
        how: &["He gives the Book of Sanguia, if a place is free among your eight books."],
        at: STOW,
    },
    Step {
        done: Any(&[0xc7a7]),
        must: false,
        aim: "Bearwulf of Keltwick wants to see you",
        how: &["Talk to his son Anselm at home in Keltwick."],
        at: KELTWICK,
    },
    Step {
        done: Any(&[0xc734]),
        must: false,
        aim: "Find Bearwulf in Blazon's Cave",
        how: &[
            "The man behind Keltwick's inn gives the map: the cave lies west. Bearwulf is on floor 1, in the east.",
            "The Poison Shield lies on floor 2, in the southwest corner: while you wear it no enemy can poison you.",
        ],
        at: BLAZON,
    },
    Step {
        done: Any(&[0xc7ab]),
        must: false,
        aim: "Get the key to the cave that leads to Malaga",
        how: &[
            "Bearwulf's house in Keltwick: he gives the Dungeon Key, if your bag has a place. A man outside has the map north.",
        ],
        at: KELTWICK,
    },
    Step {
        done: Any(&[BEEN + 6]),
        must: false,
        aim: "Go through the north cave to Malaga",
        how: &["Use the Dungeon Key at the gate in the cave, and leave by the other side."],
        at: NORTH,
    },
    Step {
        done: Any(&[0xc7a8]),
        must: false,
        aim: "See the princess of Malaga",
        how: &[
            "She waits in the castle and gives the map to Harmony Cave. Talk to the ministers Thar and Luther too: Bruno shows himself only then.",
            "Buy nothing in Malaga's item shop yet: the keeper takes your swords and all your kims.",
        ],
        at: MALAGA,
    },
    Step {
        done: Any(&[0xc7ed]),
        must: false,
        aim: "Find Bruno in Harmony Cave",
        how: &["The cave lies east of Malaga. Bruno stands on floor 1, in the west."],
        at: HARMONY,
    },
    Step {
        done: Any(&[0xc75b]),
        must: false,
        aim: "Bring Bruno the crown",
        how: &["It lies in the east of floor 1. The way there goes down to floor 2 and up again."],
        at: HARMONY,
    },
    Step {
        done: Any(&[0xc73b]),
        must: true,
        aim: "Take the crown to Bruno",
        how: &["He gives the Ring of Water and makes you king of Malaga."],
        at: HARMONY,
    },
    Step {
        done: Any(&[BEEN + 7]),
        must: false,
        aim: "Go northeast to Barrow",
        how: &["Return to Malaga's castle. The man in its southeast gives the map."],
        at: BARROW,
    },
    Step {
        done: Any(&[BEEN + 8]),
        must: false,
        aim: "Go west to Tadcaster",
        how: &["Someone in Barrow's northwest corner gives the map."],
        at: TADCASTER,
    },
    Step {
        done: Any(&[0xc742]),
        must: false,
        aim: "See the king of Tadcaster",
        how: &["Someone came before you, in your name."],
        at: TADCASTER,
    },
    Step {
        done: Any(&[0xc741]),
        must: false,
        aim: "Show Tadcaster who the true prince is",
        how: &["The imposter's men are in town, eating the tavern bare. Talk to them and beat all five."],
        at: TADCASTER,
    },
    Step {
        done: Any(&[0xc73d]),
        must: false,
        aim: "Face the imposter in Darmon's Cave",
        how: &[
            "The man beside the fortune teller's gives the map: northwest of Tadcaster.",
            "Go through the near cave, out on its far side and into the next. He stands at the south wall: the Necromancer, 2,500 HP.",
        ],
        at: DARMON,
    },
    Step {
        done: Any(&[BEEN + 9]),
        must: false,
        aim: "Go west to Helwig",
        how: &["The old man beside Tadcaster's weapon shop gives the map."],
        at: HELWIG,
    },
    Step {
        done: Any(&[0xc7a9]),
        must: false,
        aim: "Learn where the men of Helwig are",
        how: &["The woman behind the inn tells it and gives the map to Methuen's Cave."],
        at: HELWIG,
    },
    Step {
        done: Any(&[0xc744]),
        must: false,
        aim: "Free the men in Methuen's Cave",
        how: &[
            "The cave lies southwest. Go down to floor 2 and up its southeast stairs: they are held in the southeast of floor 1.",
        ],
        at: METHUEN,
    },
    Step {
        done: Any(&[BEEN + 10]),
        must: false,
        aim: "Go west to Swaffham",
        how: &["The young woman behind Helwig's church gives the map."],
        at: SWAFFHAM,
    },
    Step {
        done: Any(&[0xc74a]),
        must: false,
        aim: "Ask the king of Swaffham for the Ring of Earth",
        how: &["He wants a crystal for it and lends the key: keep a place free in your bag."],
        at: SWAFFHAM,
    },
    Step {
        done: Any(&[0xc74b]),
        must: false,
        aim: "Fetch the White Crystal from Ivory Cave",
        how: &[
            "Southeast of Swaffham. Use the White Key at the gate. The Dark Demon stands in the west: 6,500 HP. Then take the crystal.",
        ],
        at: IVORY,
    },
    Step {
        done: Any(&[0xc74c]),
        must: false,
        aim: "Take the White Crystal to the king of Swaffham",
        how: &["He keeps the ring, asks for the Red Crystal and gives the Red Key."],
        at: SWAFFHAM,
    },
    Step {
        done: Any(&[0xc74d]),
        must: false,
        aim: "Fetch the Red Crystal from Ruby Cave",
        how: &[
            "Southwest of Swaffham. Use the Red Key at the gate. The Blood Demon stands in the southeast of floor 2: 7,000 HP.",
        ],
        at: RUBY,
    },
    Step {
        done: Any(&[0xc74e]),
        must: false,
        aim: "Take the Red Crystal to the king of Swaffham",
        how: &["He asks for the Blue Crystal and gives the Blue Key."],
        at: SWAFFHAM,
    },
    Step {
        done: Any(&[0xc74f]),
        must: false,
        aim: "Fetch the Blue Crystal from Sapphire Cave",
        how: &[
            "West of Swaffham. Use the Blue Key at the gate. The Gray Demon stands in the southwest of floor 2: 7,000 HP.",
            "The Critical Sword lies on floor 5, in the northwest corner.",
        ],
        at: SAPPHIRE,
    },
    Step {
        done: Any(&[0xc749]),
        must: true,
        aim: "Take the Blue Crystal to the king of Swaffham",
        how: &["He gives a ring at last."],
        at: SWAFFHAM,
    },
    Step {
        done: Any(&[0xc748]),
        must: true,
        aim: "Look for the ruined town, Excalabria",
        how: &[
            "South of Swaffham, then east, through three caves. An old man on the way has the map.",
            "Knute waits in the northwest of the ruins. He sees that the king's ring is false.",
        ],
        at: EXCALABRIA,
    },
    Step {
        done: Any(&[0xc76b]),
        must: true,
        aim: "Return to Swaffham for the true ring",
        how: &["Aries takes you there at once. The town is in ruins; the last man left tells who has the ring."],
        at: SWAFFHAM,
    },
    Step {
        done: Any(&[BEEN + 12]),
        must: false,
        aim: "Go on past Excalabria to Hastings",
        how: &["Tell Knute first. Then go east and keep to the trees on the left: an old man gives the map."],
        at: HASTINGS,
    },
    Step {
        done: Any(&[0xc745]),
        must: false,
        aim: "Find a way into Cartahena",
        how: &[
            "Talk to the people of Hastings: they know who sells a pass.",
            "Do not eat in the northwest house: the dinner is poisoned, and no church cures it.",
        ],
        at: HASTINGS,
    },
    Step {
        done: Any(&[0xc754, 0xc765]),
        must: true,
        aim: "Buy the pass to Cartahena",
        how: &[
            "Uncle Tibor lives in the forest beside Barrow. Walk east through the trees from the southeast post of the church's fence.",
            "It costs 50,000 kims and takes a place in your bag. Aries takes you to Barrow.",
        ],
        at: BARROW,
    },
    Step {
        done: Any(&[BEEN + 13]),
        must: false,
        aim: "Go south from Hastings to Cartahena",
        how: &["The guard lets you in with the pass."],
        at: CARTAHENA,
    },
    Step {
        done: Any(&[0xc773]),
        must: true,
        aim: "Face whoever sits on Cartahena's throne",
        how: &["Save first: it is the Gold Dragon, 5,000 HP, and its hit is 390 before your armour."],
        at: CARTAHENA,
    },
    Step {
        done: Any(&[0xc784]),
        must: true,
        aim: "Follow Tsarkon",
        how: &[
            "He fled east to Thule Cave. The man in the house in Cartahena's southeast corner gives the key, if your bag has a place.",
        ],
        at: CARTAHENA,
    },
    Step {
        done: All(&[RINGS_HELD + 5, RINGS_HELD + 6, RINGS_HELD + 7]),
        must: true,
        aim: "Win the last three rings in Thule Cave",
        how: &[],
        at: THULE,
    },
    Step {
        done: Any(&[0xc758, 0xc778]),
        must: true,
        aim: "Reach Tsarkon in Thule Cave",
        how: &[
            "From the northwest of floor 3 use the Bronze Key, on floor 2 the Silver Key, on floor 1 the Gold Key. Keep all three.",
            "He fights twice: 5,000 HP, then his true form. Bring everything that heals.",
        ],
        at: THULE,
    },
    Step {
        done: Any(&[0xc77e]),
        must: true,
        aim: "Use the rings at the throne",
        how: &["Return to Cartahena's castle. Stand before the throne and use the Sixteen Rings."],
        at: CARTAHENA,
    },
];

/// Worth a detour from the time the bytes of `set` are, and until one of `clear` is.
struct Extra {
    set: &'static [i32],
    clear: &'static [i32],
    aim: &'static str,
    how: &'static [&'static str],
    at: Place,
}

static EXTRAS: &[Extra] = &[
    Extra {
        set: &[0xc7a7, 0xc734],
        clear: &[0xc769],
        aim: "The Poison Shield",
        how: &["Blazon's Cave, floor 2, southwest corner. While you wear it no enemy can poison you."],
        at: BLAZON,
    },
    Extra {
        set: &[BEEN + 7],
        clear: &[0xc73f],
        aim: "Treasure in the Cave of Burgandy",
        how: &[
            "Southwest of Barrow. On floor 3 lie 8,000 kims, the Graphite Sword and more. The man in Barrow who tells of it wants half afterwards.",
        ],
        at: BURGANDY,
    },
    Extra {
        set: &[0xc744],
        clear: &[0xc786],
        aim: "The Secret Key",
        how: &[
            "Behind Helwig's magic shop, once the men are home. It opens the Secret Cave, where only the cursed Death Sword lies: a shop pays 40,000 for it.",
        ],
        at: HELWIG,
    },
    Extra {
        set: &[0xc744],
        clear: &[0xc736],
        aim: "The Dragon Shield: two lonely people",
        how: &[
            "The old woman in Helwig's northeast corner gives a sketch of herself. An old man behind Keltwick's church would like it.",
        ],
        at: HELWIG,
    },
    Extra {
        set: &[0xc736],
        clear: &[0xc746],
        aim: "The Dragon Shield: show the old woman's sketch",
        how: &["Take it to the old man behind Keltwick's church. Aries takes you there."],
        at: KELTWICK,
    },
    Extra {
        set: &[0xc79a],
        clear: &[0xc78b],
        aim: "The Crimson Armor",
        how: &[
            "The old man's gift: under the lone tree in the mountains northeast of Keltwick. It gives 5 HP back with each step on the road.",
        ],
        at: LONE_TREE,
    },
    Extra {
        set: &[0xc746],
        clear: &[0xc764],
        aim: "The Dragon Shield: show the old man's sketch",
        how: &[
            "Take it to the old woman in Helwig's northeast corner. Have a place free among your eight pieces.",
        ],
        at: HELWIG,
    },
    Extra {
        set: &[BEEN + 12],
        clear: &[0xc755, 0xc757],
        aim: "The Sword of Vermilion: a thief must have your sword",
        how: &[
            "Buy anything in Malaga's item shop. The keeper takes every sword and every kim you have and leaves an Iron Sword.",
            "Spend your kims before: on the pass to Cartahena, armour or books. Sell the swords you do not wear.",
        ],
        at: MALAGA,
    },
    Extra {
        set: &[0xc755],
        clear: &[0xc756, 0xc757],
        aim: "The Sword of Vermilion: why he took it",
        how: &["Your father's servants wait in the church of Hastings. Talk to them all."],
        at: HASTINGS,
    },
    Extra {
        set: &[0xc756],
        clear: &[0xc757],
        aim: "Fetch the Sword of Vermilion",
        how: &["Go back to Malaga's item shop. Have a place free among your eight pieces."],
        at: MALAGA,
    },
    Extra {
        set: &[0xc7c2],
        clear: &[0xc7c3],
        aim: "Titania's Mirror",
        how: &[
            "Buried left of the dead tree in Excalabria. Stand there and choose Seek. It shows the land around you, as often as you like.",
        ],
        at: EXCALABRIA,
    },
];

#[derive(Clone, Debug, PartialEq)]
pub struct Goal {
    pub aim: &'static str,
    pub how: Vec<&'static str>,
    pub at: Option<Place>,
}
say::fields!(Goal { aim, how, at });

#[derive(Clone, Debug, PartialEq)]
pub struct Story {
    /// What the game has asked for, or the next town.
    pub aim: &'static str,
    pub how: Vec<&'static str>,
    pub at: Option<Place>,
    pub done: usize,
    pub steps: usize,
    pub rings: Vec<&'static str>,
    pub extras: Vec<Goal>,
}
say::fields!(Story { aim, how, at, done, steps, rings, extras });

/// The three guardians of Thule Cave: the ring each one's key leads to, and what to know of them.
const GUARDIANS: [(i32, &str); 3] = [
    (7, "Southwest: Luther, the Red Cyclops, 9,999 HP. His Gold Key opens the gate to the Ring of Power."),
    (6, "Southeast: Thar, the Red Demon, two heads of 7,500 HP. His Silver Key: the Ring of Sun."),
    (5, "North: the poisoner, the Red Dragon, 5,000 HP. Her Bronze Key: the Ring of Earth."),
];
const THULE_WAY: &str = "East of Cartahena. Use the Thule Key at the first gate. All three wait on floor 1, up the stairs from floor 2.";

/// How many goods are held, then a word each. RAM.
const GOODS: i32 = 0xc442;
const DIGOT_PLANT: i32 = 0x0c;
const POISONED: i32 = 0xc642;
/// Set by the dinner in Hastings: a poison that no church cures.
const STRONG_POISON: i32 = 0xc76c;

impl Story {
    pub fn read(ram: &[u8]) -> Story {
        let is_set = |&at: &i32| ram.u8(at) != 0;
        let is_done = |step: &Step| match step.done {
            Any(bytes) => bytes.iter().any(is_set),
            All(bytes) => bytes.iter().all(is_set),
        };
        let last = STEPS.iter().rposition(|step| step.must && is_done(step));
        let is_open = |(i, step): (usize, &Step)| !is_done(step) && (step.must || Some(i) > last);
        let done = STEPS.iter().enumerate().position(is_open).unwrap_or(STEPS.len());
        let next = match STEPS.get(done) {
            None => Goal { aim: "The story is told", how: vec!["The land is at peace."], at: None },
            Some(step) if step.how.is_empty() => {
                let left = GUARDIANS.iter().filter(|guard| !is_set(&(RINGS_HELD + guard.0))).map(|guard| guard.1);
                Goal { aim: step.aim, how: std::iter::once(THULE_WAY).chain(left).collect(), at: Some(step.at) }
            }
            Some(step) => Goal { aim: step.aim, how: step.how.to_vec(), at: Some(step.at) },
        };
        let has_cure = (0..ram.u16(GOODS).min(8)).any(|n| ram.u8(GOODS + 3 + n * 2) == DIGOT_PLANT);
        let Goal { aim, how, at } = match () {
            _ if ram.u16(POISONED) == 0 || !is_set(&STRONG_POISON) => next,
            _ if has_cure => Goal { aim: "Use the Digot Plant", how: vec!["Item, Use: it cures what no church can."], at: None },
            _ => Goal {
                aim: "You are poisoned: find the Digot Plant",
                how: vec!["It grows in Whisby Cave, east of Hastings, on the first floor in the east. Keep a place free in your bag."],
                at: Some(WHISBY),
            },
        };
        let is_on = |e: &&Extra| e.set.iter().all(is_set) && !e.clear.iter().any(is_set);
        Story {
            aim,
            how,
            at,
            done,
            steps: STEPS.len(),
            rings: RINGS.into_iter().zip(RINGS_HELD..).filter(|(_, at)| is_set(at)).map(|(name, _)| name).collect(),
            extras: EXTRAS.iter().filter(is_on).map(|e| Goal { aim: e.aim, how: e.how.to_vec(), at: Some(e.at) }).collect(),
        }
    }
}
