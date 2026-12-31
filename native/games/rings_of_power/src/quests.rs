// SPDX-License-Identifier: GPL-3.0-only
//! SPOILERS for the whole game: every errand of the quest, and the flags the game itself keeps for each.
//!
//! The game keeps its story in 184 bits from $FFC326 (bit n of byte n/8, low bit first). Bits 0 to 160 are the things of
//! the world, one line of six bytes each at $D601E: a person present, a thing lying, hidden or carried (1 until it is
//! taken), a door or chest (1 once open). From 161 on they are what has been said and done. Held things are one bit each:
//! rings with the party's record, keys at $FFC33E, items at $FFC340, papers at $FFC345; trade goods are counted, a byte
//! each from $FFC34A. The layouts are after https://github.com/Dayset/RoPSegaMD16 (docs/logic.md, docs/npc-by-location.md);
//! each errand was then read from the cartridge's tables and talk. The places are those of the anchor table at $D1D00;
//! the game writes a place 117,113 as 11'7" 11'3".

use shared::Bytes;

const STORY: i32 = 0xc326;
const GOODS: i32 = 0xc34a;

/// What an errand may ask of the game.
pub struct Story<'a> {
    ram: &'a [u8],
    rings: i32,
    /// How far the academy's opening is.
    school: i32,
    warn: bool,
}

impl Story<'_> {
    pub fn read(ram: &[u8]) -> Story<'_> {
        let owner = 0x2b4 + ram.u16(0x2b2) * 0x34;
        let is_party = owner + 0x34 <= 0xe82 && ram.u16(owner) & 15 == 1;
        let rings = if is_party { ram.u8(owner + 46) | (ram.u8(owner + 47) & 7) << 8 } else { 0 };
        Story { ram, rings, school: ram.u8(0xc33a) & 15, warn: ram.u8(0x316) & 4 != 0 }
    }

    fn bit(&self, at: i32, n: i32) -> bool {
        self.ram.u8(at + (n >> 3)) >> (n & 7) & 1 != 0
    }

    /// Story bit `n` is set.
    fn on(&self, n: i32) -> bool {
        self.bit(STORY, n)
    }

    /// Story bit `n` is clear: the thing has been taken, the person has left or joined.
    fn off(&self, n: i32) -> bool {
        !self.on(n)
    }

    /// Held now: a key (12), an item (13), a paper (17) or a trade good (14).
    fn has(&self, kind: i32, n: i32) -> bool {
        match kind {
            12 => self.bit(0xc33e, n),
            13 => self.bit(0xc340, n),
            17 => self.bit(0xc345, n),
            _ => self.ram.u8(GOODS + n) > 0,
        }
    }

    fn ring(&self, n: i32) -> bool {
        self.rings >> n & 1 != 0
    }

    /// The place in the party, 1 to 5, is taken: Slash, Feather, Mortimer, Obliky, Alexi.
    fn joined(&self, n: i32) -> bool {
        self.ram.u16(0xe82 + 2 * n) != 0
    }
}

pub struct Step {
    /// Column and row.
    pub at: [i32; 2],
    pub done: fn(&Story) -> bool,
    /// Can be done before the steps above it, so its being done says nothing of them.
    pub loose: bool,
    /// Whom to ask, what to do or bring.
    pub text: &'static str,
}

pub struct Quest {
    pub id: &'static str,
    pub title: &'static str,
    /// What is sought, told without the way.
    pub aim: &'static str,
    /// Finished whatever its steps say.
    pub end: fn(&Story) -> bool,
    pub steps: &'static [Step],
}

impl Quest {
    /// Where it stands: the step to do, or how many there are once it is over. It goes on from the last step the game says
    /// is done, for a step can be done without the ones before it leaving a trace; a loose step only counts in its turn.
    pub fn step(&self, s: &Story) -> usize {
        if (self.end)(s) {
            return self.steps.len();
        }
        let mut i = self.steps.iter().rposition(|step| !step.loose && (step.done)(s)).map_or(0, |i| i + 1);
        while i + 1 < self.steps.len() && (self.steps[i].done)(s) {
            i += 1;
        }
        i.min(self.steps.len() - 1)
    }
}

/// Every quest's step, in the order of `QUESTS`.
pub fn progress(ram: &[u8]) -> Vec<usize> {
    let story = Story::read(ram);
    QUESTS.iter().map(|q| q.step(&story)).collect()
}

