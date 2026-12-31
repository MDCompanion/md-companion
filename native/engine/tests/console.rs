// SPDX-License-Identifier: GPL-3.0-only
//! Tests of what tools/compare.ts cannot compare with the TypeScript console, on small programs written here.

use mdengine::addon::AddOn;
use mdengine::cartridge::{header_saves, Region, SaveMemory, Saves};
use mdengine::eeprom::{Lines, SerialEeprom};
use mdengine::game::{Game, Watches};
use mdengine::genesis::{Board, Genesis, Mem, Settings};
use mdengine::iochip::{IoChip, Mouse};
use mdengine::m68k::M68k;
use mdengine::patch::{Edit, Patch, Refused};
use mdengine::renderer::{Image, Renderer};
use mdengine::state::{Keep, Stream};
use mdengine::vdp::Vdp;
use mdstate::Kind;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::Instant;

/// A cartridge of 4 KB with a program at $200.
fn cartridge(program: &[u16]) -> Vec<u8> {
    let mut rom = vec![0; 0x1000];
    rom[..8].copy_from_slice(&[0x00, 0xff, 0xe0, 0x00, 0, 0, 0x02, 0]);
    for (bytes, word) in rom[0x200..].chunks_exact_mut(2).zip(program) {
        bytes.copy_from_slice(&word.to_be_bytes());
    }
    rom
}

/// addq.w #1,($FF0000).l; bra back to it
const COUNT: [u16; 4] = [0x5279, 0x00ff, 0x0000, 0x60f8];

fn plain(rom: Vec<u8>) -> Genesis<Renderer> {
    Genesis::new(rom, Settings::default(), Renderer::new())
}

struct Wires {
    chip: SerialEeprom,
    bytes: Vec<u8>,
    lines: Lines,
    /// How many writes made the chip store something in `bytes`.
    kept: u32,
}

impl Wires {
    fn set(&mut self, clock: u32, data: u32) {
        let value = match self.lines {
            Lines::Sega => clock << 1 | data,
            Lines::ElectronicArts => clock << 6 | data << 7,
        };
        self.kept += self.chip.shift(value, &mut self.bytes) as u32;
    }
    fn line(&self) -> u32 {
        (self.chip.output() != 0) as u32
    }
    fn start(&mut self) {
        self.set(0, 1);
        self.set(1, 1);
        self.set(1, 0);
        self.set(0, 0);
    }
    fn stop(&mut self) {
        self.set(0, 0);
        self.set(1, 0);
        self.set(1, 1);
    }
    /// Sends a byte and checks that the chip acknowledges it.
    fn send(&mut self, byte: u32) {
        for bit in (0..8).rev() {
            self.set(0, byte >> bit & 1);
            self.set(1, byte >> bit & 1);
        }
        self.set(0, 1);
        self.set(1, 1);
        assert_eq!(self.line(), 0, "the chip answers");
        self.set(0, 1);
    }
    fn receive(&mut self, more: bool) -> u32 {
        let mut byte = 0;
        for _ in 0..8 {
            self.set(1, 1);
            byte = byte << 1 | self.line();
            self.set(0, 1);
        }
        self.set(0, !more as u32);
        self.set(1, !more as u32);
        self.set(0, !more as u32);
        byte
    }
}

#[test]
fn a_serial_eeprom_keeps_what_is_written() {
    for lines in [Lines::Sega, Lines::ElectronicArts] {
        let mut w = Wires { chip: SerialEeprom::new(lines), bytes: vec![0xff; 128], lines, kept: 0 };
        w.start();
        w.send(0x7e << 1);
        for byte in [0x12, 0x34, 0x56] {
            w.send(byte);
        }
        assert_eq!(w.kept, 0, "nothing before the end");
        w.stop();
        assert_eq!(w.kept, 1);
        // The third byte wraps to the first of the group of four.
        assert_eq!(w.bytes[0x7c..], [0x56, 0xff, 0x12, 0x34]);
        w.bytes[0] = 0x9a;
        w.start();
        w.send(0x7f << 1 | 1);
        assert_eq!([w.receive(true), w.receive(false)], [0x34, 0x9a], "reading goes on at the start");
        w.stop();
        assert_eq!(w.kept, 1);
    }
}

