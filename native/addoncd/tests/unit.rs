// SPDX-License-Identifier: GPL-3.0-only
//! The Sega CD with programs, pictures, sounds and discs made up here. No file of Sega's is used.

use mdcd::disc::Disc;
use mdcd::{pcm::Pcm, Cd, CLOCK};
use mdengine::addon::AddOn;
use mdengine::genesis::{Genesis, Settings};
use mdengine::m68k::{Bus, M68k};
use mdengine::renderer::Renderer;
use std::any::Any;
use std::io::Cursor;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// The Sega CD by itself: the console's side through `Cd`, the other side as its processor would reach it.
struct Alone {
    cd: Cd,
    cpu: M68k,
}

impl Alone {
    fn new() -> Alone {
        Alone { cd: Cd::new(&[]), cpu: M68k::new() }
    }

    fn write(&mut self, a: u32, v: u32) {
        self.cd.unit.write16(&mut self.cpu, a, v);
    }

    fn write8(&mut self, a: u32, v: u32) {
        self.cd.unit.write8(&mut self.cpu, a, v);
    }

    fn read(&mut self, a: u32) -> u32 {
        self.cd.unit.read16(&mut self.cpu, a)
    }

    fn console(&mut self, a: u32) -> u32 {
        self.cd.read16(0, a).unwrap()
    }

    /// Writes some of the decoder's registers, from one on.
    fn decoder(&mut self, first: u32, values: &[u32]) {
        self.write8(0xff8005, first);
        for v in values {
            self.write8(0xff8007, *v);
        }
    }

    fn decoder_read(&mut self, first: u32, count: usize) -> Vec<u32> {
        self.write8(0xff8005, first);
        (0..count).map(|_| self.read(0xff8006)).collect()
    }

    /// Gives the drive a command and waits for the answer.
    fn drive(&mut self, digits: [u32; 9]) -> Vec<u32> {
        for (n, digit) in digits.into_iter().chain([!digits.iter().sum::<u32>() & 15]).enumerate() {
            self.write8(0xff8042 + n as u32, digit);
        }
        self.cd.run(CLOCK / 74);
        self.answer()
    }

    fn answer(&mut self) -> Vec<u32> {
        let digits: Vec<_> = (0..5).flat_map(|n| [self.read(0xff8038 + 2 * n) >> 8, self.read(0xff8038 + 2 * n) & 15]).collect();
        assert_eq!(digits.iter().sum::<u32>() & 15, 15, "the check digit of {digits:?}");
        digits
    }
}

#[test]
fn word_ram_passes_between_the_two_sides() {
    let mut x = Alone::new();
    let mode = |x: &mut Alone| x.console(0xa12002) & 7;
    assert_eq!(mode(&mut x), 1);
    x.cd.write16(0, 0x200000, 0x1234);
    x.cd.write8(0, 0x200002, 0x56);
    x.cd.write8(0, 0x240003, 0x78); // the memories repeat
    assert_eq!((x.read(0x080000), x.console(0x200002)), (0, 0x5678));
    // 2M mode: the console gives it away, the other side gives it back.
    x.cd.write8(0, 0xa12003, 2);
    assert_eq!((mode(&mut x), x.read(0x080000), x.console(0x200000)), (2, 0x1234, 0));
    x.write8(0xff8003, 1);
    assert_eq!((mode(&mut x), x.read(0x080000), x.console(0x200000)), (1, 0, 0x1234));
    // 1M mode: a bank each, of every other word.
    x.write8(0xff8003, 4);
    assert_eq!((mode(&mut x), x.console(0x200000), x.read(0x0c0000)), (4, 0x1234, 0x5678));
    x.cd.write8(0, 0xa12003, 0);
    assert_eq!(mode(&mut x), 6, "a cleared bit asks for the other bank");
    let seen = [0, 5, 6].map(|start| {
        x.cpu.start = start;
        x.read(0xff8002) & 7
    });
    assert_eq!(seen, [4, 4, 6], "the other side cannot answer before the console sees its own request");
    x.write8(0xff8003, 5);
    assert_eq!((mode(&mut x), x.console(0x200000), x.read(0x0c0000)), (5, 0x5678, 0x1234));
    // On the other side each dot of its bank also has an address.
    x.write(0x080002, 0x0a0b);
    x.write8(0x080001, 0xfc);
    assert_eq!((x.read(0x0c0000), x.read(0x080000)), (0x1cab, 0x010c));
    // The console sees the same bank as cells too: the second line of the first cell is a line of 256 bytes further on, the
    // second column four bytes, in each of the five pictures.
    for (cells, line, from) in [(0x220000, 0x400, 0), (0x230000, 0x200, 0x10000), (0x238000, 0x100, 0x18000), (0x23e000, 0x80, 0x1e000)] {
        x.cd.write16(0, 0x200100 + from, 0x4321);
        x.cd.write16(0, 0x200006 + from, 0x8765);
        assert_eq!((x.console(cells + 4), x.console(cells + line + 2)), (0x4321, 0x8765));
    }
    // Through the addresses of single dots: into empty dots only, and of dots that are not empty only. A plain write in the
    // same mode writes all, zeros too.
    for (mode, old, new, then) in [(1, 0x0a0b, [0x0102, 0x0304], 0x1a3b), (2, 0x5678, [0x0100, 0x0300], 0x1638)] {
        x.write8(0xff8003, 5 | mode << 3);
        x.write(0x0c0010, old);
        assert_eq!(x.read(0x0c0010), old);
        x.write(0x080020, new[0]);
        x.write(0x080022, new[1]);
        assert_eq!(x.read(0x0c0010), then);
        x.write(0x0c0010, 0x1030);
        assert_eq!(x.read(0x0c0010), 0x1030);
    }
    x.write8(0xff8003, 5);
    // What either side did last about the ownership holds when 2M mode returns.
    x.write8(0xff8003, 0);
    assert_eq!(mode(&mut x), 1);
    x.write8(0xff8003, 4);
    x.cd.write8(0, 0xa12003, 2);
    x.write8(0xff8003, 0);
    assert_eq!(mode(&mut x), 2);
    // In 2M mode too a processor's write is whole, whatever is set for the graphics chip.
    for keeps in [1, 2] {
        x.write8(0xff8003, keeps << 3);
        for v in [0x5678, 0x1030] {
            x.write(0x080020, v);
            assert_eq!(x.read(0x080020), v);
        }
    }
    // The video chip gets each word one too late.
    x.write8(0xff8003, 1);
    assert_eq!([0x200000, 0x200002, 0x200004].map(|a| x.cd.dma16(0, a).unwrap())[1..], [0x1cab, 0x5678]);
}

