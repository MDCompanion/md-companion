// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "alien-3",
    title: "Alien 3",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Change weapon"),
        ("B", "Fire"),
        ("C", "Jump"),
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
pub static CARTRIDGES: &[Cartridge] = &[
    Cartridge {
        title: "Alien 3",
        codes: &[],
        other_codes: &[],
        size: 0x80000,
        files: &[
            File {
                sha1: "26959752D0683298146C2A89599FA598D009651B",
                version: Some("US/Europe revision 01 (dump)"),
                crc32: None,
                region: None,
                refused: None,
            },
            File {
                sha1: "1F4B969592F98D2692CB06ECA550DA9C03062593",
                version: Some("US/Europe revision 00 (dump)"),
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
        id: "clock",
        label: "Time",
        normal: "Normal",
        hint: "Each level's time lasts twice as long.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Doubled",
                suggest: None,
                patch: Patch {
                    id: "slow-clock",
                    edits: &[
                        Edit { at: 0x10576, expect: &[0x00, 0x32], put: &[0x00, 0x64] },
                        Edit { at: 0x1057a, expect: &[0x60, 0x00], put: &[0x60, 0x08] },
                        Edit { at: 0x10580, expect: &[0x00, 0x3c], put: &[0x00, 0x78] },
                        Edit { at: 0x1057c, expect: &[0x00, 0x08], put: &[0xff, 0x92] },
                    ],
                },
                moves: true,
            },
            // Revision 00. The shortened branch skips the checksum adjustment.
            Choice {
                value: "on",
                label: "Doubled",
                suggest: None,
                patch: Patch {
                    id: "slow-clock",
                    edits: &[
                        Edit { at: 0x1056a, expect: &[0x00, 0x32], put: &[0x00, 0x64] },
                        Edit { at: 0x1056e, expect: &[0x60, 0x00], put: &[0x60, 0x08] },
                        Edit { at: 0x10574, expect: &[0x00, 0x3c], put: &[0x00, 0x78] },
                        Edit { at: 0x10570, expect: &[0x00, 0x08], put: &[0xff, 0x92] },
                    ],
                },
                moves: true,
            },
        ],
    },
    Tweak {
        id: "ammo",
        label: "Ammunition",
        normal: "Normal",
        hint: "Firing costs no ammunition.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "full-ammo",
                    edits: &[
                        Edit { at: 0x21928, expect: &[0x83, 0x08], put: &[0x60, 0x02] },
                        Edit { at: 0x2179c, expect: &[0x83, 0x08], put: &[0x60, 0x02] },
                        Edit { at: 0x21202, expect: &[0x83, 0x08], put: &[0x60, 0x02] },
                        Edit { at: 0x213d8, expect: &[0x83, 0x08], put: &[0x60, 0x02] },
                        Edit { at: 0x215da, expect: &[0x83, 0x08], put: &[0x60, 0x02] },
                        Edit { at: 0x2192a, expect: &[0x83, 0x08], put: &[0x32, 0x26] },
                    ],
                },
                moves: true,
            },
            // Revision 00. The word skipped by the rifle branch balances all five edits.
            Choice {
                value: "on",
                label: "Infinite",
                suggest: None,
                patch: Patch {
                    id: "full-ammo",
                    edits: &[
                        Edit { at: 0x2182e, expect: &[0x83, 0x08], put: &[0x60, 0x02] },
                        Edit { at: 0x216a2, expect: &[0x83, 0x08], put: &[0x60, 0x02] },
                        Edit { at: 0x21108, expect: &[0x83, 0x08], put: &[0x60, 0x02] },
                        Edit { at: 0x212de, expect: &[0x83, 0x08], put: &[0x60, 0x02] },
                        Edit { at: 0x214e0, expect: &[0x83, 0x08], put: &[0x60, 0x02] },
                        Edit { at: 0x21830, expect: &[0x83, 0x08], put: &[0x32, 0x26] },
                    ],
                },
                moves: true,
            },
        ],
    },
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
                    id: "keep-lives",
                    edits: &[
                        Edit { at: 0x84e, expect: &[0x53, 0x6e], put: &[0x60, 0x06] },
                        Edit { at: 0x8ce, expect: &[0x53, 0x6e], put: &[0x60, 0x06] },
                        Edit { at: 0x852, expect: &[0x6f, 0x00], put: &[0x55, 0xd0] },
                    ],
                },
                moves: false,
            },
        ],
    },
];