#[test]
fn save_memory_answers_on_its_own_bytes() {
    // move.w #$1234,($200000).l; move.w ($200000).l,($FF0000).l; bra to itself
    let mut rom = cartridge(&[0x33fc, 0x1234, 0x0020, 0x0000, 0x33f9, 0x0020, 0x0000, 0x00ff, 0x0000, 0x60fe]);
    rom[0x1b0..0x1bc].copy_from_slice(&[b'R', b'A', 0xf8, 0x20, 0x00, 0x20, 0x00, 0x01, 0x00, 0x20, 0x3f, 0xff]);
    assert_eq!(header_saves(&rom), Saves::Memory(SaveMemory { start: 0x200001, end: 0x203fff, lane: 1 }));
    let mut m = plain(rom);
    m.run_frame();
    assert_eq!(m.board.mem.ram[..2], [0xff, 0x34]);
    assert_eq!((m.board.mem.battery.len(), m.board.mem.battery[0]), (0x2000, 0x34));
    assert!(m.battery_changed() && !m.battery_changed());
    m.power_cycle();
    assert_eq!((m.board.mem.battery[0], m.board.mem.ram[1], m.frame), (0x34, 0, 0));
}

#[test]
fn a_header_for_europe_alone_asks_for_50_hz() {
    let mut rom = cartridge(&COUNT);
    for (letters, region) in [(b"E  ", Region::Europe), (b"8  ", Region::Europe), (b"JUE", Region::Overseas), (b"J  ", Region::Overseas)] {
        rom[0x1f0..0x1f3].copy_from_slice(letters);
        assert_eq!(Region::of_header(&rom), region);
    }
}

#[test]
fn a_six_button_pad_shows_itself_and_its_buttons() {
    let mut io = IoChip::new(0xa0, true);
    io.pads[1].buttons = 1 << 10 | 1 << 7 | 1; // X, Start, Up
    io.write(2, 0x40, 0);
    io.write(5, 0x40, 0);
    let mut read = |now: i64| -> Vec<u32> {
        let ways = [0x40, 0, 0x40, 0, 0x40, 0, 0x40, 0];
        ways.iter()
            .map(|&way| {
                io.write(2, way, now);
                io.read(2, now) & 0x3f
            })
            .collect()
    };
    let twice = [0x3e, 0x12, 0x3e, 0x12, 0x3e, 0x10, 0x3b, 0x1f];
    assert_eq!(read(1000), twice);
    assert_eq!(read(2000), twice, "from the start after the last");
    assert_eq!(read(1_000_000)[..2], twice[..2]);
}

/// Port 2 as Rise of the Dragon reads a mouse: TL has to answer each change of TR. The first nine of its 15 nibbles.
fn packet(io: &mut IoChip) -> [u32; 9] {
    io.write(5, 0x60, 0);
    io.write(2, 0x60, 0);
    assert_eq!(io.read(2, 0) & 0x1f, 0x10, "at rest");
    let nibbles: Vec<u32> = (0..15)
        .map(|n| {
            let tr = if n % 2 == 0 { 0x20 } else { 0 };
            io.write(2, tr, 0);
            let read = io.read(2, 0);
            assert_eq!(read & 0x10, tr >> 1, "nibble {n}");
            read & 0xf
        })
        .collect();
    assert_eq!(nibbles[9..], [0; 6]);
    io.write(2, 0x60, 0);
    nibbles[..9].try_into().unwrap()
}

