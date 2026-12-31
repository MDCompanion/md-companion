// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "strider",
    title: "Strider",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Jump"), ("B", "Swing the sword"), ("C", "Jump"), ("Start", "Pause")]),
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
        title: "Strider",
        codes: &["00001112"],
        other_codes: &[],
        size: 0x100000,
        files: &[
            File {
                sha1: "26FE42D13A01C8789BBAD722EBAC05B8A829EB37",
                version: Some("US/Europe (dump)"),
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
pub static TWEAKS: &[Tweak] = &[
    Tweak {
        id: "life",
        label: "Life bar",
        normal: "Normal",
        hint: "Each life starts with five bars instead of three.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Longer",
                suggest: None,
                patch: Patch {
                    id: "long-life-bar",
                    edits: &[
                        Edit { at: 0x11f8, expect: &[0x00, 0x03], put: &[0x00, 0x05] },
                        Edit { at: 0x1210, expect: &[0x00, 0x00], put: &[0x00, 0x81] },
                        Edit { at: 0x1216, expect: &[0x00, 0x00], put: &[0x00, 0x81] },
                        Edit { at: 0xffff0, expect: &[0xff, 0xff], put: &[0xfe, 0xfb] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "time",
        label: "Time",
        normal: "Normal",
        hint: "Each phase gives twice the time.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Doubled",
                suggest: None,
                patch: Patch {
                    id: "more-time",
                    edits: &[
                        Edit { at: 0x286f8, expect: &[0x15, 0x18], put: &[0x2a, 0x30] },
                        Edit { at: 0x26c9a, expect: &[0x1c, 0x20], put: &[0x38, 0x40] },
                        Edit { at: 0x26cb6, expect: &[0x1c, 0x20], put: &[0x38, 0x40] },
                        Edit { at: 0xffff2, expect: &[0xff, 0xff], put: &[0xb2, 0xa7] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "stage",
        label: "Starting stage",
        normal: "Stage 1",
        hint: "A new game starts at the stage chosen.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Stage 2",
                suggest: None,
                patch: Patch {
                    id: "start-stage-2",
                    edits: &[
                        Edit { at: 0x296c, expect: &[0x00, 0x00], put: &[0x00, 0x01] },
                        Edit { at: 0xffff4, expect: &[0xff, 0xff], put: &[0xff, 0xfe] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "3",
                label: "Stage 3",
                suggest: None,
                patch: Patch {
                    id: "start-stage-3",
                    edits: &[
                        Edit { at: 0x296c, expect: &[0x00, 0x00], put: &[0x00, 0x02] },
                        Edit { at: 0xffff4, expect: &[0xff, 0xff], put: &[0xff, 0xfd] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "4",
                label: "Stage 4",
                suggest: None,
                patch: Patch {
                    id: "start-stage-4",
                    edits: &[
                        Edit { at: 0x296c, expect: &[0x00, 0x00], put: &[0x00, 0x03] },
                        Edit { at: 0xffff4, expect: &[0xff, 0xff], put: &[0xff, 0xfc] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "5",
                label: "Stage 5",
                suggest: None,
                patch: Patch {
                    id: "start-stage-5",
                    edits: &[
                        Edit { at: 0x296c, expect: &[0x00, 0x00], put: &[0x00, 0x04] },
                        Edit { at: 0xffff4, expect: &[0xff, 0xff], put: &[0xff, 0xfb] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
