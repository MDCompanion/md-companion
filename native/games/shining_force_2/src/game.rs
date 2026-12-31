// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "shining-force-2",
    title: "Shining Force II",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[
        ("A", "Confirm, or open options"),
        ("B", "Go back, or free the cursor"),
        ("C", "Talk, search or confirm"),
        ("Start", "Pause"),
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
        title: "Shining Force II",
        codes: &["MK-1315"],
        other_codes: &[],
        size: 0x200000,
        files: &[
            File {
                sha1: "22DEFC2E8E6C1DBB20421B906796538725B3D893",
                version: Some("US (Steam)"),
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
        id: "walking",
        label: "Walking speed",
        normal: "Normal",
        hint: "Fast: Bowie walks twice as fast in towns and on the world map. Battles, the caravan and the raft keep their speed.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Fast",
                suggest: None,
                patch: Patch {
                    id: "fast-walking",
                    edits: &[
                        Edit {
                            at: 0x52f4,
                            expect: &[0x31, 0x42, 0x00, 0x04, 0x67, 0x06, 0x31, 0x7c, 0x01, 0x80, 0x00, 0x08],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3f, 0x00, 0x4e, 0x71, 0x4e, 0x71, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0x43f00,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0x0c, 0x38, 0x00, 0xff, 0xf7, 0x12, 0x66, 0x04, 0xd4, 0x42, 0xd6, 0x43, 0x31, 0x42,
                                0x00, 0x04, 0x67, 0x06, 0x31, 0x7c, 0x01, 0x80, 0x00, 0x08, 0x4e, 0x75,
                            ],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "encounters",
        label: "Random encounters",
        normal: "Normal",
        hint: "Off: world-map battles you have won never come back; story battles still happen. Two thirds, Half and A third keep about that share of them.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Off",
                suggest: None,
                patch: Patch {
                    id: "no-random-battles",
                    edits: &[Edit { at: 0x47882, expect: &[0x66, 0x04, 0x72, 0xff], put: &[0x60, 0x04, 0x72, 0xff] }],
                },
                moves: false,
            },
            Choice {
                value: "two-thirds",
                label: "Two thirds",
                suggest: Some(Suggest { rule: "rewards", value: "x1.5" }),
                patch: Patch {
                    id: "two-thirds-random-battles",
                    edits: &[Edit { at: 0x4787a, expect: &[0x7c, 0x08], put: &[0x7c, 0x0c] }],
                },
                moves: false,
            },
            Choice {
                value: "half",
                label: "Half",
                suggest: Some(Suggest { rule: "rewards", value: "on" }),
                patch: Patch {
                    id: "half-random-battles",
                    edits: &[Edit { at: 0x4787a, expect: &[0x7c, 0x08], put: &[0x7c, 0x10] }],
                },
                moves: false,
            },
            Choice {
                value: "third",
                label: "A third",
                suggest: Some(Suggest { rule: "rewards", value: "x3" }),
                patch: Patch {
                    id: "third-random-battles",
                    edits: &[Edit { at: 0x4787a, expect: &[0x7c, 0x08], put: &[0x7c, 0x18] }],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "rewards",
        label: "Battle rewards",
        normal: "Normal",
        hint: "Multiplies the experience and gold from each action in battle, as shown. Chests are unchanged.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "x2",
                suggest: None,
                patch: Patch {
                    id: "battle-rewards-x2",
                    edits: &[
                        Edit {
                            at: 0xa840,
                            expect: &[0x3c, 0xfc, 0x00, 0x0f, 0x3c, 0xc1],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3e, 0x00],
                        },
                        Edit {
                            at: 0xa846,
                            expect: &[0x32, 0x38, 0xb6, 0x2a, 0x4a, 0x41],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3e, 0x10],
                        },
                        Edit {
                            at: 0x43e00,
                            expect: &[0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff],
                            put: &[0xd2, 0x41, 0x3c, 0xfc, 0x00, 0x0f, 0x3c, 0xc1, 0x4e, 0x75],
                        },
                        Edit {
                            at: 0x43e10,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[
                                0x72, 0x00, 0x32, 0x38, 0xb6, 0x2a, 0xd2, 0x81, 0x0c, 0x81, 0x00, 0x00, 0xff, 0xff,
                                0x63, 0x06, 0x22, 0x3c, 0x00, 0x00, 0xff, 0xff, 0x4a, 0x81, 0x4e, 0x75,
                            ],
                        },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "x1.5",
                label: "x1.5",
                suggest: None,
                patch: Patch {
                    id: "battle-rewards-x1.5",
                    edits: &[
                        Edit {
                            at: 0xa840,
                            expect: &[0x3c, 0xfc, 0x00, 0x0f, 0x3c, 0xc1],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3e, 0x40],
                        },
                        Edit {
                            at: 0xa846,
                            expect: &[0x32, 0x38, 0xb6, 0x2a, 0x4a, 0x41],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3e, 0x50],
                        },
                        Edit {
                            at: 0x43e40,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[0x30, 0x01, 0xe2, 0x48, 0xd2, 0x40, 0x3c, 0xfc, 0x00, 0x0f, 0x3c, 0xc1, 0x4e, 0x75],
                        },
                        Edit {
                            at: 0x43e50,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff,
                            ],
                            put: &[
                                0x72, 0x00, 0x32, 0x38, 0xb6, 0x2a, 0x20, 0x01, 0xe2, 0x88, 0xd2, 0x80, 0x0c, 0x81,
                                0x00, 0x00, 0xff, 0xff, 0x63, 0x06, 0x22, 0x3c, 0x00, 0x00, 0xff, 0xff, 0x4a, 0x81,
                                0x4e, 0x75,
                            ],
                        },
                    ],
                },
                moves: false,
            },
            Choice {
                value: "x3",
                label: "x3",
                suggest: None,
                patch: Patch {
                    id: "battle-rewards-x3",
                    edits: &[
                        Edit {
                            at: 0xa840,
                            expect: &[0x3c, 0xfc, 0x00, 0x0f, 0x3c, 0xc1],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3e, 0x80],
                        },
                        Edit {
                            at: 0xa846,
                            expect: &[0x32, 0x38, 0xb6, 0x2a, 0x4a, 0x41],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3e, 0x90],
                        },
                        Edit {
                            at: 0x43e80,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                            ],
                            put: &[0x30, 0x01, 0xd2, 0x41, 0xd2, 0x40, 0x3c, 0xfc, 0x00, 0x0f, 0x3c, 0xc1, 0x4e, 0x75],
                        },
                        Edit {
                            at: 0x43e90,
                            expect: &[
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff,
                            ],
                            put: &[
                                0x72, 0x00, 0x32, 0x38, 0xb6, 0x2a, 0x20, 0x01, 0xd2, 0x81, 0xd2, 0x80, 0x0c, 0x81,
                                0x00, 0x00, 0xff, 0xff, 0x63, 0x06, 0x22, 0x3c, 0x00, 0x00, 0xff, 0xff, 0x4a, 0x81,
                                0x4e, 0x75,
                            ],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
    Tweak {
        id: "battle-scenes",
        label: "Battle scenes",
        normal: "Original",
        hint: "Fast: attack scenes wait less on messages and pauses; your message speed still counts. While a spell is on screen the pace is the original's.",
        six_button: false,
        pad: Table(&[]),
        keys: Table(&[]),
        choices: &[
            Choice {
                value: "on",
                label: "Fast",
                suggest: None,
                patch: Patch {
                    id: "fast-battle-scenes",
                    edits: &[
                        // The scene's script pauses, the pause on each blow (two sides), the message wait and the last one.
                        Edit {
                            at: 0x190d6,
                            expect: &[0x30, 0x1e, 0x4e, 0xf8, 0x0f, 0x04],
                            put: &[0x4e, 0xf9, 0x00, 0x04, 0x3f, 0x20],
                        },
                        Edit {
                            at: 0x18f32,
                            expect: &[0x70, 0x14, 0x4e, 0xb8, 0x0f, 0x04],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3f, 0x40],
                        },
                        Edit {
                            at: 0x19082,
                            expect: &[0x70, 0x14, 0x4e, 0xb8, 0x0f, 0x04],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3f, 0x40],
                        },
                        Edit {
                            at: 0x19212,
                            expect: &[0x72, 0x08, 0x92, 0x40, 0x42, 0x40, 0x03, 0xc0],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3f, 0x60, 0x4e, 0x71],
                        },
                        Edit {
                            at: 0x19250,
                            expect: &[0x72, 0x07, 0x92, 0x40, 0x42, 0x40, 0x03, 0xc0],
                            put: &[0x4e, 0xb9, 0x00, 0x04, 0x3f, 0x80, 0x4e, 0x71],
                        },
                        // The scene's own fade from the map and fade in take a step every frame, not every third: they
                        // run one routine that waits for the fade and puts the game's step length back.
                        Edit {
                            at: 0x19eae,
                            expect: &[0x11, 0xfc, 0x00, 0x01, 0xde, 0xf0],
                            put: &[0x4e, 0xf9, 0x00, 0x04, 0x3f, 0xc0],
                        },
                        Edit {
                            at: 0x19eca,
                            expect: &[0x11, 0xfc, 0x00, 0x02, 0xde, 0xf0],
                            put: &[0x4e, 0xf9, 0x00, 0x04, 0x3f, 0xc8],
                        },
                        Edit {
                            at: 0x43fc0,
                            expect: &[0xff; 60],
                            put: &[
                                0x11, 0xfc, 0x00, 0x01, 0xde, 0xf0, 0x60, 0x06, 0x11, 0xfc, 0x00, 0x02, 0xde, 0xf0,
                                0x1f, 0x38, 0xde, 0xf2, 0x11, 0xfc, 0x00, 0x01, 0xde, 0xf2, 0x42, 0x78, 0xdf, 0xaa,
                                0x42, 0x38, 0xde, 0xf3, 0x11, 0xfc, 0x00, 0x01, 0xde, 0xf4, 0x11, 0xfc, 0x00, 0x0f,
                                0xde, 0xf5, 0x4e, 0xb8, 0x0e, 0xee, 0x4a, 0x38, 0xde, 0xf0, 0x66, 0xf6, 0x11, 0xdf,
                                0xde, 0xf2, 0x4e, 0x75,
                            ],
                        },
                        // Each routine shortens its wait only while no spell is being drawn ($B585 = 0): a spell draws
                        // random numbers every frame, so its length has to stay. A message keeps at least 32 frames.
                        Edit {
                            at: 0x43f20,
                            expect: &[0xff; 14],
                            put: &[0x30, 0x1e, 0x4a, 0x38, 0xb5, 0x85, 0x66, 0x02, 0xe2, 0x48, 0x4e, 0xf8, 0x0f, 0x04],
                        },
                        Edit {
                            at: 0x43f40,
                            expect: &[0xff; 14],
                            put: &[0x70, 0x14, 0x4a, 0x38, 0xb5, 0x85, 0x66, 0x02, 0xe4, 0x48, 0x4e, 0xf8, 0x0f, 0x04],
                        },
                        Edit {
                            at: 0x43f60,
                            expect: &[0xff; 24],
                            put: &[
                                0x72, 0x08, 0x92, 0x40, 0x42, 0x40, 0x03, 0xc0, 0x4a, 0x38, 0xb5, 0x85, 0x66, 0x08,
                                0x0c, 0x40, 0x00, 0x20, 0x63, 0x02, 0xe2, 0x48, 0x4e, 0x75,
                            ],
                        },
                        Edit {
                            at: 0x43f80,
                            expect: &[0xff; 18],
                            put: &[
                                0x72, 0x07, 0x92, 0x40, 0x42, 0x40, 0x03, 0xc0, 0x4a, 0x38, 0xb5, 0x85, 0x66, 0x02,
                                0xe2, 0x48, 0x4e, 0x75,
                            ],
                        },
                    ],
                },
                moves: false,
            },
        ],
    },
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn faster_battle_scenes_need_the_cartridges_own_waits() {
        let tweak = TWEAKS.iter().find(|tweak| tweak.id == "battle-scenes").unwrap();
        let edits = tweak.choices[0].patch.edits;
        let mut rom = vec![0xff; 0x200000];
        for change in edits {
            let Edit { at, expect, put } = change else { panic!("not a plain edit") };
            assert_eq!(expect.len(), put.len(), "at {at:#x}");
            let at = *at as usize;
            rom[at..at + expect.len()].copy_from_slice(expect);
        }
        assert!(shared::fitting(tweak, "on", &rom).is_some());
        rom[edits[0].at() as usize] ^= 1;
        assert!(shared::fitting(tweak, "on", &rom).is_none(), "other bytes");
    }
}