#[test]
fn a_mouse_shows_itself_and_tells_a_movement_once() {
    let mut io = IoChip::new(0xa0, false);
    io.mouse = Some(Mouse::new([-14, 83], 1));
    // Is there a mouse? Only TH is driven.
    io.write(5, 0x40, 0);
    io.write(2, 0x40, 0);
    assert_eq!(io.read(2, 0) & 0xf, 0);
    io.write(2, 0, 0);
    assert_eq!(io.read(2, 0) & 0xf, 0xb);
    // Its start: TL follows TR while TH is high.
    io.write(5, 0x60, 0);
    io.write(2, 0x40, 0);
    assert_eq!(io.read(2, 0) & 0x10, 0);
    io.write(2, 0x60, 0);
    assert_eq!(io.read(2, 0) & 0x10, 0x10);

    io.mouse = Some(Mouse::new([-14, 83], 1));
    // 14 to the left is $F2, 83 down is 83 less upwards, $AD; both signs are set.
    assert_eq!(packet(&mut io), [0xb, 0xf, 0xf, 3, 1, 0xf, 0x2, 0xa, 0xd]);
    assert_eq!(packet(&mut io), [0xb, 0xf, 0xf, 0, 0, 0, 0, 0, 0]);
    io.mouse = Some(Mouse::new([304, -20], 2));
    assert_eq!(packet(&mut io), [0xb, 0xf, 0xf, 0, 2, 0xf, 0xf, 0x1, 0x4]);
}

#[test]
fn a_mouse_changes_no_state_and_no_other_port() {
    fn kept(io: &mut IoChip) -> Vec<u8> {
        let mut s = Stream::to_write(Vec::new());
        io.keep(&mut s);
        s.into_body()
    }
    let (mut without, mut with) = (IoChip::new(0xa0, true), IoChip::new(0xa0, true));
    with.mouse = Some(Mouse::new([9, 9], 1));
    for io in [&mut without, &mut with] {
        io.pads[0].buttons = 1 << 5;
        for (reg, value) in [(4, 0x40), (1, 0x40), (1, 0), (5, 0x60), (2, 0x60), (2, 0x20), (2, 0)] {
            io.write(reg, value, 0);
        }
    }
    assert_eq!(with.read(1, 0), without.read(1, 0));
    let state = kept(&mut with);
    assert_eq!(state, kept(&mut without), "a state is the same with a mouse and without one");
    // Loading it leaves the port as it is, with nothing waiting to be told.
    for mouse in [None, Some(Mouse::new([9, 9], 1))] {
        let mut io = IoChip::new(0xa0, true);
        let there = mouse.is_some();
        io.mouse = mouse;
        let mut s = Stream::to_read(state.clone());
        io.keep(&mut s);
        assert!(s.complete());
        assert_eq!(io.mouse.is_some(), there);
        if there {
            assert_eq!(packet(&mut io)[3..], [0; 6]);
        }
    }
    // Pulled out, the pad is back.
    with.mouse = None;
    with.write(2, 0x60, 0);
    without.write(2, 0x60, 0);
    assert_eq!(with.read(2, 0), without.read(2, 0));
}

#[test]
fn a_patch_goes_on_and_off_only_where_it_fits() {
    let rom = cartridge(&COUNT);
    let mut m = plain(rom.clone());
    m.run_frame();
    let patch = |id, at, expect: &[u8], put: &[u8]| Patch { id, edits: vec![Edit { at, expect: expect.into(), put: put.into() }] };
    let twice = patch("twice", 0x200, &[0x52], &[0x54]);
    assert_eq!(m.apply_patch(twice.clone()), Err(Refused::Busy), "the program is there");
    let free = patch("free", 0x300, &[0, 0], &[1, 2]);
    assert_eq!(m.apply_patch(free.clone()), Ok(()));
    assert_eq!(m.board.mem.rom()[0x300..0x302], [1, 2]);
    assert_eq!(m.apply_patch(free), Err(Refused::Already));
    assert_eq!(m.apply_patch(patch("other", 0x301, &[0], &[3])), Err(Refused::Overlap));
    assert_eq!(m.apply_patch(patch("wrong", 0x400, &[9], &[3])), Err(Refused::Mismatch));
    assert_eq!(m.apply_patch(patch("long", 0xfff, &[0, 0], &[3, 3])), Err(Refused::Invalid));
    m.power_cycle();
    assert!(m.has_patch("free"));
    assert_eq!(m.remove_patch("free"), Ok(()));
    assert_eq!(m.board.mem.rom(), rom);
}