#[test]
fn plain_word_ram_writes_keep_the_other_byte_in_both_priority_modes() {
    // The even words at $200020 and $200024 are two words apart in 2M mode and adjacent in bank zero.
    for (bank, first, second) in [(0, 0x080020, 0x080024), (5, 0x0c0010, 0x0c0012)] {
        for (priority, old, new, after_high) in [(1, 0x0a0b, 0x1234, 0x120b), (2, 0x5678, 0x1030, 0x1078)] {
            let mut x = Alone::new();
            x.cd.write16(0, 0x200020, old);
            x.cd.write16(0, 0x200024, old);
            x.cd.write8(0, 0xa12003, 2);
            x.write8(0xff8003, bank | priority << 3);
            x.write(first, new);
            x.write8(second, new >> 8);
            assert_eq!(x.read(second), after_high);
            x.write8(second + 1, new & 0xff);
            x.write8(0xff8003, 1);
            assert_eq!((x.console(0x200020), x.console(0x200024)), (new, new));
        }
    }
}

#[test]
fn registers_of_both_sides() {
    let mut x = Alone::new();
    // Program RAM: 128 KB of it at a time for the console, and only while the processor is off the bus.
    x.cd.write16(0, 0xa12002, 0x0240);
    x.cd.write16(0, 0x020010, 0xabcd);
    assert_eq!(x.read(0x20010), 0xabcd);
    x.cd.write8(0, 0xa12001, 1);
    assert_eq!(x.console(0x020010), 0);
    x.write(0x3fe, 1);
    x.write(0x400, 1);
    assert_eq!((x.read(0x3fe), x.read(0x400)), (0, 1), "the lowest $400 bytes are protected");
    // Flags and commands: each side writes its own.
    x.cd.write16(0, 0xa1200e, 0x12ff);
    x.write(0xff800e, 0xff34);
    x.cd.write16(0, 0xa1201e, 7);
    x.write(0xff802e, 8);
    x.cd.write16(0, 0xa12020, 1);
    x.write(0xff8010, 1);
    assert_eq!([0x0e, 0x1e, 0x2e, 0x20, 0x10].map(|o| x.console(0xa12000 + o)), [0x1234, 7, 8, 0, 0]);
    assert_eq!([0x0e, 0x1e, 0x2e, 0x20, 0x10].map(|o| x.read(0xff8000 + o)), [0x1234, 7, 8, 0, 0]);
    // Each bit of the font chooses one of two colours.
    x.write(0xff804c, 0x2f);
    x.write(0xff804e, 0x8421);
    assert_eq!([0x50, 0x52, 0x54, 0x56].map(|o| x.read(0xff8000 + o)), [0x2fff, 0xf2ff, 0xff2f, 0xfff2]);
    // The timer counts from 2 to zero: three ticks of 384 cycles. The console sees the same stopwatch.
    x.write(0xff8032, 1 << 3);
    x.write(0xff8030, 2);
    x.cd.run(384 * 2);
    assert_eq!((x.cd.unit.level(), x.console(0xa1200c)), (0, 2));
    x.cd.run(384);
    assert_eq!(x.cd.unit.level(), 3);
    x.write(0xff800c, 0);
    assert_eq!(x.read(0xff800c), 0);
    // Save RAM has every other address.
    x.write(0xfe0002, 0x99);
    assert_eq!((x.cd.unit.save[1], x.read(0xfe4002)), (0x99, 0x99));
}

