// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "bart-vs-the-space-mutants",
    title: "The Simpsons: Bart vs. the Space Mutants",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Fire or spray"), ("B", "Jump"), ("C", "Use the item"), ("Start", "Pause and choose an item")]),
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
        title: "The Simpsons: Bart vs. the Space Mutants",
        codes: &["T-081026"],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "2D42143C83EC3B4167860520EE0A9030EF563333",
                version: Some("US/Europe revision 01 (dump)"),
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
        id: "lives",
        label: "Lives",
        normal: "Normal",
        hint: "You keep all your lives when you die.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "infinite-lives",
                    edits: &[
                        Edit { at: 0x1dce, expect: &[0x53, 0x2e, 0x01, 0xb6], put: &[0x4a, 0x2e, 0x01, 0xb6] },
                        Edit { at: 0x7fff0, expect: &[0xff, 0xff], put: &[0x08, 0xff] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "level",
        label: "Starting level",
        normal: "Level 1",
        hint: "A new game starts at the level chosen.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Level 2",
                suggest: None,
                patch: Patch {
                    id: "start-level-2",
                    edits: &[
                        Edit { at: 0x390, expect: &[0x00, 0x01], put: &[0x00, 0x02] },
                        Edit { at: 0x7fff2, expect: &[0xff, 0xff], put: &[0xff, 0xfe] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "3",
                label: "Level 3",
                suggest: None,
                patch: Patch {
                    id: "start-level-3",
                    edits: &[
                        Edit { at: 0x390, expect: &[0x00, 0x01], put: &[0x00, 0x03] },
                        Edit { at: 0x7fff2, expect: &[0xff, 0xff], put: &[0xff, 0xfd] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "4",
                label: "Level 4",
                suggest: None,
                patch: Patch {
                    id: "start-level-4",
                    edits: &[
                        Edit { at: 0x390, expect: &[0x00, 0x01], put: &[0x00, 0x04] },
                        Edit { at: 0x7fff2, expect: &[0xff, 0xff], put: &[0xff, 0xfc] },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "5",
                label: "Level 5",
                suggest: None,
                patch: Patch {
                    id: "start-level-5",
                    edits: &[
                        Edit { at: 0x390, expect: &[0x00, 0x01], put: &[0x00, 0x05] },
                        Edit { at: 0x7fff2, expect: &[0xff, 0xff], put: &[0xff, 0xfb] },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "selection",
        label: "Item selection",
        normal: "Normal",
        hint: "After pause, the chosen item stays selected longer before the glasses return.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Longer",
                suggest: None,
                patch: Patch {
                    id: "longer-selection",
                    edits: &[
                        Edit {
                            at: 0x257e,
                            expect: &[0x1d, 0x7c, 0x00, 0x96, 0x02, 0x75],
                            put: &[0x1d, 0x7c, 0x00, 0xfa, 0x02, 0x75],
                        },
                        Edit { at: 0x7fff4, expect: &[0xff, 0xff], put: &[0xff, 0x9b] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