struct Listener {
    picture: Renderer,
    reached: u32,
}

impl Game for Listener {
    fn power_on(&mut self, _mem: &Mem, watches: &mut Watches) {
        watches.code(0x206);
    }
    fn reached(&mut self, cpu: &M68k, _board: &Board) {
        assert_eq!(cpu.pc, 0x206);
        self.reached += 1;
    }
    fn render_line(&mut self, vdp: &mut Vdp, mem: &Mem, y: i32) {
        self.picture.render_line(vdp, mem, y);
    }
    fn image(&self) -> Image<'_> {
        self.picture.image()
    }
}

#[test]
fn a_game_hears_what_it_asked_for_and_changes_nothing() {
    let listener = Listener { picture: Renderer::new(), reached: 0 };
    let mut told = Genesis::new(cartridge(&COUNT), Settings::default(), listener);
    let mut alone = plain(cartridge(&COUNT));
    for _ in 0..3 {
        told.run_frame();
        alone.run_frame();
    }
    let count = told.board.mem.ram_word(0);
    assert!(count > 1000);
    assert_eq!((count, told.cpu.cycles), (alone.board.mem.ram_word(0), alone.cpu.cycles));
    assert!(told.game.reached.abs_diff(count) <= 1);
}

#[test]
fn a_faster_processor_does_more_in_the_same_time() {
    let count = |speed| {
        let mut m = plain(cartridge(&COUNT));
        m.cpu_speed = speed;
        m.run_frame();
        m.board.mem.ram_word(0) as f64
    };
    assert!((count(2.0) / count(1.0) - 2.0).abs() < 0.05);
}

#[derive(Default)]
struct Now {
    first: u32,
    list: [[u16; 2]; 3],
    on: bool,
}
mdengine::keep!(Now: first, list, on);

#[derive(Default)]
struct Later {
    on: bool,
    first: u32,
    list: [[u16; 2]; 3],
}
mdengine::keep!(Later: on, first, list);

#[test]
fn parts_are_found_by_their_names_and_none_is_passed_over() {
    let mut s = Stream::to_write(Vec::new());
    Now { first: 7, list: [[1, 2], [3, 4], [5, 6]], on: true }.keep(&mut s);
    let body = s.into_body();
    assert_eq!(mdstate::parts(&body).map(|p| p.name).collect::<Vec<_>>(), [&b"first"[..], b"list", b"on"]);
    let mut later = Later::default();
    let mut s = Stream::to_read(body.clone());
    later.keep(&mut s);
    assert!(s.complete());
    assert_eq!((later.first, later.list, later.on), (7, [[1, 2], [3, 4], [5, 6]], true));
    // A part nobody reads, a missing part, and a part of another kind.
    let mut s = Stream::to_read(body.clone());
    s.field("first", |s| 0u32.keep(s));
    assert!(s.whole() && !s.complete());
    let mut s = Stream::to_read(body.clone());
    s.field("last", |s| 0u32.keep(s));
    assert!(!s.whole());
    let mut s = Stream::to_read(body);
    s.field("first", |s| 0i32.keep(s));
    assert!(!s.whole());
}

#[test]
fn a_console_goes_on_from_its_state_and_refuses_another() {
    let mut m = plain(cartridge(&COUNT));
    m.run_frame();
    let state = m.save_state();
    let then = m.cpu.cycles;
    m.run_frame();
    let later = (m.cpu.cycles, m.board.mem.ram_word(0));
    for bad in [&state[..state.len() - 9], &state[1..], &[][..]] {
        assert!(!m.load_state(bad));
        assert_eq!((m.cpu.cycles, m.frame), (later.0, 2), "nothing has changed");
    }
    assert!(m.load_state(&state));
    assert_eq!((m.cpu.cycles, m.frame), (then, 1));
    m.run_frame();
    assert_eq!((m.cpu.cycles, m.board.mem.ram_word(0)), later);
}