#[test]
fn pictures_turned_and_scaled() {
    let mut x = Alone::new();
    x.cd.write8(0, 0xa12003, 2);
    // Stamp 1: each dot's colour is its column. The map: as it is, mirrored, a quarter turn; a hole; again.
    for (n, byte) in x.cd.unit.word[0x80..0x100].iter_mut().enumerate() {
        let column = (n / 64 * 8 + n % 4 * 2) as u8;
        *byte = column << 4 | column + 1;
    }
    for (n, entry) in [1, 0x8001, 0x2001, 0, 1].into_iter().enumerate() {
        x.write(0x088000 + 2 * n as u32, entry);
    }
    let mut draw = |mode: u32, from: u32, step: u32| {
        for y in 0..16 {
            for (n, v) in [from << 3, y << 3, step, 0].into_iter().enumerate() {
                x.write(0x08c000 + y * 8 + 2 * n as u32, v);
            }
        }
        x.write(0xff8032, 1 << 1);
        // Map at $8000, picture of 80 x 16 dots at $10000, paths at $C000.
        for (o, v) in [(0x58, mode), (0x5a, 0x2000), (0x5c, 1), (0x5e, 0x4000), (0x60, 0), (0x62, 80), (0x64, 16), (0x66, 0x3000)] {
            x.write(0xff8000 + o, v);
        }
        assert_eq!((x.read(0xff8058) >> 15, x.read(0xff8064), x.cd.unit.level()), (1, 16, 0));
        x.cd.run(CLOCK / 60);
        assert_eq!((x.read(0xff8058) >> 15, x.read(0xff8064), x.cd.unit.level()), (0, 0, 1));
        x.write(0xff8032, 0);
        let word = &x.cd.unit.word;
        let dot = |dx: usize, dy: usize| word[0x10000 + (dx / 8 * 2 + dy / 8) * 32 + dy % 8 * 4 + dx % 8 / 2] >> (4 * (1 - dx % 2)) & 15;
        [0, 1, 9, 15].map(|dy| (0..80).map(|dx| dot(dx, dy)).collect::<Vec<_>>())
    };
    let plain = draw(0, 0, 0x800);
    for (dy, row) in [0u8, 1, 9, 15].into_iter().zip(&plain) {
        let up: Vec<u8> = (0..16).collect();
        let down: Vec<u8> = (0..16).rev().collect();
        assert_eq!(*row, [&up[..], &down, &[dy; 16], &[0; 16], &up].concat());
    }
    // Twice the size, and beyond the map's 256 dots: nothing, or the map again.
    let large = draw(0, 0, 0x400);
    assert!((0..80).all(|dx| large[2][dx] == plain[2][dx / 2]));
    assert!(draw(0, 256, 0x800).concat().iter().all(|dot| *dot == 0));
    assert!(draw(1, 256, 0x800) == plain);
}

#[test]
fn the_sample_player() {
    let mut pcm = Pcm::new();
    // Bank 1; then channel 0: loudest, left only, a byte a sample, looping to its second byte.
    pcm.write(7, 0x01);
    for (o, v) in [0x81, 0x02, 0xff].into_iter().enumerate() {
        pcm.write(0x1000 + o as u32, v);
    }
    pcm.write(7, 0xc0);
    for (o, v) in [255, 0x0f, 0, 8, 1, 0x10, 0x10].into_iter().enumerate() {
        pcm.write(o as u32, v);
    }
    pcm.write(8, 0xfe);
    let heard: Vec<_> = (0..4).map(|_| pcm.sample()).collect();
    assert_eq!(heard, [[119, 0], [-239, 0], [-239, 0], [-239, 0]]);
    assert_eq!((pcm.read(0x10), pcm.read(0x11)), (2, 0x10));
    pcm.write(8, 0xff);
    assert_eq!((pcm.sample(), pcm.read(0x10)), ([0, 0], 0));
    // Eight loud channels are cut off at the top.
    pcm.ram[0x1000] = 0xfe;
    for channel in 0..8 {
        pcm.write(7, 0xc0 | channel);
        for (o, v) in [255, 0xff, 0, 0, 0, 0, 0x10].into_iter().enumerate() {
            pcm.write(o as u32, v);
        }
    }
    pcm.write(8, 0);
    assert_eq!(pcm.sample(), [0x7fff; 2]);
}

