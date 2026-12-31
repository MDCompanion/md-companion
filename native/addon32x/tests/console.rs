// SPDX-License-Identifier: GPL-3.0-only
//! The 32X in the console, on a cartridge made up here: its start, its picture memory, the three kinds of line, and states.

use md32x::{Mars, Picture};
use mdengine::addon::AddOn;
use mdengine::genesis::{Genesis, Settings};
use mdengine::m68k::Bus;

fn put16(rom: &mut [u8], at: usize, words: &[u16]) {
    for (to, word) in rom[at..].chunks_exact_mut(2).zip(words) {
        to.copy_from_slice(&word.to_be_bytes());
    }
}

/// The 68000 switches the 32X on and lets the SH-2s go; the master then adds to a word of shared memory for ever.
fn cartridge() -> Vec<u8> {
    let mut rom = vec![0; 0x20000];
    put16(&mut rom, 0, &[0x00ff, 0xfffe, 0, 0x400]);
    rom[0x100..0x110].copy_from_slice(b"SEGA 32X        ");
    put16(&mut rom, 0x18e, &[0x1234]);
    // The program: from $1000 to the start of the shared memory, 256 bytes; the start and the vectors of both SH-2s.
    let header = [0x1000u32, 0, 0x100, 0x0600_0000, 0x0600_0020, 0x0600_0000, 0x0600_0000];
    put16(&mut rom, 0x3d4, &header.map(|v| [(v >> 16) as u16, v as u16]).concat());
    // move.w #1,$A15100; move.w #3,$A15100; bra to itself: copied to work RAM and run there, as real ones do.
    let run = [0x33fc, 0x0001, 0x00a1, 0x5100, 0x33fc, 0x0003, 0x00a1, 0x5100, 0x60fe];
    for (n, word) in run.into_iter().enumerate() {
        put16(&mut rom, 0x400 + n * 8, &[0x33fc, word, 0x00ff, n as u16 * 2]);
    }
    put16(&mut rom, 0x400 + run.len() * 8, &[0x4ef9, 0x00ff, 0x0000]);
    // Master: r1 = the address; r0 = the word there, plus 1, and back. Slave: bra to itself.
    put16(&mut rom, 0x1000, &[0xd103, 0x6012, 0x7001, 0x2102, 0xaffb, 0x0009, 0, 0, 0x0600, 0x1000]);
    put16(&mut rom, 0x1020, &[0xaffe, 0x0009]);
    rom
}

fn console() -> Genesis<Picture> {
    let settings = Settings { addon: Some(md32x::plugged), ..Default::default() };
    Genesis::new(cartridge(), settings, Picture::default())
}

/// The 32X by itself, switched on and running.
fn started() -> Mars {
    let mut x = Mars::new(&cartridge());
    x.set_pal(false);
    x.write16(0, 0xa1_5100, 3);
    x
}

#[test]
fn both_processors_start_and_the_shared_words_say_so() {
    let mut x = started();
    let words: Vec<_> = (0..5).map(|n| x.read16(0, 0xa1_5120 + 2 * n).unwrap()).collect();
    assert_eq!(words, [0x4d5f, 0x4f4b, 0x535f, 0x4f4b, 0x1234]);
    let count = |x: &Mars| u32::from_be_bytes(x.bus.sdram[0x1000..0x1004].try_into().unwrap());
    x.run(384_017); // a frame
    assert!((50_000..70_000).contains(&count(&x)) && !x.cpus[0].halted, "{} passes in a frame", count(&x));
}

#[test]
fn a_saved_state_goes_on_exactly() {
    let (mut a, mut b) = (console(), console());
    (0..3).for_each(|_| a.run_frame());
    assert!(b.load_state(&a.save_state()));
    for m in [&mut a, &mut b] {
        (0..3).for_each(|_| m.run_frame());
    }
    let state = a.save_state();
    assert!(state == b.save_state());
    // Without the 32X's part it is not a state of this cartridge.
    let mut plain = Genesis::new(cartridge(), Settings::default(), mdengine::renderer::Renderer::new());
    assert!(!plain.load_state(&state) && !a.load_state(&plain.save_state()));
    assert!(state == a.save_state());
    a.power_cycle();
    assert!(a.frame == 0 && a.board.mem.addon().unwrap().rom16(0x88_0100).is_none(), "switched off again");
}

