// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "contra-hard-corps",
    title: "Contra: Hard Corps",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Next weapon (with fire held: stand or walk)"),
        ("B", "Fire"),
        ("C", "Jump"),
        ("X", "Slide"),
        ("Y", "Next weapon"),
    ]),
    touch_names: Table(&[("A", "Weapon"), ("B", "Fire"), ("C", "Jump"), ("X", "Slide"), ("Y", "Next")]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: Some("Slide and Next weapon on one press are the app's own buttons, for player 1. With the US game's default controls, tap MD A for the next weapon. Hold MD B and tap MD A to switch between firing on the move and in place. While aiming with the right stick, MD A changes weapons instead."),
    pad: Table(&[("X", &["7"]), ("Y", &["3"]), ("panelNext", &[""])]),
    keys: Table(&[("X", &["KeyF"]), ("Y", &["KeyV"])]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Contra: Hard Corps",
        codes: &["T-95106"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "68EA84146105BDA91F6056932FF4FB42AA3EB4A7",
                version: Some("US"),
                crc32: Some("C579F45E"),
                region: None,
                refused: None,
            },
            File {
                sha1: "69D905751FFA6A921586767263E45DDEB73333C2",
                version: Some("Europe (Probotector)"),
                crc32: Some("BC597D48"),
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

// Probotector moves the instructions, but both copies replace the same words.
// Each change keeps its own checksum correction in the same spare space.
const fn on(label: &'static str, id: &'static str, edits: &'static [Change]) -> Choice {
    Choice { value: "on", label, suggest: None, patch: Patch { id, edits }, moves: true }
}

const fn life_bar(hit: u32, bar: u32) -> [Change; 4] {
    [
        Edit { at: hit, expect: &[0x42, 0x2a, 0x00, 0x0d], put: &[0x53, 0x2a, 0x00, 0x0d] },
        Edit {
            at: bar,
            expect: &[0x10, 0x1e, 0x74, 0x03, 0x3a, 0xbc],
            put: &[0x4e, 0xf9, 0x00, 0x1f, 0xf0, 0x00],
        },
        Edit {
            at: 0x1ff000,
            expect: &[
                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                0xff, 0xff,
            ],
            put: &[
                0x3a, 0xbc, 0x8f, 0x02, 0x2a, 0x87, 0x10, 0x1e, 0x12, 0x00, 0x02, 0x40, 0x00, 0x0f,
                0xe8, 0x09, 0x02, 0x41, 0x00, 0x0f, 0x74, 0x03, 0x53, 0x41, 0x6b, 0x14, 0x53, 0x40,
                0x6b, 0x08, 0x3b, 0x7c, 0x80, 0x0d, 0xff, 0xfc, 0x60, 0x0e, 0x3b, 0x7c, 0x80, 0x0e,
                0xff, 0xfc, 0x60, 0x06, 0x3b, 0x7c, 0x80, 0x06, 0xff, 0xfc, 0x51, 0xca, 0xff, 0xe0,
                0x4e, 0x75,
            ],
        },
        Edit { at: 0x1ffff0, expect: &[0xff, 0xff], put: &[0xe8, 0x40] },
    ]
}

const fn continues(spend: u32) -> [Change; 2] {
    [
        Edit { at: spend, expect: &[0x53, 0x78, 0xfa, 0x44], put: &[0x4a, 0x78, 0xfa, 0x44] },
        Edit { at: 0x1ffff2, expect: &[0xff, 0xff], put: &[0x08, 0xff] },
    ]
}

const fn keep_weapons(drop: u32) -> [Change; 2] {
    [
        Edit { at: drop, expect: &[0x01, 0xab, 0x00, 0x0f], put: &[0x4e, 0x71, 0x4e, 0x71] },
        Edit { at: 0x1ffff4, expect: &[0xff, 0xff], put: &[0x64, 0xd7] },
    ]
}

const US_BAR: &[Change] = &life_bar(0x11d40, 0x1f0c4);
const EU_BAR: &[Change] = &life_bar(0x1200e, 0x1f3b4);
const US_CONTINUES: &[Change] = &continues(0xc550);
const EU_CONTINUES: &[Change] = &continues(0xc81e);
const US_WEAPONS: &[Change] = &keep_weapons(0xf4c2);
const EU_WEAPONS: &[Change] = &keep_weapons(0xf790);

pub static TWEAKS: &[Tweak] = &[
    Tweak {
        id: "life-bar",
        label: "Life bar",
        normal: "Normal (1 hit)",
        hint: "Restores the Japanese three-hit life bar and its HUD pips for both players.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            on("3 hits (Japanese rules)", "life-bar", US_BAR),
            on("3 hits (Japanese rules)", "life-bar", EU_BAR),
        ],
    },
    Tweak {
        id: "continues",
        label: "Continues",
        normal: "Normal",
        hint: "Using a continue does not spend one, matching the Japanese release. The US game gives five, Probotector four.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            on("Unlimited", "unlimited-continues", US_CONTINUES),
            on("Unlimited", "unlimited-continues", EU_CONTINUES),
        ],
    },
    Tweak {
        id: "keep-weapons",
        label: "Weapons on death",
        normal: "Normal (lose held)",
        hint: "Keep your selected weapon after dying.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            on("Keep held weapon", "keep-weapons", US_WEAPONS),
            on("Keep held weapon", "keep-weapons", EU_WEAPONS),
        ],
    },
];