/// 200 sectors of data, each filled with its number and one more, and four seconds of a steady sound.
fn disc() -> Disc {
    let sheet = "FILE \"a\" BINARY\nTRACK 01 MODE1/2048\nINDEX 01 00:00:00\nFILE \"b\" BINARY\nTRACK 02 AUDIO\nINDEX 01 00:00:00\n";
    let open = |name: &str| {
        let data = if name == "a" { (0..200).flat_map(|n| [n as u8 + 1; 2048]).collect() } else { vec![0x40; 300 * 2352] };
        Ok(Box::new(Cursor::new(data)) as Box<dyn mdcd::disc::Source>)
    };
    Disc::from_cue(sheet, open).unwrap()
}

#[test]
fn the_drive_answers_and_the_decoder_hands_on_its_sectors() {
    let mut x = Alone::new();
    x.write(0xff8036, 4);
    let new = [0, 0, 0, 0, 0, 0, 0, 0, 0, 15];
    assert_eq!(x.drive([0; 9]), new, "Sega's start-up program waits for this first answer");
    assert_eq!(x.drive([2, 0, 0, 4, 0, 0, 0, 0, 0])[..2], [11, 0], "no disc");
    x.write8(0xff8001, 0);
    assert_eq!(x.drive([0; 9]), new, "and for it again after a reset");
    assert!(mdcd::insert(&mut x.cd, Some(disc())));
    // The first and last track, the start of each, and the end: 500 sectors and two seconds are 8:50.
    assert_eq!(x.drive([2, 0, 0, 4, 0, 0, 0, 0, 0])[..6], [9, 4, 0, 1, 0, 2]);
    assert_eq!(x.drive([2, 0, 0, 5, 0, 1, 0, 0, 0])[..9], [9, 5, 0, 0, 0, 2, 8, 0, 1]);
    assert_eq!(x.drive([2, 0, 0, 5, 0, 2, 0, 0, 0])[..9], [9, 5, 0, 0, 0, 4, 5, 0, 2]);
    assert_eq!(x.drive([2, 0, 0, 3, 0, 0, 0, 0, 0])[..8], [9, 3, 0, 0, 0, 8, 5, 0]);
    // The decoder: both interrupts, data out; decode and store, from the start of its memory.
    x.write(0xff8032, 1 << 5);
    x.decoder(1, &[0x62]);
    x.decoder(8, &[0, 0, 0x84]);
    // Play from 00:02:05, the sixth sector.
    assert_eq!(x.drive([3, 0, 0, 0, 0, 2, 0, 5, 0])[..2], [2, 15], "seeking");
    let next = |x: &mut Alone| {
        (0..200).find(|_| (x.cd.unit.level() == 5) || { x.cd.run(CLOCK / 750); false }).unwrap();
        x.cd.unit.on_irq_ack(&mut x.cpu, 5);
        assert_eq!(x.cd.unit.level(), 0, "one signal each, also when nobody looks at the chip");
    };
    // It comes down four sectors ahead.
    for sector in 1..6 {
        next(&mut x);
        assert_eq!(x.answer()[0], 1);
        assert_eq!(x.decoder_read(4, 4), [0, 2, sector, 1]);
        if sector < 5 {
            x.decoder_read(15, 1);
        }
    }
    let place = x.decoder_read(8, 2);
    // 2,048 bytes behind the header go to program RAM at $8000.
    let ask = |x: &mut Alone, place: &[u32], to: u32, address: u32| {
        x.write8(0xff8004, to);
        x.write(0xff800a, address);
        let from = (place[1] << 8 | place[0]) + 4;
        x.decoder(2, &[0xff, 0x07, from & 0xff, from >> 8, 0]);
    };
    ask(&mut x, &place, 5, 0x1000);
    assert!(x.cd.unit.program[0x8000..0x8800].iter().all(|byte| *byte == 6) && x.cd.unit.program[0x8800] == 0);
    assert_eq!((x.read(0xff8004) >> 14, x.decoder_read(1, 1)[0]), (2, 0x9f));
    // Reading the last status and acknowledging the transfer clear their flags.
    x.decoder_read(15, 1);
    x.decoder(7, &[0]);
    assert_eq!((x.cd.unit.level(), x.decoder_read(1, 1)[0]), (0, 0xff));
    // The next sector goes to the console by hand, then to the sample memory and to a 1M bank.
    next(&mut x);
    let place = x.decoder_read(8, 2);
    ask(&mut x, &place, 2, 0);
    assert_eq!(x.read(0xff8008), 0x0707);
    assert!((0..1024).all(|n| x.console(0xa12004) >> 14 == if n == 1023 { 3 } else { 1 } && x.console(0xa12008) == 0x0707));
    assert_eq!(x.console(0xa12004) >> 14, 2);
    x.write8(0xff000f, 3);
    ask(&mut x, &place, 4, 0x100 >> 3);
    assert!(x.cd.unit.pcm.ram[0x3080..0x3880].iter().all(|byte| *byte == 7) && x.cd.unit.pcm.ram[0x307f] == 0);
    x.write8(0xff8003, 4);
    ask(&mut x, &place, 7, 0x20 >> 3);
    assert_eq!([0x0c001e, 0x0c0020, 0x0c081e, 0x0c0820].map(|a| x.read(a)), [0, 0x0707, 0x0707, 0]);
    // The sound track: 200 sectors on, at half the volume.
    x.write(0xff8034, 0x200 << 4);
    x.drive([3, 0, 0, 0, 0, 5, 0, 0, 0]);
    x.cd.run(CLOCK / 2);
    assert_eq!((x.answer()[0], x.read(0xff8036) >> 8), (1, 0), "not data");
    let (mut left, mut right) = (vec![0.0; 24_000], vec![0.0; 24_000]);
    x.cd.mix(&mut left, &mut right);
    let expected = 0x4040 as f32 / 32768.0 * 0.5 * 0.5;
    assert!([left[4000], right[4000]].iter().all(|v| (v - expected).abs() < 1e-3), "{}", left[4000]);
    assert_eq!(x.drive([6, 0, 0, 0, 0, 0, 0, 0, 0])[0], 4);
    // Many tracks further: it comes to rest there by itself.
    assert_eq!(x.drive([10, 0, 0, 0, 0, 1, 0, 0, 0])[0], 2);
    x.cd.run(CLOCK / 5);
    assert_eq!(x.answer()[0], 4);
}