#[test]
fn picture_memory_belongs_to_one_side_and_changes_at_blanking() {
    let mut x = started().bus;
    x.sh_write16(0, 0, 0x8000);
    x.frame_write16(0x100, 0x1234, true);
    x.frame_write8(0x100, 0, true);
    x.frame_write16(0x20100, 0x0056, true);
    assert_eq!(x.frame_read16(0x100, true), 0x1256);
    x.frame_write16(0x100, 0xffff, false);
    assert_eq!((x.frame_read16(0x100, true), x.frame_read16(0x100, false)), (0x1256, 0xffff));
    x.sh_write16(0, 0x100, 1);
    x.sh_write16(0, 0x10a, 1);
    assert_eq!(x.sh_read(0, 0x10a) & 1, 0);
    x.begin_vblank();
    assert_eq!(x.sh_read(0, 0x10a) & 1, 1);
    // A fill stays inside its block of 256 words.
    [(0x104, 3), (0x106, 0x02fe), (0x108, 0x7777)].into_iter().for_each(|(o, v)| x.sh_write16(0, o, v));
    let filled = [0x5fc, 0x5fe, 0x400, 0x402, 0x404].map(|a| x.frame_read16(a, true));
    assert_eq!(filled, [0x7777, 0x7777, 0x7777, 0x7777, 0]);
}

#[test]
fn the_three_kinds_of_line_and_the_shift() {
    let mut x = started().bus;
    x.sh_write16(0, 0, 0x8000);
    (x.cram[1], x.cram[2]) = (0x001f, 0x7c00);
    let mut look = |mode: u32, shift: u32, start: u16, words: [u16; 2]| {
        put16(&mut x.frames[..], 0, &[start]);
        put16(&mut x.frames[..], start as usize * 2, &words);
        x.sh_write16(0, 0x100, mode);
        x.sh_write16(0, 0x102, shift);
        let mut line = [0; 320];
        assert_eq!(x.line(0, &mut line), Some(false));
        [line[0], line[1], line[2]]
    };
    assert_eq!(look(1, 0, 0x200, [0x0102, 0]), [0x001f, 0x7c00, 0]); // bytes
    assert_eq!(look(1, 1, 0x200, [0x0102, 0]), [0x7c00, 0, 0]);
    assert_eq!(look(1, 1, 0x2ff, [0x0102, 0]), [0x001f, 0x7c00, 0], "no shift on a line whose address ends in $FF");
    assert_eq!(look(3, 0, 0x200, [0x0102, 0]), [0x7c00, 0x7c00, 0]); // a run of two
    assert_eq!(look(2, 0, 0x200, [0x001f, 0x03e0]), [0x001f, 0x03e0, 0]); // words
}

#[test]
fn small_rules_of_the_registers() {
    let mut x = started();
    // A request to the slave leaves the one that the master has not answered yet.
    x.write16(0, 0xa1_5102, 1);
    x.write16(0, 0xa1_5102, 2);
    assert_eq!(x.read16(0, 0xa1_5102), Some(3));
    x.bus.sh_write16(0, 0x1a, 0);
    assert_eq!(x.read16(0, 0xa1_5102), Some(2));
    // The 68000 chooses the speakers and nothing else.
    x.bus.sh_write16(0, 0x30, 0x0385);
    x.write16(0, 0xa1_5130, 0x000a);
    assert_eq!(x.read16(0, 0xa1_5130), Some(0x038a));
    // Both halves of the free-running counter belong to one moment, also when it moves on between them.
    let Mars { bus, cpus: [_, slave], .. } = &mut x;
    slave.chip_write8(bus, 0x12, 0x12);
    slave.chip_write8(bus, 0x13, 0xff);
    assert_eq!(slave.chip_read8(0x12), 0x12);
    slave.total += 64;
    assert_eq!((slave.chip_read8(0x13), slave.chip_read16(0x12)), (0xff, 0x1307));
    // The watchdog's counter goes back to 0 when it is switched off.
    slave.chip_write16(bus, 0x80, 0x5a40);
    slave.chip_write16(bus, 0x80, 0xa518);
    assert_eq!(slave.chip_read8(0x81), 0);
}

