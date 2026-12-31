// SPDX-License-Identifier: GPL-3.0-only
//! The family, the worlds and the steps of the story. Flags, scenes and chests are those of a public disassembly
//! (brecert/ps3disasm), the route is after Hugues Johnson's guide to the game; the sentences are our own.

use shared::facts::Table;

pub struct Lives {
    pub joins: &'static str,
    pub story: &'static str,
}

pub static HEROES: &[&str] = &["Rhys", "Ayn", "Nial", "Sean", "Crys", "Adan", "Aron"];
/// Who may be married in each of the first two generations, the flag of that wedding and the generation it leads to.
pub static WEDDINGS: Table<i32, [(&str, i32, i32); 2]> = Table(&[
    (0, [("Maia", 0x15, 1), ("Lena", 0x16, 2)]),
    (1, [("Thea", 0x35, 3), ("Sari", 0x36, 4)]),
    (2, [("Laya", 0x55, 5), ("Alair", 0x56, 6)]),
]);
pub static ASKED: Table<i32, i32> = Table(&[(0, 0x392), (1, 0x204), (2, 0x39c)]);
/// Who joins each child besides Mieu and Wren, and what the child's story is about.
pub static LIVES: Table<i32, Lives> = Table(&[
    (
        1,
        Lives { joins: "Thea, Sari", story: "Cyborgs attack Cille. Ayn seeks help in Draconia and on the moon Azura." },
    ),
    (
        2,
        Lives {
            joins: "Ryan, Laya",
            story: "Monsters overrun Satera. Nial goes to Elysium, Frigidia and the moon Dahlia.",
        },
    ),
    (3, Lives { joins: "Laya, Kara", story: "Azura is destroyed. Sean escapes to find out why." }),
    (4, Lives { joins: "Laya, Kara", story: "Landen is attacked and the world is sent towards the sun." }),
    (5, Lives { joins: "Gwyn, Kara", story: "Earthquakes, and his twin sister Gwyn dreams of a dark pit." }),
    (6, Lives { joins: "Kara, Laya", story: "From Dahlia, Aron and Kara see another ship fire on theirs." }),
]);
/// How each of the four stories closes, after the same last battles.
pub static ENDINGS: Table<i32, &str> = Table(&[
    (3, "They meet another ship just like theirs."),
    (4, "They nearly fall into the sun, and turn away in time."),
    (5, "Aerone's people pull them away from a black hole."),
    (6, "They fall through a black hole into another time."),
]);
/// The seven worlds, and the two moons.
pub static WORLDS: [&str; 9] = ["Landen", "Aquatica", "Draconia", "Terminus", "Frigidia", "Elysium", "Aridia", "Azura", "Dahlia"];
/// Their first scenes.
pub static ROOTS: &[i32] = &[0x0, 0x4, 0x6, 0x8, 0xa, 0xc, 0x2, 0x14, 0x12];
pub const PENDANT: i32 = 0x2c;
pub const AERO: i32 = 0x42;
/// The tunnels: the two worlds, the byte of the chests' flags that opens the door (0 none, -1 nothing does) and what opens it.
pub static TUNNELS: &[(i32, i32, i32, &str)] = &[
    (0, 1, 0x03, "Requires the Sapphire."),
    (0, 6, 0x5c, "Requires the Twins' Ruby."),
    (0, 5, 0, "The bridges west of Landen are missing."),
    (1, 6, 0, ""),
    (6, 2, 0x56, "Requires the Dragon's Tear."),
    (6, 4, 0x5d, "Requires the Mystery Star."),
    (1, 2, -1, ""),
    (2, 0x03, -1, ""),
    (0x03, 4, -1, ""),
    (4, 5, -1, ""),
    (5, 6, -1, ""),
    (6, 0x03, -1, ""),
];
/// The chests by the place they stand in (numbers from the list at ROM $180B6), the story's own four left out.
pub static CHESTS: &[(i32, &str, &[i32])] = &[
    (0, "Landen dungeon", &[0, 1, 4, 5, 6, 7, 8, 0x5b]),
    (0, "Island Cave", &[9, 0xa, 0xb, 0xc]),
    (0, "Aquatica tunnel", &[0xd, 0xe]),
    (0, "Aridia tunnel", &[0x52, 0x53, 0x54]),
    (0, "Elysium tunnel", &[0x4f, 0x50, 0x51]),
    (1, "Aridia tunnel", &[0xf, 0x10, 0x11]),
    (1, "Shusoran dungeon", &[0x19, 0x1a, 0x1b]),
    (1, "Cille dungeon", &[0x1c, 0x1d, 0x1e]),
    (1, "Sage Isle", &[0x3b, 0x3c, 0x3d, 0x3e]),
    (6, "Wren's cave", &[0x12, 0x13]),
    (6, "Weather tower", &[0x14, 0x15, 0x16, 0x17, 0x18]),
    (6, "Draconia tunnel", &[0x48, 0x49, 0x4a]),
    (6, "Frigidia tunnel", &[0x4b, 0x4c, 0x4d, 0x4e]),
    (2, "Lensol dungeon", &[0x1f, 0x20, 0x21]),
    (2, "Techna dungeon", &[0x22]),
    (3, "Lashute", &[0x24, 0x25, 0x26, 0x27, 0x28, 0x29]),
    (4, "Mystoke dungeon", &[0x2a, 0x2b, 0x2c]),
    (4, "Skyhaven", &[0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32]),
    (5, "Divisia dungeon", &[0x33, 0x34]),
    (5, "Rebel cave", &[0x35, 0x36, 0x37, 0x38, 0x39, 0x3a]),
    (5, "Aerone dungeon", &[0x3f]),
    (7, "Azura dungeon", &[0x46, 0x47]),
    (8, "Dahlia dungeon", &[0x40, 0x41, 0x42, 0x43, 0x44, 0x45]),
];
pub static CHEST_LIST: &[u8] = &[0x02, 0x70, 0x01, 0x50, 0x01, 0x30, 0x03, 0x70, 0x01, 0x50, 0x00, 0x70];

