// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "beyond-oasis",
    title: "Beyond Oasis",
    six_button: true,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Summon a spirit"),
        ("B", "Attack"),
        ("C", "Jump"),
        ("X", "Open the map"),
        ("Y", "Open the weapons"),
        ("Z", "Open the items"),
        ("Start", "Pause and turn the pages"),
    ]),
    touch_names: Table(&[]),
    right_stick: Table(&[("left", "panelPrev"), ("right", "panelNext")]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[("X", &["6"]), ("Y", &["3"]), ("Z", &["7"]), ("panelPrev", &[""]), ("panelNext", &[""])]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Beyond Oasis",
        codes: &["MK-1354", "G-5543"],
        other_codes: &[],
        size: 0x300000,
        files: &[
            File {
                sha1: "2944910C07C02EACE98C17D78D07BEF7859D386A",
                version: Some("US (Steam, dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "178EF742DAD227D4128FA81DDDB116BAD0CABE1D",
                version: Some("Europe (Steam)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "677E1FBF2F6F90DD5A016F3BD5F305547249205A",
                version: Some("France (Steam)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "A82FFB7C4BF4B0F89F42A9CDC6600BC5BAC1C854",
                version: Some("Germany (Steam)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "0FCC02355176E1C96043F4D827A3FF88D2D272DF",
                version: Some("Spain (Steam)"),
                crc32: None,
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "54296F5CF1917C568BB29B0086641C282B8884BD",
                version: Some("Japan (Steam)"),
                crc32: None,
                region: Some("japan"),
                refused: None,
            },
        ],
        builds: &[],
        layout_of: None,
        layout_samples: &[],
        runs: "runs",
        needs: None,
    },
];
// The same code lies at other places in each release. A choice switches on only where its original bytes stand. The
// cartridge adds up its own words at start, so one word of the padding at its end takes away what the change adds.

/// A hit's subtraction from Ali's health becomes `nop`.
macro_rules! no_damage {
    ($hit:literal) => {
        Choice {
            value: "on",
            label: "No damage",
            suggest: None,
            patch: Patch {
                id: "no-damage",
                edits: &[
                    Edit { at: $hit, expect: &[0x92, 0x40, 0x3d, 0x41, 0x00, 0x8a], put: &[0x4e, 0x71, 0x3d, 0x41, 0x00, 0x8a] },
                    Edit { at: 0x2ffff0, expect: &[0xff, 0xff], put: &[0x43, 0xce] },
                ],
            },
            moves: true,
        }
    };
}

/// The one-point drain in the update of each spirit becomes `nop`: water, fire, shadow, plant.
macro_rules! no_drain {
    ($($at:literal),+) => {
        Choice {
            value: "on",
            label: "No drain",
            suggest: None,
            patch: Patch {
                id: "spirit-stays",
                edits: &[
                    $(Edit { at: $at, expect: &[0x53, 0x40, 0x3b, 0x40, 0x00, 0x8e], put: &[0x4e, 0x71, 0x3b, 0x40, 0x00, 0x8e] },)+
                    Edit { at: 0x2ffff2, expect: &[0xff, 0xff], put: &[0x13, 0x3b] },
                ],
            },
            moves: true,
        }
    };
}

pub static TWEAKS: &[Tweak] = &[
    Tweak {
        id: "health",
        label: "Health",
        normal: "Normal",
        hint: "A hit still lands but takes no health.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            // US
            no_damage!(0x5884),
            // Europe and Spain
            no_damage!(0x5a18),
            // France
            no_damage!(0x5a24),
            // Germany
            no_damage!(0x5a10),
            // Japan
            no_damage!(0x58ae),
        ],
    },
    Tweak {
        id: "spirit-points",
        label: "Spirit points",
        normal: "Normal",
        hint: "A summoned spirit no longer drains spirit points. Its powers still cost them.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            // US
            no_drain!(0x11b80, 0x12582, 0x12f60, 0x138ae),
            // Europe
            no_drain!(0x11dc6, 0x127c8, 0x131a6, 0x13af4),
            // France
            no_drain!(0x11d28, 0x1272a, 0x13108, 0x13a56),
            // Germany
            no_drain!(0x11c4c, 0x1264e, 0x1302c, 0x1397a),
            // Spain
            no_drain!(0x11d14, 0x12716, 0x130f4, 0x13a42),
            // Japan
            no_drain!(0x11a96, 0x12498, 0x12e76, 0x137c4),
        ],
    },
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_tweaks_of_the_other_releases_need_their_own_bytes() {
        let hit: &[u8] = &[0x92, 0x40, 0x3d, 0x41, 0x00, 0x8a];
        let drain: &[u8] = &[0x53, 0x40, 0x3b, 0x40, 0x00, 0x8e];
        let cases: [(usize, &[u8], &[usize]); 9] = [
            (0, hit, &[0x5a18]),
            (0, hit, &[0x5a24]),
            (0, hit, &[0x5a10]),
            (0, hit, &[0x58ae]),
            (1, drain, &[0x11dc6, 0x127c8, 0x131a6, 0x13af4]),
            (1, drain, &[0x11d28, 0x1272a, 0x13108, 0x13a56]),
            (1, drain, &[0x11c4c, 0x1264e, 0x1302c, 0x1397a]),
            (1, drain, &[0x11d14, 0x12716, 0x130f4, 0x13a42]),
            (1, drain, &[0x11a96, 0x12498, 0x12e76, 0x137c4]),
        ];
        for (tweak, bytes, places) in cases {
            let mut rom = vec![0; 0x300000];
            rom[0x2ffff0..0x2ffff4].fill(0xff);
            places.iter().for_each(|&at| rom[at..at + 6].copy_from_slice(bytes));
            let patch = shared::fitting(&TWEAKS[tweak], "on", &rom).expect("its own bytes");
            assert_eq!(patch.edits[..places.len()].iter().map(|e| e.at as usize).collect::<Vec<_>>(), places);
            rom[places[0]] ^= 1;
            assert!(shared::fitting(&TWEAKS[tweak], "on", &rom).is_none(), "other bytes");
        }
    }
}
