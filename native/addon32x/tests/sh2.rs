// SPDX-License-Identifier: GPL-3.0-only
//! The SH-2 against Hitachi's manuals: the cases of `sh2.txt`, and those that need more than one table line.

use md32x::sh2::{put16, Sh2};
use md32x::Mars;

const CODE: u32 = 0x0600_1000;
const HANDLER: u32 = 0x0600_4000;
const STACK: u32 = 0x0603_0000;
const VBR: u32 = 0x0600_2000;
const NOP: u32 = 0x0009;
/// bra to itself: the turn is given up.
const END: [u32; 2] = [0xaffe, NOP];

const EDGES: [u32; 18] = [
    0, 1, 2, 3, 7, 0x7f, 0x80, 0x7fff, 0x8000, 0xffff, 0x10000, 0x12345678, 0x7fffffff, 0x80000000, 0x80000001, 0x9abcdef0,
    0xfffffffe, 0xffffffff,
];

fn hex(text: &str) -> u32 {
    u32::from_str_radix(text, 16).unwrap_or_else(|_| panic!("{text}"))
}

fn load(x: &mut Mars, at: u32, code: &[u32]) {
    for (n, word) in code.iter().enumerate() {
        put16(&mut x.bus.sdram, (at as usize & 0x3ffff) + 2 * n, *word);
    }
}

fn started(code: &[u32]) -> Mars {
    let mut x = Mars::new(&[0; 0x400]);
    load(&mut x, CODE, &[code, &END].concat());
    x.cpus[0].start(CODE, STACK, VBR);
    x
}

fn run(x: &mut Mars, cycles: i32) {
    x.cpus[0].run(&mut x.bus, cycles);
    assert!(!x.cpus[0].halted);
}

/// A register or flag by its name in the cases.
fn part<'a>(cpu: &'a mut Sh2, name: &str) -> &'a mut u32 {
    match name {
        "t" => &mut cpu.t,
        "s" => &mut cpu.s,
        "q" => &mut cpu.q,
        "m" => &mut cpu.m,
        "imask" => &mut cpu.imask,
        "pr" => &mut cpu.pr,
        "gbr" => &mut cpu.gbr,
        "vbr" => &mut cpu.vbr,
        "mach" => &mut cpu.mach,
        "macl" => &mut cpu.macl,
        _ => &mut cpu.r[name.strip_prefix('r').and_then(|n| n.parse::<usize>().ok()).unwrap_or_else(|| panic!("{name}"))],
    }
}

#[test]
fn the_manuals_cases() {
    let mut count = 0;
    let mut wrong = Vec::new();
    for case in include_str!("sh2.txt").lines().filter(|l| !l.starts_with('#')) {
        let mut parts = case.split(" : ");
        let mut next = || parts.next().unwrap_or("");
        let (name, code, before, after) = (next(), next(), next(), next());
        let mut x = started(&code.split_whitespace().map(hex).collect::<Vec<_>>());
        for (what, value) in before.split_whitespace().filter_map(|w| w.split_once('=')) {
            let Mars { bus, cpus: [cpu, _], .. } = &mut x;
            match what.split_once('.') {
                Some((a, "1")) => cpu.write8(bus, hex(a), hex(value)),
                Some((a, "2")) => cpu.write16(bus, hex(a), hex(value)),
                Some((a, _)) => cpu.write32(bus, hex(a), hex(value)),
                None => *part(cpu, what) = hex(value),
            }
        }
        run(&mut x, 2000);
        for (what, value) in after.split_whitespace().filter_map(|w| w.split_once('=')) {
            let Mars { bus, cpus: [cpu, _], .. } = &mut x;
            let got = match what.split_once('.') {
                Some((a, "1")) => cpu.read8(bus, hex(a)),
                Some((a, "2")) => cpu.read16(bus, hex(a)),
                Some((a, _)) => cpu.read32(bus, hex(a)),
                None if what == "sr" => cpu.sr(),
                None => *part(cpu, what),
            };
            if got != hex(value) {
                wrong.push(format!("{name}: {what} is {got:x}, the manual says {value}"));
            }
        }
        count += 1;
    }
    assert!(wrong.is_empty(), "{} wrong, the first: {}", wrong.len(), wrong[0]);
    assert!(count > 250, "{count} cases");
}