/// What leads to the moons.
pub static MOONS: &[&str] = &[
    "Azura: by the rocket under Techna castle in Draconia.",
    "Dahlia: by the shuttle at Aerone in Elysium.",
];

/// Per generation, (flag, line) latest first: the first flag set gives the line.
pub static STEPS: Table<i32, &[(Option<i32>, &str)]> = Table(&[
    (
        0,
        &[
            (Some(0x14), "Choose Maia to follow Ayn or Lena to follow Nial."),
            (
                Some(0x13),
                "Cross from Shusoran castle over the new land bridge to Cille and defeat its king. Before that, give Mieu and Wren what you want to keep: a wedding follows, and only their bags go on.",
            ),
            (
                Some(0x12),
                "Go to the control tower in Aridia, where Wren can set the Moon Stone and Moon Tear in the satellite control system.",
            ),
            (
                Some(0x10),
                "Take the boat north of Rysel to Agoe, then go north to Shusoran; enter the castle through the northwest fountain, duel Lyle and talk to Lena.",
            ),
            (Some(0x0f), "Take Lyle and Wren to the weather controls on the first floor of the tower."),
            (Some(0x0e), "Take Wren to the weather control tower so he can fix the weather."),
            (
                Some(0x0c),
                "Open the cave in the mountains east of Yaata with the Sapphire, go through Aquatica to Rysel and Hazatak, and find Wren in the cave west of Hazatak.",
            ),
            (Some(0x09), "Sail from Yaata to the Island Cave and talk to Lyle at the back."),
            (
                Some(0x07),
                "The Yaata boatman needs a cyborg aboard: go east to Ilan and on to the lake north-east of the forest.",
            ),
            (Some(0x04), "Get out of the dungeon under Landen castle; Lena at the gate lets Rhys out."),
            (None, "Find Maia, your bride, in Landen castle."),
        ],
    ),
    (
        1,
        &[
            (Some(0x34), "Choose Thea to follow Sean or Sari to follow Crys."),
            (
                Some(0x31),
                "Enter the dungeon on the north side of Azura's palace and defeat Siren. Before that, give Mieu and Wren what you want to keep: a wedding follows, and only their bags go on.",
            ),
            (Some(0x2a), "Go through Techna castle's dungeon and take the rocket behind the sage to Azura."),
            (Some(0x29), "Return to Draconia. Find the dragon on Cape Dragon Spine east of Endora and fly to Techna."),
            (
                Some(0x28),
                "Go to Landen (Thea's Twin's Ruby opens the way) and face its queen, Sari; the way in is through the Technique shop.",
            ),
            (Some(0x25), "Cross Lensol castle's dungeon and garden, then take the second stairs down to free Thea."),
            (
                Some(0x24),
                "Check deserted Cille, then cross to Rysel and go south to Aridia. Find Lyle in the cave west of Hazatak.",
            ),
            (Some(0x23), "Hear the news at Rysel and sail back to Cille."),
            (Some(0x22), "Visit Lyle in Shusoran castle, then sail to Rysel."),
            (Some(0x20), "Speak to Rhys in Cille castle about the cyborg attack."),
        ],
    ),
    (
        2,
        &[
            (
                Some(0x51),
                "Find Lune in Dahlia's dungeon and defeat him. Before that, give Mieu and Wren what you want to keep: a wedding follows, and only their bags go on.",
            ),
            (
                Some(0x42),
                "Cross the bridge to Satera. Take the southwest cave to Elysium, then go south to Divisia and free Alair in the castle dungeon.",
            ),
            (Some(0x40), "Speak to Rhys in Landen castle about Satera."),
        ],
    ),
]);
