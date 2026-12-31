// SPDX-License-Identifier: GPL-3.0-only
use shared::facts::*;

pub static GAME: Game = Game {
    id: "knuckles-chaotix",
    title: "Knuckles' Chaotix",
    six_button: false,
    speed_steps: false,
    tall_table: false,
    button_names: Table(&[("A", "Call (10 rings)"), ("B", "Hold or throw"), ("C", "Jump or fly")]),
    touch_names: Table(&[("A", "Call"), ("B", "Hold"), ("C", "Jump/Fly")]),
    right_stick: Table(&[]),
    title_buttons: &[],
    buttons_help: Some("With the game's default controls, <b>A</b> calls your partner for 10 rings. Stand over them, hold <b>B</b> and let go to throw. <b>C</b> jumps, or flies with Charmy."),
    pad: Table(&[]),
    keys: Table(&[]),
    settings: Table(&[]),
    save: None,
    no_save: false,
    eeprom: None,
};

pub static CARTRIDGES: &[Cartridge] = &[Cartridge {
    title: GAME.title,
    // The Japanese and US cartridge has the same serial. Match the European file only.
    codes: &[],
    other_codes: &[],
    size: 0x300000,
    files: &[File {
        sha1: "5C1A2E327A656217604D4BAE7E141764A7E59922",
        version: Some("Europe"),
        crc32: Some("41D63572"),
        region: Some("europe"),
        refused: None,
    }],
    builds: &[],
    layout_of: None,
    layout_samples: &[],
    runs: "runs",
    needs: None,
}];