/// A state with other values in some parts: `give` has the bytes of one, by the part's name and their number.
fn with(state: &[u8], give: impl Fn(&str, usize) -> Option<Vec<u8>>) -> Vec<u8> {
    let mut out = Vec::new();
    for part in mdstate::parts(state) {
        let (name, size) = (std::str::from_utf8(part.name).unwrap(), part.kind.size());
        let values = give(name, size).map_or(part.values.to_vec(), |one| one.repeat(part.values.len() / size));
        mdstate::put_bytes(&mut out, name, part.kind, part.needed, &values);
    }
    out
}

/// A state from a stranger must not stop the program: each value in turn is one it never holds.
#[test]
fn a_state_with_a_wrong_value_is_refused_or_played() {
    let made = || {
        let saves = Some(Saves::Eeprom(Lines::Sega));
        Genesis::new(cartridge(&COUNT), Settings { saves, ..Settings::default() }, Renderer::new())
    };
    let mut m = made();
    m.run_frame();
    // With every operator of the FM chip and every channel of the PSG at work.
    let mut state = m.save_state();
    for (end, value) in [("/ssg", 8), ("/keyed", 1), ("/ar", 20), ("/dr", 9), ("/state", 1), ("/psg/atten", 0), ("/psg/period", 9)] {
        state = with(&state, |name, size| name.ends_with(end).then(|| i64::to_le_bytes(value)[..size].to_vec()));
    }
    assert!(m.load_state(&state));
    (0..3).for_each(|_| m.run_frame());
    let state = m.save_state();
    let small = mdstate::parts(&state).filter(|part| part.values.len() <= 512);
    let names: Mutex<Vec<String>> = Mutex::new(small.map(|part| String::from_utf8_lossy(part.name).into_owned()).collect());
    let shared = Arc::new((names, state, Mutex::new(Vec::new())));
    // What each worker tries, and since when. One that does not come back cannot be ended, so the whole case ends there.
    type Trying = Arc<Mutex<Option<(String, Instant)>>>;
    let worker = |trying: Trying| {
        let shared = shared.clone();
        std::thread::spawn(move || {
            let (names, state, bad) = &*shared;
            let mut m = made();
            while let Some(name) = { let next = names.lock().unwrap().pop(); next } {
                for number in [0, 1, 2, 5, 8, 100, 8190, 8191, 100_000, -1, -100_000, 1 << 40, -(1 << 40), i64::MAX, i64::MIN, 1 << 31, 1 << 15, 1 << 7] {
                    for wrong in [number, (number as f64).to_bits() as i64, f64::NAN.to_bits() as i64] {
                        let what = format!("{name} = {number}, {wrong:x}");
                        *trying.lock().unwrap() = Some((what.clone(), Instant::now()));
                        let other = with(state, |other, size| (other == name).then(|| wrong.to_le_bytes()[..size].to_vec()));
                        let played = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                            m.load_state(&other);
                            (0..2).for_each(|_| m.run_frame());
                            m.load_state(state)
                        }));
                        if !matches!(played, Ok(true)) {
                            bad.lock().unwrap().push(format!("{what} stops it"));
                            m = made();
                        }
                    }
                }
            }
            *trying.lock().unwrap() = None;
        })
    };
    let workers: Vec<_> = (0..std::thread::available_parallelism().map_or(4, |n| n.get().min(4))).map(|_| {
        let trying = Trying::default();
        (worker(trying.clone()), trying)
    }).collect();
    let mut stuck = false;
    while !stuck && workers.iter().any(|(thread, _)| !thread.is_finished()) {
        std::thread::sleep(std::time::Duration::from_millis(50));
        for (thread, trying) in &workers {
            let held = trying.lock().unwrap().clone().filter(|(_, since)| !thread.is_finished() && since.elapsed().as_secs() >= 3);
            if let Some((what, _)) = held {
                shared.2.lock().unwrap().push(format!("{what} does not end"));
                stuck = true;
            }
        }
    }
    // The other workers end after the part they are at.
    shared.0.lock().unwrap().clear();
    let bad = shared.2.lock().unwrap().clone();
    assert!(bad.is_empty(), "{} wrong values:\n{}", bad.len(), bad.join("\n"));
}