fn put(rom: &mut [u8], at: usize, words: &[u16]) {
    for (to, word) in rom[at..].chunks_exact_mut(2).zip(words) {
        to.copy_from_slice(&word.to_be_bytes());
    }
}

/// A start-up program: it copies one for the other processor, lets it go, interrupts it once, and then counts in a
/// command word while it takes down what comes back.
fn start_up() -> Vec<u8> {
    let mut other = vec![0; 0x240];
    put(&mut other, 0, &[1, 0, 0, 0x200]);
    put(&mut other, 0x68, &[0, 0x230]);
    // tas $1000; move.w #4,$FF8032; move #$2000,sr; then move.w $FF8010,$FF8020 for ever.
    put(&mut other, 0x200, &[0x4af9, 0, 0x1000, 0x33fc, 4, 0xff, 0x8032, 0x46fc, 0x2000]);
    put(&mut other, 0x212, &[0x33f9, 0xff, 0x8010, 0xff, 0x8020, 0x60f4]);
    // The console's interrupt: addq.w #1,$FF8022; rte.
    put(&mut other, 0x230, &[0x5279, 0xff, 0x8022, 0x4e73]);

    let mut rom = vec![0; 0x20000];
    put(&mut rom, 0, &[0xff, 0xfffe, 0, 0x400]);
    // move.w #word,address for each of these.
    // The processor is let go before its program is there, but without its bus.
    let mut writes = vec![(0xa12000, 2), (0xa12000, 3)];
    let words = other.chunks_exact(2).map(|w| u16::from_be_bytes([w[0], w[1]]));
    writes.extend(words.enumerate().map(|(n, word)| (0x20000 + 2 * n as u32, word)));
    writes.extend([(0xa12000, 1), (0xa12000, 0x101)]);
    let mut at = 0x400;
    for (a, word) in writes {
        put(&mut rom, at, &[0x33fc, word, (a >> 16) as u16, a as u16]);
        at += 8;
    }
    // move.w $A10000,$FF0002; then addq.w #1,$A12010; move.w $A12020,$FF0000 for ever.
    put(&mut rom, at, &[0x33f9, 0xa1, 0, 0xff, 2, 0x5279, 0xa1, 0x2010, 0x33f9, 0xa1, 0x2020, 0xff, 0, 0x60ee]);
    rom
}