/// The first quest that is not over.
pub fn next(steps: &[usize]) -> usize {
    QUESTS.iter().zip(steps).position(|(q, &step)| step < q.steps.len()).unwrap_or(0)
}

/// In the order that lets each lean on those before it.
pub static QUESTS: &[Quest] = &[
    Quest {
        id: "school",
        title: "First steps",
        aim: "Learn from Thalmus at the academy in Mind.",
        end: |s| s.on(164),
        steps: &[
            Step { at: [116, 113], done: |s| matches!(s.school, 3 | 7 | 11), loose: false, text: "Find Thalmus at the back of the academy." },
            Step { at: [120, 107], done: |s| s.school == 7 && s.has(17, 6), loose: false, text: "Visit Ak Thul in the temple by the square." },
            Step { at: [116, 113], done: |s| s.school == 11 || s.on(163), loose: false, text: "Take the tome back to Thalmus." },
            // The party can start with the map. It makes the key unnecessary but says nothing about the lessons.
            Step { at: [116, 113], done: |s| s.off(9) || s.has(12, 0) || s.has(13, 6), loose: true, text: "If you need the map, take the key beside the bed in Thalmus's room." },
            Step { at: [116, 113], done: |s| s.off(12) || s.has(13, 6), loose: true, text: "Open the chest in Thalmus's room for the map." },
            Step { at: [116, 113], done: |s| s.off(10) || s.warn, loose: false, text: "Pick up Warn near the map chest." },
            Step { at: [118, 119], done: |s| s.off(8), loose: false, text: "Ask the hermit Algoro in the hills south of Mind about your quest. He attacks: beat him and take the Eye." },
            Step { at: [116, 113], done: |s| s.on(164), loose: false, text: "Show the Eye to Thalmus. Save first: his meeting sends you far away." },
        ],
    },
    Quest {
        id: "slash",
        title: "Find Slash",
        aim: "A knight for your party. Hack, master of the knights in Division, was Thalmus's friend.",
        end: |s| s.joined(1) || s.off(13),
        steps: &[
            Step { at: [170, 108], done: |s| s.on(165), loose: false, text: "Talk to Hack in the Guild of Pieces in Division." },
            Step { at: [172, 114], done: |s| s.off(15), loose: false, text: "Climb down the ladder before Division's temple. Beat the black priest Scourge and take his key." },
            Step { at: [170, 108], done: |s| s.off(18), loose: false, text: "Show that key to the guard of the guild's treasury and take the knights' symbol from the chest." },
            Step { at: [170, 108], done: |s| s.off(13), loose: false, text: "Show the symbol to Hack. Slash joins you." },
        ],
    },
    Quest {
        id: "feather",
        title: "Find Feather",
        aim: "An archer for your party. Arrow, mistress of the archers in Speed, will send her best student.",
        end: |s| s.joined(2) || s.off(21),
        steps: &[
            Step { at: [43, 144], done: |s| s.on(20) || s.has(14, 8), loose: false, text: "Buy flowers at the store in Perfection, for the woman at the archers' door in Speed." },
            Step { at: [11, 89], done: |s| s.on(20), loose: false, text: "Show her the flowers. She lets you upstairs and tells of the sextant." },
            Step { at: [16, 93], done: |s| s.off(23) || s.has(14, 4) || s.off(22), loose: true, text: "Pick up a flip stone in the old factory, in the south-east corner of Speed." },
            Step { at: [18, 81], done: |s| s.off(22), loose: true, text: "Show the flip stone to Lenny in the jail of Speed. He gives you a map of the mines." },
            Step { at: [11, 89], done: |s| s.has(13, 2), loose: false, text: "Show the map to Arrow, upstairs. She gives you the archers' symbol." },
            Step { at: [36, 80], done: |s| s.off(21), loose: false, text: "Clear the Mines of Misery in the hills east of Speed and show the symbol to Quill. Feather joins you." },
        ],
    },
    Quest {
        id: "sextant",
        title: "The sextant",
        aim: "A pirate hid it behind a waterfall. With it the game's own map tells where you are.",
        end: |s| s.has(13, 7) || s.off(146),
        steps: &[
            Step { at: [38, 88], done: |s| s.off(146), loose: false, text: "Open the chest in the cave behind the falls, west of Cathedral." },
        ],
    },
    Quest {
        id: "alexi",
        title: "Find Alexi",
        aim: "A conjurer for your party. Haze, mistress of the conjurers in Perfection, will help once her door is open.",
        end: |s| s.joined(5) || s.off(41),
        steps: &[
            Step { at: [82, 54], done: |s| s.off(45), loose: false, text: "Sail to the small island north of Kaos and beat the old conjurer for his fire key. He keeps it even if you bring him his egg." },
            Step { at: [54, 108], done: |s| s.off(49), loose: false, text: "Sail to the Fire Cave south of Cathedral and open its chest for the flame wood." },
            Step { at: [40, 136], done: |s| s.has(12, 3) || s.on(173), loose: false, text: "Show the flame wood to the conjurer in Perfection's restaurant. He gives you the key to the guild." },
            Step { at: [36, 139], done: |s| s.on(173), loose: false, text: "Talk to Haze at the top of the conjurers' guild. She gives you her symbol." },
            Step { at: [154, 171], done: |s| s.has(13, 3) || s.on(170), loose: true, text: "Flemm in Blood has the necromancers' symbol. He sees you once his doorman's corpse is buried: see Mortimer." },
            Step { at: [36, 139], done: |s| s.on(170), loose: false, text: "Show the necromancers' symbol to Haze." },
            Step { at: [36, 139], done: |s| s.off(41), loose: false, text: "Talk to Alexi downstairs in the guild. She joins you and brings a ruby." },
        ],
    },
    Quest {
        id: "obliky",
        title: "Find Obliky",
        aim: "An enchanter for your party. Xylotyl of Kaos can only be found through his secretary.",
        end: |s| s.joined(4) || s.off(31),
        steps: &[
            Step { at: [11, 81], done: |s| s.off(37), loose: false, text: "Search the crypt under Speed's temple for the holy mirror." },
            Step { at: [106, 80], done: |s| s.on(171), loose: false, text: "Show the mirror to the man in the cell of the temple in Kaos." },
            Step { at: [105, 83], done: |s| s.has(13, 8) || s.on(32), loose: true, text: "Buy a bingo card for 10 gold in the Tower of Kaos, one floor up." },
            Step { at: [106, 80], done: |s| s.on(32), loose: false, text: "Show the bingo card to the man in the cell." },
            Step { at: [105, 83], done: |s| s.on(172), loose: false, text: "By night, talk to Xylotyl on top of the tower. He gives you his symbol." },
            Step { at: [36, 139], done: |s| s.has(13, 5) || s.on(169), loose: true, text: "Haze in Perfection gives you the conjurers' symbol: see Alexi." },
            Step { at: [105, 83], done: |s| s.on(169), loose: false, text: "By night, show the conjurers' symbol to Xylotyl." },
            Step { at: [137, 189], done: |s| s.off(31), loose: false, text: "Talk to Obliky at the Drunken Dragon, south of Blood. He joins you." },
        ],
    },
    Quest {
        id: "mortimer",
        title: "Find Mortimer",
        aim: "A necromancer for your party. Flemm in Blood sees nobody during a burial.",
        end: |s| s.joined(3) || s.off(29),
        steps: &[
            Step { at: [154, 171], done: |s| s.off(27) || s.off(24) || s.on(25), loose: false, text: "In Blood's academy, ask the man at Flemm's door about your quest. Search the bookshelves for the lab key." },
            Step { at: [154, 171], done: |s| s.off(24) || s.on(25), loose: false, text: "Take the corpse out of the lab." },
            Step { at: [156, 183], done: |s| s.on(25), loose: false, text: "By night, bring the corpse to Old Tsalami's grave on the hill south of Blood." },
            Step { at: [154, 171], done: |s| s.on(168), loose: false, text: "Talk to Flemm. He gives you the necromancers' symbol." },
            Step { at: [105, 83], done: |s| s.has(13, 4) || s.on(167), loose: true, text: "Xylotyl of Kaos gives you the enchanters' symbol: see Obliky." },
            Step { at: [154, 171], done: |s| s.on(167), loose: false, text: "Show the enchanters' symbol to Flemm." },
            Step { at: [145, 170], done: |s| s.off(29), loose: false, text: "Talk to Mortimer in the guild hall north of Blood. He joins you." },
        ],
    },
    Quest {
        id: "ring1",
        title: "Ring of Thought",
        aim: "A statue of Nexus in the Great Cathedral has lost an eye.",
        end: |s| s.ring(1),
        steps: &[
            Step { at: [36, 139], done: |s| s.has(13, 30), loose: true, text: "You need the ruby Alexi brings when she joins: see Alexi." },
            Step { at: [52, 84], done: |s| s.has(17, 27) || s.off(61), loose: false, text: "With the ruby, touch the one-eyed statue in the Great Cathedral. It gives you a scroll." },
            Step { at: [35, 222], done: |s| s.off(61), loose: false, text: "Show the scroll to Bob in Sunrise." },
            Step { at: [60, 177], done: |s| s.off(114), loose: true, text: "Pick up the skull in the Shady Rest funeral home." },
            Step { at: [55, 60], done: |s| s.off(115), loose: true, text: "Pick up the goblet in the house north of Cathedral." },
            Step { at: [106, 80], done: |s| s.off(34), loose: true, text: "Beat the black priests in the temple of Kaos and take their whip." },
            Step { at: [263, 154], done: |s| s.on(113), loose: false, text: "Between the temples of Sun and Moon five guards each ask for a thing. Show in turn: the sorcerers' symbol, the whip, the skull, the goblet, the ruby." },
            Step { at: [263, 154], done: |s| s.ring(1), loose: false, text: "Take the ring on the lowest floor." },
        ],
    },
    Quest {
        id: "ring4",
        title: "Ring of Advancement",
        aim: "The queen of Richi knows of it, and wants a favour.",
        end: |s| s.ring(4),
        steps: &[
            Step { at: [204, 46], done: |s| s.on(177), loose: false, text: "Ask the man in the observatory west of Richi about your quest. He gives you the plans of a lens." },
            Step { at: [48, 74], done: |s| s.has(14, 9) || s.on(72), loose: true, text: "Buy a bundle of tomes at the store in Cathedral." },
            Step { at: [174, 202], done: |s| s.on(72), loose: false, text: "Show the plans, then the tomes, to the master of the glass works in Shard." },
            Step { at: [238, 135], done: |s| s.has(14, 19) || s.has(13, 18) || s.on(178), loose: true, text: "Search for magic sand in the north-west corner of Mesa." },
            Step { at: [174, 202], done: |s| s.has(13, 18) || s.on(178), loose: false, text: "Show the sand to the glass blower upstairs in Shard. He makes the lens." },
            Step { at: [204, 46], done: |s| s.on(178), loose: false, text: "Show the lens to the man in the observatory." },
            Step { at: [219, 41], done: |s| s.on(66), loose: false, text: "Ask the queen of Richi about your quest. She opens the way to the crypt." },
            Step { at: [219, 41], done: |s| s.ring(4), loose: false, text: "In the crypt under the south-east tower, step on every square of the floor to get past. Beat Imino and take the ring." },
        ],
    },
    Quest {
        id: "ring7",
        title: "Ring of Mutation",
        aim: "It has taken the form of a woman, and must see its own picture.",
        end: |s| s.ring(7),
        steps: &[
            Step { at: [137, 189], done: |s| s.off(39), loose: false, text: "Beat the enchanters on the ground floor of the Drunken Dragon and take their picture of the ring." },
            Step { at: [241, 143], done: |s| s.ring(7), loose: false, text: "Show the picture to the woman upstairs in the inn of Mesa." },
        ],
    },
    Quest {
        id: "ring3",
        title: "Ring of Division",
        aim: "The king of Doggania is ill, and his regent is not to be trusted.",
        end: |s| s.ring(3),
        steps: &[
            Step { at: [152, 19], done: |s| s.on(174) || s.off(53), loose: true, text: "Ask Fiver in Commerce about his city and let him leave. Do not kill him: he can save your life later." },
            Step { at: [121, 137], done: |s| s.off(65), loose: false, text: "Search the south-east corner of the swamp hut for the witch's finger bone." },
            Step { at: [120, 133], done: |s| s.off(63), loose: false, text: "In the witch Hideous's hut, use the finger bone to end her, then take the lock of hair." },
            Step { at: [34, 214], done: |s| s.off(60), loose: false, text: "Show the hair to Sarah in the old people's home in Sunrise. She gives you the king's key." },
            Step { at: [30, 217], done: |s| s.off(57), loose: true, text: "Search beside the bed in the children's house in Sunrise for the key to their cellar." },
            Step { at: [32, 219], done: |s| s.off(59), loose: true, text: "Take the Milk of Youth from the cellar in Sunrise." },
            Step { at: [131, 156], done: |s| s.ring(3), loose: false, text: "Give the milk to the king himself, never to the regent. The guards of Doggania's castle want 1000 gold; the iron key opens the king's room." },
        ],
    },
    Quest {
        id: "ring2",
        title: "Ring of Intuition",
        aim: "A dragon took it from the academy long ago, and the last witnesses fled to Oxbridge.",
        end: |s| s.ring(2),
        steps: &[
            Step { at: [251, 54], done: |s| s.off(94) || s.off(105), loose: false, text: "Search the sorcerers' guild in Oxbridge for a scrap of paper." },
            Step { at: [262, 6], done: |s| s.off(105), loose: false, text: "Search the middle of the snow bank in the far north for the lost orb." },
            Step { at: [136, 47], done: |s| s.has(12, 9), loose: false, text: "By night, show the orb to the sorcerer on the Island of Light. He gives you the key to the dragon's cave." },
            Step { at: [251, 54], done: |s| s.on(179), loose: false, text: "Bribe the sorcerer who tells stories in Oxbridge's guild. He sells you a dove." },
            Step { at: [303, 118], done: |s| s.ring(2), loose: false, text: "Bring the dove to the dragon Flamory, on the edge of the eastern desert, and talk to him." },
        ],
    },
    Quest {
        id: "ring0",
        title: "Ring of Will",
        aim: "Keef, king of the thieves, had it last. He wants a leaf.",
        end: |s| s.ring(0),
        steps: &[
            Step { at: [120, 133], done: |s| s.off(62), loose: false, text: "End the witch Hideous first, or the Fen will not let you in: see Ring of Division." },
            Step { at: [338, 105], done: |s| s.on(181), loose: true, text: "Talk to the bear in the forest on the east coast. He gives you honey." },
            Step { at: [76, 23], done: |s| s.has(17, 20) || s.has(17, 19), loose: false, text: "Show the honey in the Protectors' citadel. You get a contract." },
            Step { at: [81, 167], done: |s| s.has(17, 19), loose: false, text: "Show the contract to Fen Ho in Fenopolis. He tells you how the tree is kept." },
            Step { at: [7, 192], done: |s| s.off(141), loose: true, text: "In the cave on the western island, step on the eight mounds of grass: each takes a stump away. Then take the leaf." },
            Step { at: [243, 180], done: |s| s.on(139), loose: false, text: "Show the leaf to Keef, below the guild in Thieves Haven." },
            Step { at: [52, 84], done: |s| s.ring(0), loose: false, text: "Beat Yoppa and his friends in the Great Cathedral and take the ring." },
        ],
    },
    Quest {
        id: "ring9",
        title: "Ring of Calling",
        aim: "A woman behind a waterfall lost her crystal ball to a pirate ship.",
        end: |s| s.ring(9),
        steps: &[
            Step { at: [309, 31], done: |s| s.has(17, 16) || s.off(125), loose: false, text: "Beat five bands of pirates at sea off Magicnia. Use their flags beside the merchant in Magicnia: he gives you half a map." },
            Step { at: [164, 115], done: |s| s.has(17, 17) || s.off(125), loose: false, text: "Show it to Red Beard in the tavern of Division and pay 100 gold for the other half." },
            Step { at: [185, 40], done: |s| s.off(125), loose: false, text: "Take a small boat to the wreck of the Ahab and open its chest for the crystal ball." },
            Step { at: [301, 54], done: |s| s.ring(9), loose: false, text: "Show the ball to the woman behind the waterfall. She gives you the ring." },
        ],
    },
    Quest {
        id: "ring8",
        title: "Ring of Variation",
        aim: "It lies in a golden temple where every wrong step hurts.",
        end: |s| s.ring(8),
        steps: &[
            Step { at: [330, 62], done: |s| s.ring(8), loose: false, text: "Walk these steps through the temple, from the third square off the south wall." },
        ],
    },
    Quest {
        id: "ring6",
        title: "Ring of Bile",
        aim: "It was buried with the black priest Pain, in the Great Tomb.",
        end: |s| s.ring(6),
        steps: &[
            Step { at: [274, 97], done: |s| s.has(13, 20) || s.off(76) || s.on(77), loose: false, text: "Ask the actor in the theatre about your quest. He lends you a false moustache." },
            Step { at: [243, 25], done: |s| s.off(76) || s.on(77), loose: false, text: "With Mortimer beside you, show the moustache to Lucius at Magic B Us. He gives you the spell Raise." },
            Step { at: [308, 123], done: |s| s.off(76) || s.on(77), loose: false, text: "Show the spell Raise to the keeper of the Great Tomb in the Necropolis. He opens the way." },
            Step { at: [308, 123], done: |s| s.ring(6), loose: false, text: "Hurry through the tomb and take the ring in the far north-west: its floor drains your life with every step." },
        ],
    },
    Quest {
        id: "ring10",
        title: "Ring of Perfection",
        aim: "The people of the Sun and of the Moon each keep half of its lock.",
        end: |s| s.ring(10),
        steps: &[
            Step { at: [254, 54], done: |s| s.off(102), loose: false, text: "Search the shelves of Oxbridge's library for the pass to the lab in Blood." },
            Step { at: [156, 183], done: |s| s.on(182), loose: false, text: "Go under Old Tsalami's grave with the pass and talk to the researcher. He gives you embalming fluids." },
            Step { at: [268, 154], done: |s| s.has(12, 10) || s.off(98), loose: false, text: "By day, show the fluids to the priest in the temple of the Sun, one floor down. He gives you a key." },
            Step { at: [268, 154], done: |s| s.off(98), loose: false, text: "Open the chest on the lowest floor of the temple of the Sun for the sun gem." },
            Step { at: [258, 152], done: |s| s.has(17, 24) || s.on(183), loose: true, text: "By night, ask the priest in the temple of the Moon about your quest. He gives you a letter." },
            Step { at: [115, 215], done: |s| s.off(91) && s.off(92), loose: true, text: "Show the letter to the king of Sparta. Then beat the bears and the dragons in his arena." },
            Step { at: [115, 215], done: |s| s.on(183), loose: true, text: "Talk to the king of Sparta again." },
            Step { at: [258, 152], done: |s| s.has(13, 28) || s.on(100), loose: true, text: "By night, ask the Moon priest about your quest, then search the middle of the pool on the top floor for the moon gem." },
            Step { at: [329, 184], done: |s| s.ring(10), loose: false, text: "Bring both gems to the Chamber of Perfection. Beat Fezzik and take the ring." },
        ],
    },
    Quest {
        id: "ring5",
        title: "Ring of Blood",
        aim: "A necromancer who gambles has it. His casino is on the southern ice.",
        end: |s| s.ring(5),
        steps: &[
            Step { at: [244, 210], done: |s| s.has(17, 29) || s.off(148), loose: false, text: "Bribe the poor gambler in the casino. He gives you a card." },
            Step { at: [107, 123], done: |s| s.off(148), loose: false, text: "In the Lobotomy Club west of Mind, beat Mean Dean and take his pass." },
            Step { at: [280, 182], done: |s| s.off(154), loose: false, text: "Fight up through the Power Lord's fortress. His men carry the keys, one of them the skull key to the crypt." },
            Step { at: [132, 17], done: |s| s.ring(5), loose: false, text: "Open Motarin's crypt west of Commerce, beat him on the lowest floor and take the ring." },
        ],
    },
    Quest {
        id: "end",
        title: "The Fount of Heaven",
        aim: "With all eleven rings, seek Nexus on the highest mountain.",
        end: |s| s.off(144),
        steps: &[
            Step { at: [248, 143], done: |s| s.off(137), loose: false, text: "Take the log from the lowest floor of the great house in Mesa." },
            Step { at: [204, 117], done: |s| s.on(134), loose: false, text: "Show the log to Mr. Belmont in his manor. He gives you the run of the house." },
            Step { at: [204, 117], done: |s| s.off(136), loose: false, text: "Open the chest one floor down in the manor for a bandit's pass." },
            Step { at: [307, 181], done: |s| s.off(130), loose: false, text: "Show yourself at the bandits' fortress with the pass. If you freed Lenny in Speed, he lets you into the treasury: take the Holy Seal." },
            Step { at: [12, 184], done: |s| s.off(144), loose: false, text: "Collect all eleven rings. Then fly to the Fount of Heaven and use the seal before its closed door. Rest and save first." },
        ],
    },
];