/// Existing saved states hold these parts, so a part listed in state.txt must stay readable. A new one is read with
/// `Stream::spare_field`, because older states lack it, and is added to the list.
#[test]
fn the_parts_of_a_state_are_the_listed_ones() {
    let saves = Some(Saves::Eeprom(Lines::Sega));
    let mut m = Genesis::new(cartridge(&COUNT), Settings { saves, ..Settings::default() }, Renderer::new());
    let mut found = BTreeMap::new();
    for part in mdstate::parts(&m.save_state()) {
        // One line for all members of a list.
        let name = std::str::from_utf8(part.name).unwrap().split('/');
        let name = name.map(|word| if word.parse::<u32>().is_ok() { "N" } else { word }).collect::<Vec<_>>().join("/");
        let needed = if part.needed { "needed" } else { "spare" };
        *found.entry(format!("{name} {:?} {} {needed}", part.kind, part.values.len() / part.kind.size())).or_insert(0) += 1;
    }
    let found: Vec<String> = found.into_iter().map(|(part, times)| format!("{part} {times}")).collect();
    let listed: Vec<&str> = include_str!("state.txt").lines().filter(|line| !line.starts_with('#')).collect();
    assert_eq!(found, listed, "see tests/state.txt");
}

/// States of versions before the first release hold parts that no longer exist, marked as needed.
#[test]
fn a_state_with_the_dropped_parts_still_loads() {
    let mut m = plain(cartridge(&COUNT));
    m.run_frame();
    let mut state = m.save_state();
    mdstate::put_bytes(&mut state, "machine/cpu/instructions", Kind::I64, true, &[9; 8]);
    mdstate::put_bytes(&mut state, "machine/sound/z80/nmi_pending", Kind::U8, true, &[0]);
    assert!(m.load_state(&state));
    mdstate::put_bytes(&mut state, "machine/cpu/later", Kind::U8, true, &[0]);
    assert!(!m.load_state(&state), "a needed part that is not known");
}

#[test]
fn a_state_outlives_a_correction_of_the_save_chip() {
    let memory = Saves::Memory(SaveMemory { start: 0x200001, end: 0x203fff, lane: 1 });
    let with = |saves| Genesis::new(cartridge(&COUNT), Settings { saves: Some(saves), ..Settings::default() }, Renderer::new());
    let kinds = [Saves::None, memory, Saves::Eeprom(Lines::Sega)];
    for (before, after) in kinds.into_iter().flat_map(|before| kinds.map(|after| (before, after))) {
        let mut m = with(before);
        m.run_frame();
        let count = m.board.mem.ram_word(0);
        let state = m.save_state();
        let mut m = with(after);
        let own = m.board.mem.battery.len();
        if own > 0 {
            m.board.mem.battery[0] = 0x5a;
        }
        assert!(m.load_state(&state), "{before:?} to {after:?}");
        assert_eq!((m.board.mem.ram_word(0), m.board.mem.battery.len()), (count, own));
        assert_eq!(m.board.mem.battery.first(), if own == 0 { None } else if before == after { Some(&0xff) } else { Some(&0x5a) });
        assert_eq!(m.board.mem.in_window(0x200001), after == memory);
    }
}

#[test]
fn a_european_state_sounds_the_same_on_any_console() {
    let console = |region| Genesis::new(cartridge(&COUNT), Settings { region, ..Settings::default() }, Renderer::new());
    let mut europe = console(Region::Europe);
    europe.run_frame();
    let state = europe.save_state();
    let mut overseas = console(Region::Overseas);
    assert!(overseas.load_state(&state) && europe.load_state(&state));
    let sound = [&mut europe, &mut overseas].map(|m| {
        let (mut left, mut right) = ([0.0; 2048], [0.0; 2048]);
        m.board.sound.psg_write(0, 0x90);
        m.run_frame();
        let count = m.board.sound.drain(&mut left, &mut right);
        left[..count].to_vec()
    });
    assert!(sound[0] == sound[1]);
}

