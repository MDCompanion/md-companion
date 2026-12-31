// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "light-crusader",
    title: "Light Crusader",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Cast the selected spell"),
        ("B", "Attack or talk"),
        ("C", "Jump or confirm"),
        ("Start", "Open the menu and floor map"),
    ]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: None,
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
/// Several layouts, each recognised by itself.
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Light Crusader",
        codes: &["MK-01187"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "DF58FBCBEDE4B9659740B5505641D4CC7DD1B7F8",
                version: Some("US"),
                crc32: Some("BEB715DC"),
                region: None,
                refused: None,
            },
            File {
                sha1: "4352AE7BA1316E4384C4632BE80F2FE277443F51",
                version: Some("Europe"),
                crc32: Some("52C7252B"),
                region: Some("europe"),
                refused: None,
            },
            File {
                sha1: "2B8C0931C33C143D41EF7CFF6A8DBB9B8351D613",
                version: Some("Japan"),
                crc32: Some("237076A4"),
                region: Some("japan"),
                refused: None,
            },
            File {
                sha1: "0F018F95B4933BB5B3B3A91CEE8B9A8ECB376942",
                version: Some("Korea"),
                crc32: Some("6D0CBCB2"),
                region: Some("japan"),
                refused: None,
            },
        ],
        builds: &[
            Build {
                core: "B02876C2CAF60278BE1F74C14BE042F987B60A45",
                size: 0x200000,
                name: "US",
                layout: "same",
                extras: None,
            },
            Build {
                core: "4D80D853C3ED9D51C19DCF74B44D36D03F8D929B",
                size: 0x200000,
                name: "Europe",
                layout: "same",
                extras: None,
            },
            Build {
                core: "F6C2AFC980DA992D952448516A7673775D30B902",
                size: 0x200000,
                name: "Japan",
                layout: "same",
                extras: None,
            },
            Build {
                core: "851F197FFC5576C87271CC744C4ADED87BEAE1A9",
                size: 0x200000,
                name: "Korea",
                layout: "same",
                extras: None,
            },
        ],
        layout_of: None,
        layout_samples: &[],
        runs: "runs",
        needs: None,
    },
    Cartridge {
        title: "Light Crusader",
        codes: &["G-005545"],
        other_codes: &[],
        size: 0x200000,
        files: &[],
        builds: &[
            Build {
                core: "F6C2AFC980DA992D952448516A7673775D30B902",
                size: 0x200000,
                name: "Japan",
                layout: "same",
                extras: None,
            },
            Build {
                core: "851F197FFC5576C87271CC744C4ADED87BEAE1A9",
                size: 0x200000,
                name: "Korea",
                layout: "same",
                extras: None,
            },
        ],
        layout_of: None,
        layout_samples: &[],
        runs: "runs",
        needs: None,
    },
];
/// A new file's purse gets 400 instead of 200. The same code lies at another place in each release, and switches on only
/// where its original bytes stand. The start-up check adds up the cartridge's words, so the last one takes the 200 away.
macro_rules! starting_gold {
    ($at:literal) => {
        Choice {
            value: "on",
            label: "400 GP",
            suggest: None,
            patch: Patch {
                id: "starting-gold",
                edits: &[
                    Edit { at: $at, expect: &[0x31, 0xfc, 0x00, 0xc8, 0xf0, 0x28], put: &[0x31, 0xfc, 0x01, 0x90, 0xf0, 0x28] },
                    Edit { at: 0x1ffffe, expect: &[0xff, 0xff], put: &[0xff, 0x37] },
                ],
            },
            moves: true,
        }
    };
}

pub static TWEAKS: &[Tweak] = &[
    Tweak {
        id: "starting-gold",
        label: "Starting gold",
        normal: "200 GP",
        hint: "Applies to new files only.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            // US
            starting_gold!(0x22c58),
            // Europe
            starting_gold!(0x22bf2),
            // Japan
            starting_gold!(0x22b9c),
            // Korea
            starting_gold!(0x22c1c),
        ],
    },
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starting_gold_in_the_other_releases_needs_their_own_bytes() {
        for at in [0x22bf2, 0x22b9c, 0x22c1c] {
            let mut rom = vec![0; 0x200000];
            rom[0x1ffffe..].fill(0xff);
            rom[at..at + 6].copy_from_slice(&[0x31, 0xfc, 0x00, 0xc8, 0xf0, 0x28]);
            let patch = shared::fitting(&TWEAKS[0], "on", &rom).expect("its own bytes");
            assert_eq!(patch.edits[0].at as usize, at);
            rom[at + 3] ^= 1;
            assert!(shared::fitting(&TWEAKS[0], "on", &rom).is_none(), "other bytes");
        }
    }
}