fn cd(console: &mut Genesis<Renderer>) -> &mut Cd {
    (console.board.mem.addon_mut().unwrap() as &mut dyn Any).downcast_mut().unwrap()
}

#[test]
fn both_processors_run_in_the_console() {
    let console = || Genesis::new(start_up(), Settings { addon: Some(mdcd::plugged), ..Default::default() }, Renderer::new());
    let (mut a, mut b) = (console(), console());
    (0..3).for_each(|_| a.run_frame());
    let word = |ram: &[u8], at: usize| u16::from_be_bytes([ram[at], ram[at + 1]]);
    let (sent, back) = (a.board.mem.addon_word(0xa12010).unwrap() as u16, word(&a.board.mem.ram[..], 0));
    assert!(sent > 2000 && (sent - 3..=sent).contains(&back), "sent {sent}, back {back}");
    assert_eq!(a.board.mem.addon_word(0xa12022), Some(1), "one interrupt");
    assert_eq!(word(&a.board.mem.ram[..], 2) & 0x20, 0, "the console can tell that a Sega CD is there");
    assert_eq!(cd(&mut a).unit.program[0x1000], 0x80, "tas writes on this side");
    // A saved state goes on exactly.
    assert!(b.load_state(&a.save_state()));
    for m in [&mut a, &mut b] {
        (0..3).for_each(|_| m.run_frame());
    }
    assert!(a.save_state() == b.save_state());
    // Off and on again: the disc and the save RAM stay.
    mdcd::insert(cd(&mut a), Some(disc()));
    cd(&mut a).unit.save[5] = 9;
    a.power_cycle();
    let unit = &mut cd(&mut a).unit;
    assert!(unit.drive.disc.is_some() && unit.save[5] == 9 && unit.program[0x200] == 0);
}

/// This state with one of its values replaced.
fn changed(state: &[u8], name: &str, value: &[u8]) -> Vec<u8> {
    let part = mdstate::parts(state).find(|part| part.name == name.as_bytes()).unwrap_or_else(|| panic!("no {name}"));
    let at = part.values.as_ptr() as usize - state.as_ptr() as usize;
    let mut state = state.to_vec();
    state[at..at + value.len()].copy_from_slice(value);
    state
}

const TIMES: [&str; 6] = ["now", "end", "sample_at", "turns", "cpu/cycles", "unit/time"];

/// Times that do not belong together would let the processor run for ever, and so may no state have them.
#[test]
fn a_state_with_impossible_values_is_refused() {
    let mut m = Genesis::new(start_up(), Settings { addon: Some(mdcd::plugged), ..Default::default() }, Renderer::new());
    (0..3).for_each(|_| m.run_frame());
    let state = m.save_state();
    for name in TIMES {
        for value in [i64::MIN, -1 << 50, 1 << 50, i64::MAX] {
            assert!(!m.load_state(&changed(&state, &format!("machine/addon/{name}"), &value.to_le_bytes())), "{name} {value}");
        }
    }
    assert!(m.save_state() == state, "it stays as it was");
    // What only has to be in its memory or on a disc is brought there.
    let mut far = changed(&state, "machine/addon/unit/drive/sector", &i32::MAX.to_le_bytes());
    far = changed(&far, "machine/addon/unit/graphics/regs", &[0xff; 16]);
    far = changed(&far, "machine/addon/unit/pcm/channels/0/at", &[0xff; 4]);
    assert!(m.load_state(&far));
    let unit = &cd(&mut m).unit;
    assert!(unit.drive.sector < 500_000 && unit.graphics.read(5) == 0x1ff && unit.graphics.read(6) == 0xff);
    (0..3).for_each(|_| m.run_frame());
}

fn with_a_disc() -> Genesis<Renderer> {
    let mut m = Genesis::new(start_up(), Settings { addon: Some(mdcd::plugged), ..Default::default() }, Renderer::new());
    mdcd::insert(cd(&mut m), Some(disc()));
    m
}