/// Runs one instruction with R1 = a and R2 = b.
fn one<'a>(x: &'a mut Mars, op: u32, a: u32, b: u32, set: impl Fn(&mut Sh2)) -> &'a Sh2 {
    load(x, CODE, &[op]);
    x.cpus[0].start(CODE, STACK, VBR);
    (x.cpus[0].r[1], x.cpus[0].r[2]) = (a, b);
    set(&mut x.cpus[0]);
    run(x, 100);
    &x.cpus[0]
}

#[test]
fn products_and_division_steps_of_edge_values() {
    let x = &mut started(&[NOP]);
    for a in EDGES {
        for b in EDGES {
            let products = [
                (0x312d, (a as i32 as i64 * b as i32 as i64) as u64, false),
                (0x3125, a as u64 * b as u64, false),
                (0x0127, a.wrapping_mul(b) as u64, true),
                (0x212f, (a as i16 as i32 * b as i16 as i32) as u32 as u64, true),
                (0x212e, (a & 0xffff) as u64 * (b & 0xffff) as u64, true),
            ];
            for (op, product, keeps_mach) in products {
                let cpu = one(x, op, a, b, |cpu| cpu.mach = 0x5555);
                let mach = if keeps_mach { 0x5555 } else { (product >> 32) as u32 };
                assert_eq!((cpu.macl, cpu.mach), (product as u32, mach), "{op:x} {a:x} {b:x}");
            }
            let cpu = one(x, 0x2127, a, b, |_| {});
            assert_eq!((cpu.q, cpu.m, cpu.t), (a >> 31, b >> 31, a >> 31 ^ b >> 31), "div0s {a:x} {b:x}");
            for flags in 0..8 {
                let (q, m, t) = (flags >> 2, flags >> 1 & 1, flags & 1);
                let cpu = one(x, 0x3124, a, b, |cpu| (cpu.q, cpu.m, cpu.t) = (q, m, t));
                // The manual's DIV1: shift T in, subtract or add by the old Q and M, then the new Q and T.
                let shifted = ((a << 1) | t) as i64;
                let full = if q == m { shifted - b as i64 } else { shifted + b as i64 };
                let carry = !(0..=0xffff_ffff).contains(&full) as u32;
                let q = a >> 31 ^ m ^ carry;
                assert_eq!((cpu.r[1], cpu.q, cpu.t), (full as u32, q, (q == m) as u32), "div1 {a:x} {b:x} {flags}");
            }
        }
    }
}

#[test]
fn sleep_waits_until_an_interrupt() {
    let mut x = started(&[0x001b, 0xe201]);
    (0..4).for_each(|_| run(&mut x, 200));
    assert!(x.cpus[0].sleeping && x.cpus[0].r[2] == 0);
}

#[test]
fn the_free_running_timer_interrupts_above_the_mask() {
    // The timer is at $FFFFFE10, its priority at $FFFFFE60 (level 5), its vector at $FFFFFE66 ($70). The program sets
    // OCRA to $0100, then the priority, the vector and the enable bit, and the mask to 5: the interrupt is not taken.
    let mut x = started(&[0x8044, 0x6063, 0x8045, 0x6073, 0x2501, 0x6083, 0x8153, 0xe008, 0x8040, 0x490e]);
    load(&mut x, HANDLER, &[0x0302, 0x7201, 0x8441, 0xe000, 0x8041, 0x8040, 0x002b, NOP]);
    let set = [(0, 1), (4, 0xffff_fe10), (5, 0xffff_fe60), (7, 0x0500), (8, 0x70), (9, 0x50)];
    set.into_iter().for_each(|(n, v)| x.cpus[0].r[n] = v);
    let Mars { bus, cpus: [cpu, _], .. } = &mut x;
    cpu.write32(bus, VBR + 0x70 * 4, HANDLER);
    (0..40).for_each(|_| run(&mut x, 200));
    assert_eq!(x.cpus[0].r[2], 0);
    x.cpus[0].imask = 4;
    x.cpus[0].update_irq();
    (0..4).for_each(|_| run(&mut x, 200));
    let cpu = &x.cpus[0];
    assert_eq!((cpu.r[2], cpu.r[3], cpu.r[15], cpu.imask), (1, 0x50, STACK, 4));
}

