// SPDX-License-Identifier: GPL-3.0-only
//! The way through the whole story, chapter by chapter: what leads from each battle to the next, how each is won, and who and
//! what is easily missed. It gives the story away.
//!
//! The order of battles, the foes whose fall ends one and the story's bits are the game's own: a battle's number is the
//! chapter's first plus the lowest unset bit at $9C53, as the game's own advice counts ($6078), and those foes come from the
//! scripts at $12A4C4. The way between was written after the walkthrough at shrines.rpgclassics.com/genesis/shiningforce, and
//! who joins where was checked against fantasyanime.com/shiningforce/sflist.htm.

use crate::ground::CHAPTER;
use shared::facts::Table;
use shared::Bytes;

pub struct Stretch {
    pub name: &'static str,
    /// The steps that lead to the battle.
    pub way: &'static [&'static str],
    /// Tactical advice, separate from the victory conditions.
    pub fight: &'static [&'static str],
}

pub struct Hero {
    /// The member's record, for the bit that says they have joined.
    pub id: i32,
    pub chapter: i32,
    pub name: &'static str,
    pub r#where: &'static str,
}

pub struct Find {
    pub from: i32,
    pub to: i32,
    pub what: &'static str,
}

/// Battles before each chapter's first ($609E), and how many it has.
static FIRST: &[i32] = &[0, 4, 8, 11, 14, 17, 21, 25];
static COUNT: &[i32] = &[4, 4, 3, 3, 3, 4, 4, 5];
/// The story bits of the battles won in this chapter.
const WON: i32 = 0x9c53;
/// The foes whose fall ends a battle, by their number in it; a battle not named here ends with its last foe.
static LEADERS: Table<i32, &[i32]> = Table(&[
    (1, &[0]),
    (6, &[0]),
    (7, &[1]),
    (9, &[2]),
    (11, &[2]),
    (12, &[0]),
    (13, &[0, 5]),
    (14, &[0]),
    (16, &[0]),
    (18, &[0]),
    (19, &[0]),
    (21, &[0]),
    (23, &[0]),
    (24, &[0]),
    (25, &[0]),
    (27, &[0]),
    (28, &[0]),
    (29, &[0]),
    (30, &[0, 1, 2]),
]);
/// Include the alternative route only where Max can finish without clearing the field.
static VICTORY: Table<i32, &str> = Table(&[
    (1, "the Rune Knight"),
    (2, "every foe or bring Max into Guardiana"),
    (3, "every foe or bring Max into Alterone"),
    (5, "every foe or bring Max into Manarina"),
    (6, "the Skeleton"),
    (7, "the Marionette"),
    (9, "the Master Mage"),
    (10, "every foe or bring Max onto the bridge"),
    (11, "the Silver Knight"),
    (12, "Elliott"),
    (13, "both the Hellhound and the Artillery at the doors"),
    (14, "Balbazak"),
    (16, "the Master Mage"),
    (18, "the Durahan or bring Max into Dragonia"),
    (19, "Kane"),
    (20, "every foe or bring Max to the Demon Castle"),
    (21, "Mishaela"),
    (22, "every foe or bring Max into the tower"),
    (23, "the Demon Master"),
    (24, "Chaos"),
    (25, "the Armed Skeleton at the gate"),
    (27, "Ramladu"),
    (28, "the Colossus in the middle"),
    (29, "Darksol"),
    (30, "all three heads of the Dark Dragon"),
]);
pub static CHAPTERS: &[&str] = &[
    "Runefaust's invasion",
    "The spirit of the holy spring",
    "Runefaust's secret weapon",
    "On to Uranbatol",
    "The great sea",
    "The sacred dragon's heir",
    "The lost civilisation",
    "The ancient castle rises",
];
/// The thirty battles, in order.
pub static BATTLES: &[Stretch] = &[
    Stretch {
        name: "The Ancients' Gate",
        way: &[
            "See the king in the castle north of town.",
            "Gather the Force in town, see the king again, and leave by the south gate.",
        ],
        fight: &["Hold the entrance with your fighters and let the goblins come."],
    },
    Stretch {
        name: "The road home",
        way: &["Leave the gate by the south road."],
        fight: &["The south road is broken. Go north around the mountains, then west."],
    },
    Stretch {
        name: "The road to Alterone",
        way: &["In Guardiana go north into the castle.", "Leave by the south gate and turn to Alterone in the north."],
        fight: &["Meet the bats first. They come ahead of the rest."],
    },
    Stretch {
        name: "Alterone",
        way: &[
            "Talk to the man by the statue in Alterone's bar, then see the king in the castle.",
            "In the cell, search the bars. Khris shows a hidden stair.",
            "Down the stair, south along the hall, west and up.",
        ],
        fight: &["Stand apart: the mage's Blaze burns those side by side."],
    },
    Stretch {
        name: "To Manarina",
        way: &["In Rindo see the mayor in the north of town, then leave by the south."],
        fight: &["Stand apart against the mages and strike the zombies first."],
    },
    Stretch {
        name: "The Cavern of Darkness",
        way: &["In Manarina talk to Otrant behind the north door.", "The wizard there sends you into the cavern."],
        fight: &["Hold the bridge so that they come one by one.", "The Skeleton waits by the chest."],
    },
    Stretch {
        name: "The circus tent",
        way: &[
            "Take the Orb of Light in the cavern and use it at the pool in the north.",
            "Tell Otrant in Manarina, then see Rindo's mayor.",
            "Go to the dock, then into the circus.",
        ],
        fight: &["Put the hardest fighters in front.", "The clowns cast Freeze: do not bunch up."],
    },
    Stretch {
        name: "Shade Abbey",
        way: &[
            "See the mayor, board the ship at the dock and talk to him there.",
            "Stock up and leave Rindo by the south.",
            "In the abbey see the friar by the door on the right, then go north.",
        ],
        fight: &["Stay near the middle and keep Max covered: the Ghoul hits very hard."],
    },
    Stretch {
        name: "Bustoke's quarry",
        way: &["Go through Bustoke to the quarry."],
        fight: &["Spread out before the Master Mage: he casts Freeze."],
    },
    Stretch {
        name: "Outside Bustoke",
        way: &[
            "Take the Moon Stone from the quarry's cave to the first house back in Bustoke. It becomes the Lunar Dew.",
            "Leave town by the stairs near the entrance, east and northeast.",
        ],
        fight: &["Fell the Dark Priests early. They heal."],
    },
    Stretch {
        name: "The Laser Eye",
        way: &["Heal in Bustoke if you need to, then cross to the bridge."],
        fight: &["Keep off the bridge when the Laser Eye fires. It burns its own side too."],
    },
    Stretch {
        name: "Pao prairie",
        way: &["Visit Pao while its wagons stand.", "Follow the wagons over the prairie."],
        fight: &["Let them come in small groups, then ring Elliott."],
    },
    Stretch {
        name: "Uranbatol's gate",
        way: &["Go into Pao again and see the queen's wagon in the east.", "Follow the road to Uranbatol."],
        fight: &[],
    },
    Stretch {
        name: "Uranbatol's dock",
        way: &["Inside the town take the north stairs, then southeast to the guard, then north to the dock."],
        fight: &["Artillery strikes from afar: close in fast, or keep out of its reach."],
    },
    Stretch {
        name: "On the ship",
        way: &["Talk to your people below deck and set out."],
        fight: &["Strong fighters outside, weak ones in the middle.", "They come to you."],
    },
    Stretch {
        name: "The Ring Reef",
        way: &[
            "In Waral see the king in the castle.",
            "East over the bridge, take the boat south to the mermaid between the buoys. Say yes.",
            "On the reef go through the cracked blue building and follow the skeleton.",
        ],
        fight: &["The skeletons here are much harder than before.", "Heal before you meet the hellhounds."],
    },
    Stretch {
        name: "Back at sea",
        way: &[
            "Step south out of the Shining Path and take the boat north to Waral.",
            "See the king and say yes to him.",
        ],
        fight: &["Most come from below. Those at the bow wait for you."],
    },
    Stretch {
        name: "To Dragonia",
        way: &["In Rudo talk to Karin in the north house.", "The boy by the two boulders lets you out."],
        fight: &[],
    },
    Stretch {
        name: "Dragonia",
        way: &["Talk to the small dragon and to Karin.", "Leave by the headquarters."],
        fight: &["Do not let Kane meet your weak ones."],
    },
    Stretch {
        name: "To the Demon Castle",
        way: &[
            "Open the shrine in Dragonia and go down.",
            "In Rudo talk to Karin, then to Krin in the house on the left, then to Karin again.",
        ],
        fight: &[],
    },
    Stretch {
        name: "The Demon Castle",
        way: &["Heal first: Egress takes you back to Rudo.", "Go in."],
        fight: &["Mishaela casts far. Heal, then close in together."],
    },
    Stretch {
        name: "To the Tower of the Ancients",
        way: &[
            "In Prompt's castle take the stairs in the broken room, southwest.",
            "In the cell search the bars and talk to Boken.",
            "See the king, then the man in bed, and leave town by the east.",
        ],
        fight: &[],
    },
    Stretch {
        name: "The Tower of the Ancients",
        way: &["Go up through the tower and out by the lower door."],
        fight: &["The chest by a Steel Claw can be opened only during this fight."],
    },
    Stretch {
        name: "Metapha",
        way: &[
            "See the king in Prompt.",
            "Behind the castle go down the stairs to the wall with the great eye. Use the Orb of Light and step on the sign.",
            "Use the orb again at the pool, then talk to the one on the left.",
        ],
        fight: &["Chaos waits at the far end."],
    },
    Stretch {
        name: "To Runefaust",
        way: &[
            "North in Metapha lay the Sword of Light on the white altar and the Sword of Darkness on the black. Search between them for the Chaos Breaker.",
            "See the king in Prompt and leave town.",
        ],
        fight: &["Only the Armed Skeleton at the gate must fall."],
    },
    Stretch {
        name: "Runefaust Castle",
        way: &[
            "In Runefaust find Mahoto in the north of the castle.",
            "South to the statue, west, and past the two guards to the far castle.",
        ],
        fight: &["All of them must fall. Chests stand up the stairs on the right."],
    },
    Stretch {
        name: "Ramladu",
        way: &["Go on through the castle."],
        fight: &["If he comes down the stairs, leave him room, then ring him."],
    },
    Stretch {
        name: "The Castle of the Ancients",
        way: &[
            "Leave the castle by the stairs on the left.",
            "At the western tip of the land use the Chaos Breaker.",
            "In the building to the north step on the pad.",
        ],
        fight: &["The one in the middle must fall."],
    },
    Stretch { name: "Darksol", way: &["Up the stairs."], fight: &["Leaving with Egress means fighting it all again."] },
    Stretch {
        name: "The Dark Dragon",
        way: &["It follows at once."],
        fight: &["All three heads must fall.", "Its skeletons come back: stand on the black squares where they rise."],
    },
];
/// What is left when a chapter's last battle is won.
pub static CHAPTER_END: &[&[&str]] = &[
    &[
        "Go back in to Alterone's king.",
        "Search the dragon's head west of the hall and pull the chain. Go behind the waterfall.",
    ],
    &["Leave Shade Abbey by the south."],
    &["Go on over the bridge."],
    &["Answer Balbazak and board the ship."],
    &["Sail on."],
    &[
        "Take what the Demon Castle holds before you open the chest on the right: it holds the Sword of Light and ends the chapter.",
    ],
    &["Go through the gate."],
    &[],
];
/// Those who join only if you look for them.
pub static HEROES: &[Hero] = &[
    Hero { id: 17, chapter: 1, name: "Gong", r#where: "at the cabin on the road map, once you can leave the gate" },
    Hero { id: 7, chapter: 1, name: "Gort", r#where: "in Guardiana's pub, after the road home" },
    Hero {
        id: 10,
        chapter: 2,
        name: "Anri",
        r#where: "in Manarina: talk to the woman north of the entrance, then find her upstairs",
    },
    Hero {
        id: 6,
        chapter: 2,
        name: "Arthur",
        r#where: "in Manarina after the spring: past Anri's room, through the library, up the stairs",
    },
    Hero { id: 21, chapter: 2, name: "Amon", r#where: "outside Shade Abbey, after the fight" },
    Hero {
        id: 18,
        chapter: 3,
        name: "Diane",
        r#where: "in Bustoke, the house above the ladders: say yes to the woman who walks about, then talk to Diane",
    },
    Hero { id: 26, chapter: 3, name: "Zylo", r#where: "behind the sealed door in Bustoke: use the Lunar Dew on him" },
    Hero { id: 29, chapter: 4, name: "Jogurt", r#where: "in Pao's chapel: search the bed beside the priest" },
    Hero { id: 4, chapter: 4, name: "Vankar", r#where: "on the prairie where Pao stood, a little northwest" },
    Hero {
        id: 23,
        chapter: 4,
        name: "Kokichi",
        r#where: "where Pao stood: talk twice to the red-haired girl by the last cart",
    },
    Hero {
        id: 13,
        chapter: 4,
        name: "Domingo",
        r#where: "in the second Pao's item shop: let the man in the corner hatch the egg from Manarina",
    },
    Hero { id: 9, chapter: 4, name: "Guntz", r#where: "in the sheep pen of the second Pao" },
    Hero { id: 5, chapter: 4, name: "Earnest", r#where: "down the stairs in Uranbatol, before the dock" },
    Hero { id: 20, chapter: 6, name: "Lyle", r#where: "in Rudo, on top of the tower in the west" },
    Hero { id: 24, chapter: 6, name: "Bleu", r#where: "the small dragon in Dragonia: talk again after the scene" },
    Hero {
        id: 27,
        chapter: 7,
        name: "Musashi",
        r#where: "in Prompt after the king: search the sign between two doors",
    },
    Hero { id: 28, chapter: 8, name: "Hanzou", r#where: "just inside Runefaust: search the bush above you" },
];
/// Things only a search finds: no chest marks them. By the battle they lie before or in.
pub static FINDS: &[Find] = &[
    Find { from: 6, to: 8, what: "Domingo Egg: the machine in the northeast of Manarina. Another town hatches it." },
    Find {
        from: 9,
        to: 11,
        what: "Kokichi's machine in Bustoke, far left: touch it, talk to him, see him fly. Else he never joins.",
    },
    Find { from: 11, to: 11, what: "Kitui Huku: search where the Dark Elves start." },
    Find { from: 13, to: 13, what: "Kenji: in the bushes on the right." },
    Find { from: 28, to: 28, what: "Kaku-chan: the northwest wall, before the fight ends." },
];

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
    pub chapter: i32,
    /// 1 to 30: the battle being fought, or the next one.
    pub battle: i32,
    /// Every battle of the chapter is won.
    pub over: bool,
}
say::fields!(Place { chapter, battle, over });

/// Where the story stands. `fought` is the number in its chapter of the battle on now.
pub fn place(ram: &[u8], fought: Option<i32>) -> Option<Place> {
    let chapter = ram.u8(CHAPTER);
    let index = usize::try_from(chapter - 1).ok()?;
    let count = *COUNT.get(index)?;
    let won = (ram.u8(WON).trailing_ones() as i32).min(count);
    let at = fought.filter(|&n| n < count).unwrap_or(won.min(count - 1));
    Some(Place { chapter, battle: FIRST[index] + at + 1, over: fought.is_none() && won == count })
}

pub fn leaders_of(battle: i32) -> &'static [i32] {
    LEADERS.get(battle).copied().unwrap_or(&[])
}

pub fn win_words(battle: i32) -> String {
    format!("To win, defeat {}.", VICTORY.get(battle).copied().unwrap_or("every foe"))
}

/// The next step in the first chapter, where the game leaves the player to find it.
pub fn next_step(ram: &[u8]) -> Option<&'static str> {
    let bit = |at: i32, bit: i32| ram.u8(at) & bit != 0;
    match [0, 1, 3].map(|i| ram.u8(CHAPTER + i)) {
        [1, 6, 255] => Some("Follow the journey to the Ancients' Gate."),
        [1, 1, 0] => Some("Leave the gate by the south road to Guardiana."),
        [1, 3, 255] => Some(if bit(0x9c56, 64) {
            "Leave through the south gate."
        } else if bit(0x9c5b, 8) {
            "Return to the king for permission to leave."
        } else if bit(0x9c5b, 4) {
            "Follow the road south into town to meet the Force."
        } else if bit(0x9c59, 1) {
            "Take the north road and speak to the king."
        } else {
            "Visit Lowe upstairs, head down to Varios and go back up to Lowe."
        }),
        _ => None,
    }
}

pub fn objective(ram: &[u8]) -> Option<&'static str> {
    match [0, 1, 3].map(|i| ram.u8(CHAPTER + i)) {
        [1, 1, 0] => Some("Defeat the Rune Knight at the gate."),
        [1, 0, 1] => Some("Take Max north around the mountains, then west into Guardiana, or defeat every foe."),
        _ => None,
    }
}
