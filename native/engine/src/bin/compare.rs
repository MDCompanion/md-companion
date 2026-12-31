// SPDX-License-Identifier: GPL-3.0-only
//! Runs the console with scripted input and writes the CRC-32 of each of its parts after every frame, for
//! tools/compare.ts to compare with the same run of the TypeScript console.
//!
//!   compare <rom> <frames> <presses> <folder> [name=value...]
//!
//! A press is frame:length:mask, or frame:length:mask:1 for the second pad; presses are separated by commas.
//! The options:
//!   region   europe or japan
//!   pads     6 for 6-button pads
//!   saves    none, sega or ea (serial EEPROM), or first:last:lane (hexadecimal, `SaveMemory`)
//!   speed    the 68000's speed, 1.5 or 2
//!   sprites  all: without the console's limit
//!   state    a frame before which the console is replaced by a new one that loads its saved state
//!   look     a frame to record in detail: every instruction's registers and each part's bytes

use mdengine::cartridge::{Region, SaveMemory, Saves};
use mdengine::eeprom::Lines;
use mdengine::game::Game;
use mdengine::genesis::{Genesis, Settings};
use mdengine::m68k::M68k;
use mdengine::renderer::Renderer;
use std::fmt::Write;
use std::time::Instant;

const PARTS: [&str; 9] = ["cpu", "ram", "vram", "cram", "vsram", "zram", "saves", "sound", "picture"];

fn crc32(table: &[u32; 256], data: &[u8]) -> u32 {
    !data.iter().fold(!0u32, |c, b| table[((c ^ *b as u32) & 0xff) as usize] ^ (c >> 8))
}

fn words(from: &[u16]) -> Vec<u8> {
    from.iter().flat_map(|w| w.to_le_bytes()).collect()
}

fn registers(cpu: &M68k) -> Vec<u32> {
    let mut all = vec![cpu.pc, cpu.get_sr(), cpu.cycles as u32];
    all.extend(cpu.r.iter().copied());
    all.push(cpu.other_sp);
    all
}

fn saves(text: &str) -> Saves {
    match text {
        "none" => Saves::None,
        "sega" => Saves::Eeprom(Lines::Sega),
        "ea" => Saves::Eeprom(Lines::ElectronicArts),
        _ => {
            let n: Vec<u32> = text.split(':').map(|p| u32::from_str_radix(p, 16).expect("first:last:lane")).collect();
            Saves::Memory(SaveMemory { start: n[0], end: n[1], lane: n[2] })
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 5 {
        eprintln!("compare <rom> <frames> <presses> <folder> [name=value...]");
        std::process::exit(2);
    }
    let frames: usize = args[2].parse().expect("frames");
    let mut masks = vec![[0u32; 2]; frames];
    for press in args[3].split(',').filter(|e| !e.is_empty()) {
        let n: Vec<usize> = press.split(':').map(|p| p.parse().expect("frame:length:mask")).collect();
        for mask in masks.iter_mut().skip(n[0]).take(n[1]) {
            mask[n.get(3).copied().unwrap_or(0)] |= n[2] as u32;
        }
    }
    let option = |name: &str| args[5..].iter().find_map(|a| a.strip_prefix(name)?.strip_prefix('='));
    let settings = Settings {
        region: match option("region") {
            Some("europe") => Region::Europe,
            Some("japan") => Region::Japan,
            _ => Region::Overseas,
        },
        six_button: option("pads") == Some("6"),
        saves: option("saves").map(saves),
        addon: None,
    };
    let speed: f64 = option("speed").map_or(1.0, |s| s.parse().expect("speed"));
    let frame = |name| option(name).map(|f| f.parse::<usize>().expect("frame"));
    let (look, state) = (frame("look"), frame("state"));
    let rom = std::fs::read(&args[1]).expect("rom");
    let set_up = || {
        let mut picture = Renderer::new();
        picture.set_sprite_limit(option("sprites") != Some("all"));
        let mut machine = Box::new(Genesis::new(rom.clone(), settings, picture));
        machine.cpu_speed = speed;
        machine
    };
    let table: [u32; 256] = std::array::from_fn(|n| {
        (0..8).fold(n as u32, |c, _| if c & 1 != 0 { 0xedb88320 ^ (c >> 1) } else { c >> 1 })
    });

    let mut machine = set_up();
    let (mut left, mut right) = ([0f32; 4096], [0f32; 4096]);
    let mut lines = String::new();
    let mut spent = 0.0;
    let mut used = [0; 6];
    for (f, mask) in masks.iter().enumerate() {
        if state == Some(f) {
            let state = machine.save_state();
            machine = set_up();
            assert!(machine.load_state(&state), "the console did not take its own state");
            println!("frame {f}: went on from a state of {} bytes", state.len());
        }
        machine.set_buttons(0, mask[0]);
        machine.set_buttons(1, mask[1]);
        let mut trace = String::new();
        let begun = Instant::now();
        if look == Some(f) {
            machine.run_frame_with(false, &mut |cpu| {
                for r in registers(cpu) {
                    write!(trace, "{r:08x} ").unwrap();
                }
                trace.push('\n');
            });
        } else {
            machine.run_frame();
        }
        let n = machine.board.sound.drain(&mut left, &mut right);
        spent += begun.elapsed().as_secs_f64();

        let board = &machine.board;
        let sound = left[..n].iter().chain(&right[..n]).flat_map(|s| ((s * 32767.0) as i16).to_le_bytes()).collect();
        let picture = machine.game.image().colours().iter().flat_map(|p| p.to_le_bytes()).collect();
        let parts: [Vec<u8>; 9] = [
            registers(&machine.cpu).iter().flat_map(|r| r.to_le_bytes()).collect(),
            board.mem.ram.to_vec(),
            board.vdp.vram.to_vec(),
            words(&board.vdp.cram),
            words(&board.vdp.vsram),
            board.sound.z80.ram.to_vec(),
            board.mem.battery.clone(),
            sound,
            picture,
        ];
        let reg = board.vdp.reg;
        let new = [reg[12] & 6 == 6, reg[12] & 8 != 0, board.vdp.picture_lines == 240, reg[11] & 3 == 3, reg[11] & 4 != 0, machine.battery_changed()];
        used.iter_mut().zip(new).for_each(|(count, new)| *count += new as usize);
        for part in &parts {
            write!(lines, "{:08x} ", crc32(&table, part)).unwrap();
        }
        lines.push('\n');
        if look == Some(f) {
            std::fs::write(format!("{}/core-trace.txt", args[4]), &trace).expect("write");
            for (name, part) in PARTS.iter().zip(&parts) {
                std::fs::write(format!("{}/core-{name}.bin", args[4]), part).expect("write");
            }
        }
    }
    if machine.cpu.halted {
        println!("the 68000 has halted: {}", machine.cpu.halt_reason);
    }
    println!(
        "frames with interlace {}, shadow/highlight {}, 240 lines {}, scroll by line {}, by column {}, saves written {}",
        used[0], used[1], used[2], used[3], used[4], used[5]
    );
    std::fs::write(format!("{}/core.txt", args[4]), format!("{}\n{lines}", spent * 1000.0 / frames as f64))
        .expect("write");
}