/// A state in which every part of the Sega CD is at work, and its processor uses them all in turn.
fn at_work() -> Vec<u8> {
    let mut m = with_a_disc();
    (0..3).for_each(|_| m.run_frame());
    let sega_cd = cd(&mut m);
    let program = &mut sega_cd.unit.program;
    for level in 1..8 {
        put(program, 0x60 + 4 * level, &[0, 0x230]);
    }
    let round: [&[u16]; 9] = [
        // Reads all registers, and the place of a channel.
        &[0x41f9, 0xff, 0x8000, 0x7033, 0x3218, 0x51c8, 0xfffc, 0x3239, 0xff, 0x0022],
        // Writes to the sample player's memory and to a channel, and to both views of word RAM.
        &[0x13c1, 0xff, 0x2001, 0x13c1, 0xff, 0x0003, 0x33c1, 8, 0, 0x33c1, 0xc, 0],
        // Begins a picture.
        &[0x33fc, 0x3000, 0xff, 0x8066],
        // Asks the decoder for data: for whom the state says, then for the sample player, word RAM and this processor.
        &[0x13fc, 6, 0xff, 0x8005, 0x13fc, 0, 0xff, 0x8007, 0x33fc, 0x0406, 0xff, 0x8004, 0x13fc, 0, 0xff, 0x8007],
        &[0x33fc, 0x0706, 0xff, 0x8004, 0x13fc, 0, 0xff, 0x8007, 0x33fc, 0x0306, 0xff, 0x8004, 0x13fc, 0, 0xff, 0x8007],
        // Writes to word RAM in 1M mode, and goes back to 2M mode.
        &[0x33fc, 4, 0xff, 0x8002, 0x33c1, 8, 0, 0x33c1, 0xc, 0, 0x33fc, 0, 0xff, 0x8002],
        // Waits.
        &[0x303c, 2000, 0x51c8, 0xfffe],
        // The next picture is a small one, of 16 x 8 dots. Again from the start.
        &[0x33fc, 16, 0xff, 0x8062, 0x33fc, 8, 0xff, 0x8064],
        &[0x4ef8, 0x300],
    ];
    put(program, 0x300, &round.concat());
    sega_cd.unit.word.fill(0x5a);
    sega_cd.unit.pcm.ram.fill(0xff);
    sega_cd.cpu.pc = 0x300;
    let done_at = (sega_cd.cpu.cycles + 500).to_le_bytes();
    let values: [(&str, &[u8]); 27] = [
        ("consoles", &[0]),
        ("ret", &[0]),
        ("request", &[1]),
        ("timer", &[2]),
        ("enabled", &[0x7e]),
        ("talks", &[1]),
        ("destination", &[3]),
        ("ready", &[1]),
        ("graphics/regs", &[0, 0, 0, 0x20, 1, 0, 0, 0x40, 0, 0, 24, 0, 8, 0, 0, 0x30]),
        ("graphics/busy", &[1]),
        ("graphics/done_at", &done_at),
        ("pcm/on", &[1]),
        ("pcm/off", &[0]),
        ("pcm/channels/0/env", &[255]),
        ("pcm/channels/0/pan", &[255]),
        ("pcm/channels/0/step", &[0, 8]),
        // It reads the last sector of data, and then the first of sound.
        ("drive/doing", &[1]),
        ("drive/wait", &[2, 0, 0, 0]),
        ("drive/then", &[1]),
        ("drive/sector", &[199, 0, 0, 0]),
        ("drive/tells", &[5]),
        ("drive/about", &[2]),
        // To play from an impossible place; not sent yet.
        ("drive/command", &[3, 255, 255, 255, 255, 255, 255, 255, 255, 255]),
        ("decoder/interface", &[0x62]),
        ("decoder/control", &[0x84, 0]),
        ("decoder/left", &[100, 0]),
        ("decoder/busy", &[1]),
    ];
    let state = m.save_state();
    values.iter().fold(state, |state, (name, value)| changed(&state, &format!("machine/addon/unit/{name}"), value))
}

/// Looks at what the console sees of the Sega CD, and plays two frames.
fn play_on(m: &mut Genesis<Renderer>) {
    for a in (0xa12000..0xa12030).step_by(2).chain([0x72, 0x020000, 0x200000, 0x220000]) {
        m.board.mem.addon_word(a);
    }
    cd(m).dma16(0, 0x200000);
    (0..2).for_each(|_| m.run_frame());
}