/// This state with one of its values replaced.
fn changed(state: &[u8], name: &str, value: &[u8]) -> Vec<u8> {
    let part = mdstate::parts(state).find(|part| part.name == name.as_bytes()).unwrap_or_else(|| panic!("no {name}"));
    let at = part.values.as_ptr() as usize - state.as_ptr() as usize;
    let mut state = state.to_vec();
    state[at..at + value.len()].copy_from_slice(value);
    state
}

#[test]
fn a_state_with_impossible_values_is_refused() {
    let mut m = console();
    (0..3).for_each(|_| m.run_frame());
    let state = m.save_state();
    for (name, value) in [("reached", i64::MIN), ("reached", 1 << 50), ("line_start", i64::MAX), ("master/total", -1), ("slave/total", 1 << 60)] {
        assert!(!m.load_state(&changed(&state, &format!("machine/addon/{name}"), &value.to_le_bytes())), "{name} {value}");
    }
    assert!(!m.load_state(&changed(&state, "machine/addon/master/left", &i32::MAX.to_le_bytes())));
    assert!(m.save_state() == state, "it stays as it was");
    let mut far = changed(&state, "machine/addon/bus/fill_length", &[0xff; 4]);
    far = changed(&far, "machine/addon/bus/shift", &[0xff; 4]);
    assert!(m.load_state(&far));
    (0..3).for_each(|_| m.run_frame());
}

#[test]
fn a_fill_stays_in_its_block_of_256_words() {
    let mut x = started();
    x.bus.sh_write16(0, 0, 0x8000);
    [(0x104, 3), (0x106, 0x1fe), (0x108, 0xabcd)].into_iter().for_each(|(o, v)| x.bus.sh_write16(0, o, v));
    let filled: Vec<u32> = (0..0x400).filter(|n| x.bus.frame_read16(n * 2, true) == 0xabcd).collect();
    assert_eq!(filled, [0x100, 0x101, 0x1fe, 0x1ff]);
    assert_eq!(x.bus.sh_read(0, 0x106), 0x102);
}

/// A pulse is one count shorter than its register says: 1 is silence and 0 the longest.
#[test]
fn the_width_of_a_pulse() {
    let sound = |width| {
        let mut x = started();
        x.set_pal(false);
        [(0x30, 5), (0x32, 0x101), (0x38, width)].into_iter().for_each(|(o, v)| x.bus.sh_write16(0, o, v));
        x.run(20_000);
        let (mut left, mut right) = ([0.0; 16], [0.0; 16]);
        x.mix(&mut left, &mut right);
        left
    };
    assert_eq!(sound(1), [0.0; 16]);
    assert!(sound(0) == sound(0xfff) && sound(0) == sound(0x101) && sound(0) != sound(0x100));
}

/// The 32X shows the cartridge a megabyte at a time from $900000 on, and its save memory with it.
#[test]
fn a_cartridge_keeps_its_save() {
    let mut rom = cartridge();
    // Battery RAM on the odd bytes from $200001 to $203FFF.
    put16(&mut rom, 0x1b0, &[0x5241, 0xf820, 0x0020, 0x0001, 0x0020, 0x3fff]);
    let mut m = Genesis::new(rom, Settings { addon: Some(md32x::plugged), ..Default::default() }, Picture::default());
    (0..3).for_each(|_| m.run_frame());
    let Genesis { board, cpu, .. } = &mut m;
    board.write16(cpu, 0xa1_5104, 2);
    board.write8(cpu, 0x90_0001, 0x5a);
    board.write16(cpu, 0x90_0002, 0x1234);
    assert_eq!((board.read8(cpu, 0x90_0001), board.read16(cpu, 0x90_0002)), (0x5a, 0xff34));
    assert_eq!(board.mem.battery[..2], [0x5a, 0x34]);
    board.write16(cpu, 0xa1_5104, 0);
    board.write8(cpu, 0x90_0001, 0x77);
    assert!(board.mem.battery[0] == 0x5a && board.read16(cpu, 0x90_0100) == 0x5345, "the ROM again");
    assert!(m.battery_changed(), "the app is told to write it");
}
