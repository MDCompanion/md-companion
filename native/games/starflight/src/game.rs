// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "starflight",
    title: "Starflight",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Choose, or thrust to land"),
        ("C", "Go back, or open crew menu"),
        ("Start", "Open save menu, or choose"),
    ]),
    touch_names: Table(&[]),
    right_stick: Table(&[]),
    title_buttons: &["Start", "A"],
    buttons_help: Some(
        "In revision 01 of the game, <b>B</b> switches guns in space combat and digs for ore on a planet. \
         In flight <b>Start</b> opens the menu with the game's two save slots.",
    ),
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[("view", "fill"), ("zoom", "4")]),
    save: Some(Save { start: 0x200001, end: 0x203fff, lane: "odd", battery: true }),
    no_save: false,
    eeprom: None,
};
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Starflight",
        codes: &["T-50216"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "41722D8C0B4865CA8044FB53A818B13EDED758FC",
                version: Some("US/Europe, revision 01"),
                crc32: Some("1217DBEA"),
                region: None,
                refused: None,
            },
            File {
                sha1: "24252CA934BE3F005436CDB85671413A9E6B0489",
                version: Some("US/Europe, revision 00"),
                crc32: Some("D550C928"),
                region: None,
                refused: None,
            },
        ],
        builds: &[
            Build {
                core: "B85B4695EC4B9AB260C8A450310E457B09AEC088",
                size: 0x100000,
                name: "US/Europe, revision 01",
                layout: "same",
                extras: None,
            },
            Build {
                core: "F486BFE0511761CBC838A91D99C037C5617BB8B8",
                size: 0x100000,
                name: "US/Europe, revision 00",
                layout: "other",
                extras: Some(true),
            },
        ],
        layout_of: None,
        layout_samples: &[],
        runs: "runs",
        needs: None,
    },
];
pub static TWEAKS: &[Tweak] = &[
    Tweak {
        id: "landing",
        label: "Landing",
        normal: "Normal",
        hint: "Safe: touch down safely at any speed. Holding A still slows the ship or returns to orbit; crushing gravity still crushes.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Safe",
                suggest: None,
                patch: Patch {
                    id: "soft-landing",
                    edits: &[
                        Edit {
                            at: 0x74fe,
                            expect: &[0x0c, 0x50, 0x00, 0x18, 0x6d, 0x00, 0x00, 0x18],
                            put: &[0x0c, 0x50, 0x00, 0x18, 0x60, 0x00, 0x00, 0x18],
                        },
                        Edit { at: 0x7506, expect: &[0x04, 0x50, 0x00, 0x18], put: &[0x11, 0x50, 0x00, 0x18] },
                    ],
                },
                moves: true,
            },
            Choice {
                value: "on",
                label: "Safe",
                suggest: None,
                patch: Patch {
                    id: "soft-landing",
                    edits: &[
                        Edit {
                            at: 0x74c0,
                            expect: &[0x0c, 0x50, 0x00, 0x18, 0x6d, 0x00, 0x00, 0x18],
                            put: &[0x0c, 0x50, 0x00, 0x18, 0x60, 0x00, 0x00, 0x18],
                        },
                        Edit { at: 0x74c8, expect: &[0x04, 0x50, 0x00, 0x18], put: &[0x11, 0x50, 0x00, 0x18] },
                    ],
                },
                moves: true,
            },
        ],
    },
];
