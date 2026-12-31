// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "thunder-force-2",
    title: "Thunder Force II",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Change weapon"), ("B", "Fire, or hold to keep firing"), ("C", "Change weapon")]),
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
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Thunder Force II",
        codes: &["M--8010", "T-18013"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "B81E7EBC4CEB6C1AE2975D27E0A78BA1E8546B5F",
                version: Some("US (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "44B173B74225E5B562CDF3982926A051F05ED98E",
                version: Some("Japan MD (dump)"),
                crc32: None,
                region: None,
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
// Both releases check the word sum at startup. Each option balances its own changes
// in a separate padding word. Only the instruction addresses differ between releases.
const fn lives(at: u32) -> [Change; 2] {
    [
        Edit { at, expect: &[0x31, 0xfc, 0x00, 0x03, 0x98, 0x28], put: &[0x31, 0xfc, 0x00, 0x09, 0x98, 0x28] },
        Edit { at: 0x7fff0, expect: &[0xff, 0xff], put: &[0xff, 0xf9] },
    ]
}

const fn weapons(top: u32, claws: u32, side: u32) -> [Change; 4] {
    [
        Edit {
            at: top,
            expect: &[0x42, 0x79, 0x00, 0xff, 0x9a, 0x00, 0x42, 0x78],
            put: &[
                0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71,
            ],
        },
        Edit { at: claws, expect: &[0x42, 0x78, 0x9a, 0x04], put: &[0x4e, 0x71, 0x4e, 0x71] },
        Edit {
            at: side,
            expect: &[0x42, 0x78, 0x99, 0xf4, 0x42, 0xb8, 0x99, 0xf6, 0x42, 0x78, 0x99, 0xfa],
            put: &[0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71],
        },
        Edit { at: 0x7fff2, expect: &[0xff, 0xff], put: &[0xaf, 0x66] },
    ]
}

const fn interval(at: u32) -> Change {
    Edit {
        at,
        expect: &[0x06, 0xb8, 0x00, 0x00, 0x27, 0x10, 0x98, 0x1e],
        put: &[0x06, 0xb8, 0x00, 0x00, 0x13, 0x88, 0x98, 0x1e],
    }
}

const fn extra_lives(first: u32, awards: [u32; 3]) -> [Change; 5] {
    [
        Edit {
            at: first,
            expect: &[0x21, 0xfc, 0x00, 0x00, 0x07, 0xd0, 0x98, 0x1e],
            put: &[0x21, 0xfc, 0x00, 0x00, 0x03, 0xe8, 0x98, 0x1e],
        },
        interval(awards[0]),
        interval(awards[1]),
        interval(awards[2]),
        Edit { at: 0x7fff4, expect: &[0xff, 0xff], put: &[0x3e, 0x7f] },
    ]
}

const fn option(id: &'static str, label: &'static str, edits: &'static [Change]) -> Choice {
    Choice { value: "on", label, suggest: None, patch: Patch { id, edits }, moves: true }
}

// US first, then Japan MD. The three award sites do not all move by the same amount.
pub static TWEAKS: &[Tweak] = &[
    Tweak {
        id: "lives",
        label: "Starting lives",
        normal: "3",
        hint: "Start a new game with nine lives instead of three.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            option("nine-lives", "9", &const { lives(0x8fe) }),
            option("nine-lives", "9", &const { lives(0x8f8) }),
        ],
    },
    Tweak {
        id: "keep-weapons",
        label: "Weapons after a death",
        normal: "Lost",
        hint: "Keep collected weapons and Claws after losing a life in both top-view and side-view stages.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            option("keep-weapons", "Kept", &const { weapons(0x1e1a, 0x1364, 0x1378) }),
            option("keep-weapons", "Kept", &const { weapons(0x1e14, 0x135e, 0x1372) }),
        ],
    },
    Tweak {
        id: "extra-lives",
        label: "Extra lives",
        normal: "20k / 100k",
        hint: "Earn extra lives at 10,000 points and every 50,000 after, instead of 20,000 and 100,000.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            option("extra-lives", "10k / 50k", &const { extra_lives(0x9c8, [0x62a, 0x7d8, 0x68fa]) }),
            option("extra-lives", "10k / 50k", &const { extra_lives(0x9c2, [0x622, 0x7d6, 0x68f4]) }),
        ],
    },
];