/// Each part of the Sega CD in turn gets values that it hardly ever holds. Not the memories, where every value is possible,
/// and not the times of the case above. One of the eight channels stands for all.
#[test]
fn a_state_with_a_wrong_value_is_refused_or_played() {
    const WORKERS: usize = 4;
    const LONGEST_TRY: Duration = Duration::from_secs(10);
    const LONGEST: Duration = Duration::from_secs(120);
    let started = Instant::now();
    let state = at_work();
    let mut m = with_a_disc();
    assert!(m.load_state(&state));
    play_on(&mut m);
    assert!(m.board.mem.addon_word(0xa12022).unwrap() > 100, "interrupts");
    let unit = &cd(&mut m).unit;
    assert!(unit.drive.sector > 200 && unit.graphics.read(5) == 16, "the drive reads, and the program comes round");

    let mut tries = Vec::new();
    for part in mdstate::parts(&state) {
        let Some(name) = std::str::from_utf8(part.name).unwrap().strip_prefix("machine/addon/") else {
            continue;
        };
        let another_channel = name.contains("/channels/") && !name.contains("/channels/0/");
        if part.values.len() > 64 || another_channel || TIMES.contains(&name) {
            continue;
        }
        let size = part.kind.size();
        let top = 1i64 << (8 * size - 1);
        let values = [0, 1, -1, top, top.wrapping_sub(1), 100_000, -100_000];
        for value in values.into_iter().take(if size < 4 { 5 } else { 7 }) {
            let bytes = value.to_le_bytes()[..size].repeat(part.values.len() / size);
            if bytes != part.values {
                tries.push((format!("machine/addon/{name}"), value, bytes));
            }
        }
    }
    let count = tries.len();
    // What each worker tries, and since when; and what went wrong.
    let trying: Mutex<[Option<(String, Instant)>; WORKERS]> = Mutex::default();
    let shared = Arc::new((state, tries, AtomicUsize::new(0), trying, Mutex::new(Vec::<String>::new())));
    let workers: [_; WORKERS] = std::array::from_fn(|n| {
        let shared = shared.clone();
        std::thread::spawn(move || {
            let (state, tries, next, trying, bad) = &*shared;
            let mut m = with_a_disc();
            while let Some((name, value, bytes)) = tries.get(next.fetch_add(1, Ordering::Relaxed)) {
                let what = format!("{name} = {value}");
                trying.lock().unwrap()[n] = Some((what.clone(), Instant::now()));
                let played = catch_unwind(AssertUnwindSafe(|| {
                    m.load_state(&changed(state, name, bytes));
                    play_on(&mut m);
                    m.load_state(state)
                }));
                if !matches!(played, Ok(true)) {
                    let how = if played.is_err() { "stops it" } else { "keeps the good state out" };
                    bad.lock().unwrap().push(format!("{what} {how}"));
                    m = with_a_disc();
                }
            }
            trying.lock().unwrap()[n] = None;
        })
    });
    // A worker that does not come back cannot be ended, so the whole case ends there.
    let mut why = None;
    while why.is_none() && workers.iter().any(|worker| !worker.is_finished()) {
        std::thread::sleep(Duration::from_millis(50));
        let now = shared.3.lock().unwrap().clone();
        let held = now.iter().flatten().find(|(_, since)| since.elapsed() > LONGEST_TRY);
        why = held.map(|(what, _)| format!("{what} does not end"));
        if why.is_none() && started.elapsed() > LONGEST {
            let begun = shared.2.load(Ordering::Relaxed).min(count);
            why = Some(format!("not done after {} seconds: {begun} of {count} values begun", LONGEST.as_secs()));
        }
    }
    shared.2.store(count, Ordering::Relaxed);
    let mut bad = shared.4.lock().unwrap().clone();
    bad.extend(why);
    assert!(bad.is_empty(), "of {count} wrong values:\n{}", bad.join("\n"));
    workers.into_iter().for_each(|worker| worker.join().unwrap());
}

/// A line interrupt asked for on line 224, the first below the picture. Chuck Rock counts its pictures with it.
#[test]
fn the_line_interrupt_below_the_picture() {
    let mut rom = vec![0; 0x20000];
    put(&mut rom, 0, &[0xff, 0xfffe, 0, 0x400]);
    put(&mut rom, 0x70, &[0xffff]);
    // The handler goes to $FF0100: addq.w #1,$FF0000; rte. Then its address, the interrupt on, after 224 lines; and wait.
    put(&mut rom, 0x400, &[0x23fc, 0x5279, 0x00ff, 0x00ff, 0x0100, 0x23fc, 0x0000, 0x4e73, 0x00ff, 0x0104]);
    put(&mut rom, 0x414, &[0x33fc, 0x0100, 0x00a1, 0x2006, 0x33fc, 0x8014, 0x00c0, 0x0004, 0x33fc, 0x8ae0, 0x00c0, 0x0004]);
    put(&mut rom, 0x42c, &[0x46fc, 0x2000, 0x60fe]);
    let mut m = Genesis::new(rom, Settings { addon: Some(mdcd::plugged), ..Default::default() }, Renderer::new());
    (0..12).for_each(|_| m.run_frame());
    assert!((10..=12).contains(&m.board.mem.ram[1]), "{} in 12 frames", m.board.mem.ram[1]);
}