#[test]
fn the_picture_interrupt_has_level_12_and_vector_70() {
    // The mask register is at $20004001, and $20004016 takes the request back.
    let mut x = started(&[0x8041, 0x490e]);
    load(&mut x, HANDLER, &[0x0302, 0x7201, 0x2501, 0x002b, NOP]);
    [(0, 8), (4, 0x2000_4000), (5, 0x2000_4016), (9, 0xc0)].into_iter().for_each(|(n, v)| x.cpus[0].r[n] = v);
    let Mars { bus, cpus: [cpu, _], .. } = &mut x;
    cpu.write32(bus, VBR + 70 * 4, HANDLER);
    run(&mut x, 200);
    x.bus.begin_vblank();
    let level = x.bus.level(0);
    x.cpus[0].set_irl(level);
    run(&mut x, 200);
    assert_eq!((level, x.cpus[0].r[2]), (12, 0));
    x.cpus[0].imask = 11;
    x.cpus[0].update_irq();
    (0..2).for_each(|_| run(&mut x, 400));
    let cpu = &x.cpus[0];
    assert_eq!((cpu.r[2], cpu.r[3], cpu.r[15], cpu.imask), (1, 0xc0, STACK, 11));
}

/// Sets channel 0 of the DMA going by itself: words of 32 bits, both addresses fixed.
fn copy(x: &mut Mars, target: u32, count: u32) {
    let Mars { bus, cpus: [cpu, _], .. } = x;
    cpu.write32(bus, 0x0600_2000, 1);
    for (a, v) in [(0x80, 0x0600_2000), (0x84, target), (0x88, count), (0x8c, 0x0a01), (0xb0, 1)] {
        cpu.write32(bus, 0xffff_ff00 | a, v);
    }
}

#[test]
fn a_copy_into_the_registers_of_the_dma_ends() {
    let mut x = started(&[]);
    copy(&mut x, 0xffff_ffb0, 5);
    assert_eq!([0x188, 0x18c].map(|o| x.cpus[0].chip_read32(o)), [0, 0x0a03]);
}

#[test]
fn a_copy_without_end_leaves_time_for_the_rest() {
    let mut x = started(&[]);
    copy(&mut x, 0x0600_2004, 0);
    assert_eq!(x.cpus[0].chip_read32(0x188), 0x100_0000 - 0x1_0000);
    run(&mut x, 183);
    assert_eq!(x.cpus[0].chip_read32(0x188), 0x100_0000 - 0x1_0080);
}

#[test]
fn an_interrupt_waits_for_the_instruction_after_a_change_of_the_mask() {
    // ldc r9,sr; mov #5,r2. The handler notes r2 and stays.
    let mut x = started(&[0x490e, 0xe205]);
    load(&mut x, HANDLER, &[0x6323, 0xaffe, NOP]);
    x.cpus[0].r[9] = 0;
    let Mars { bus, cpus: [cpu, _], .. } = &mut x;
    cpu.write32(bus, VBR + 70 * 4, HANDLER);
    cpu.set_irl(12);
    // Also when a turn ends between them.
    let mut y = started(&[0x490e, 0xe205]);
    y.bus.sdram.copy_from_slice(&x.bus.sdram[..]);
    y.cpus[0].r[9] = 0;
    y.cpus[0].set_irl(12);
    run(&mut x, 400);
    (0..400).for_each(|_| run(&mut y, 1));
    assert_eq!((x.cpus[0].r[3], y.cpus[0].r[3]), (5, 5));
}