#[test]
fn a_loop_that_waits_with_tas_changes_nothing() {
    // tas ($FF0000).l; bra back to it
    let mut m = plain(cartridge(&[0x4af9, 0x00ff, 0x0000, 0x60f8]));
    m.run_frame();
    assert_eq!(m.board.mem.ram[0], 0, "the Genesis does not write the result back");
}

/// Colours that change on every line and not between two frames: each line keeps its own, frame after frame.
#[test]
fn colours_for_every_line() {
    let (mut picture, mut m) = (Renderer::new(), plain(cartridge(&COUNT)));
    let vdp = &mut m.board.vdp;
    for _ in 0..3 {
        picture.begin(vdp);
        for y in 0..224 {
            vdp.cram[0] = [0, 0x00e, 0x0e0, 0xe00][y as usize % 4];
            vdp.cram_version += 1;
            picture.colour_row(vdp, y);
        }
        let shown = picture.image();
        let of = |y: usize| shown.palettes[shown.rows[y] as usize][0];
        assert!(shown.palettes.len() <= 225 && (0..223).all(|y| of(y) != of(y + 1)));
    }
}

/// The bits of a chip's word that it leaves open have those of the next instruction, also when the program is in work RAM.
#[test]
fn open_bits_for_a_program_in_work_ram() {
    let mut m = plain(cartridge(&COUNT));
    // move.w $C00004,d0; bra to itself
    m.board.mem.ram[..8].copy_from_slice([0x3039, 0x00c0, 0x0004, 0x60fe].map(u16::to_be_bytes).as_flattened());
    m.cpu.pc = 0xff0000;
    m.run_frame();
    assert_eq!(m.cpu.r[0] & 0xfc00, 0x6000);
}

/// An add-on that only looks at the times it is told.
struct Watch(i64);

impl AddOn for Watch {
    fn set_pal(&mut self, _: bool) {}
    fn begin_line(&mut self, now: i64, _: i32, _: bool) {
        self.0 = now;
    }
    fn end_frame(&mut self, _: i64) {}
    fn rom16(&self, _: u32) -> Option<u32> {
        None
    }
    fn read16(&mut self, now: i64, a: u32) -> Option<u32> {
        assert!((-1000..2 * 3420).contains(&(now - self.0)), "read at {now} on the line from {}", self.0);
        (0x20_0000..0x40_0000).contains(&a).then_some(0)
    }
    fn write16(&mut self, _: i64, _: u32, _: u32) -> bool {
        false
    }
    fn write8(&mut self, _: i64, _: u32, _: u32) -> bool {
        false
    }
    fn mix(&mut self, _: &mut [f32], _: &mut [f32]) {}
    fn keep(&mut self, _: &mut Stream) {}
    fn fits(&self) -> bool {
        true
    }
}

/// Also when a copy by the video chip goes on from one frame into the next. An add-on that was told the time of the frame
/// before ran a whole frame ahead.
#[test]
fn an_add_on_is_told_the_time_of_this_frame() {
    // lea $C00004,a0; then for ever: with the picture off, copy $7000 words from $200000.
    let copy = [0x8114, 0x8f02, 0x9300, 0x9470, 0x9500, 0x9600, 0x9710, 0x4000, 0x0080];
    let mut program = vec![0x41f9, 0x00c0, 0x0004];
    program.extend(copy.into_iter().flat_map(|word| [0x30bc, word]));
    program.push(0x60da);
    let rom = cartridge(&program);
    let settings = Settings { addon: Some(|_| Box::new(Watch(0))), ..Settings::default() };
    let mut m = Genesis::new(rom, settings, Renderer::new());
    (0..60).for_each(|_| m.run_frame());
}
