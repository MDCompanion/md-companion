// SPDX-License-Identifier: GPL-3.0-only
//! The whole console: the cartridge's ROM and saves, 64 KB of work RAM, the I/O chip, the VDP, and the Z80 with both
//! sound chips behind the bus request and reset lines. Sources are named in `vdp` and `timing`.

use crate::addon::AddOn;
use crate::cartridge::{header_saves, Region, SaveMemory, Saves};
use crate::eeprom::{SerialEeprom, EEPROM_SIZE};
use crate::game::{Game, Watches};
use crate::iochip::IoChip;
use crate::m68k::{Bus, M68k};
use crate::patch::{Patch, Refused};
use crate::sound::{FAR, BusDmaInfo, SoundBoard};
use crate::state::{Keep, Stream};
use crate::timing::{
    interrupt_wait, status_read_offset, POWER_ON_MCLK, REFRESH_PERIOD_68K, REFRESH_PERIOD_MCLK, REFRESH_STALL_68K,
    MCLK_PER_68K as MCLK_PER_CPU_CYCLE, MCLK_PER_LINE,
};
use crate::vdp::{Vdp, VdpHost};
use alloc::boxed::Box;
use alloc::vec;
use alloc::vec::Vec;

/// From the start of a line, where the line counter changes, to where its picture begins: the end of the horizontal blanking.
const PICTURE_OFFSET: i64 = 872;
/// When the 68000 starts at power-on, counted from the first active line.
const BOOT_OFFSET_MCLK: i64 = 224 * MCLK_PER_LINE + POWER_ON_MCLK;
/// A serial EEPROM is mapped from here to the end of the cartridge area.
const EEPROM_START: u32 = 0x200000;
const NO_SAVE: SaveMemory = SaveMemory { start: u32::MAX, end: 0, lane: 0 };
/// How far above each stack pointer `inside` looks for a return address into a patch, in bytes.
const PATCH_STACK_LOOK: u32 = 128;

/// What a cartridge needs of the console. The default is what its header says, on the overseas console with
/// 3-button pads.
#[derive(Clone, Copy, Default)]
pub struct Settings {
    pub region: Region,
    pub six_button: bool,
    /// None: as the ROM's header says.
    pub saves: Option<Saves>,
    /// Puts the cartridge into an add-on, for one that needs it.
    pub addon: Option<fn(rom: &[u8]) -> Box<dyn AddOn>>,
}

/// The cartridge and the work RAM, which more than one chip reads.
pub struct Mem {
    rom: Vec<u8>,
    /// A ROM whose size is a power of two is mirrored throughout the cartridge area. Past the end of any other, reads
    /// give $FF.
    rom_mask: u32,
    pub ram: Box<[u8; 0x10000]>,
    /// The contents of the save RAM or EEPROM; empty when the cartridge has none.
    pub battery: Vec<u8>,
    /// An empty range when the cartridge has no save RAM.
    save: SaveMemory,
    eeprom: Option<SerialEeprom>,
    /// First and last address where save RAM is mapped now; an empty range while it is switched out.
    win_start: u32,
    win_end: u32,
    /// Ten bytes (the longest instruction) read from any address below this are plain ROM: inside `rom` and clear of
    /// save RAM.
    plain: u32,
    /// The Z80 has written to work RAM: an idle loop must be checked again.
    pub z80_wrote: bool,
    addon: Option<Box<dyn AddOn>>,
}

impl Mem {
    fn new(rom: Vec<u8>, settings: &Settings) -> Self {
        let (save, eeprom, size) = match settings.saves.unwrap_or_else(|| header_saves(&rom)) {
            Saves::Memory(save) => (save, None, save.size()),
            Saves::Eeprom(lines) => (NO_SAVE, Some(SerialEeprom::new(lines)), EEPROM_SIZE),
            Saves::None => (NO_SAVE, None, 0),
        };
        let mut mem = Mem {
            addon: settings.addon.map(|plugged| plugged(&rom)),
            rom_mask: if rom.len().is_power_of_two() { rom.len() as u32 - 1 } else { u32::MAX },
            rom,
            ram: vec![0; 0x10000].try_into().unwrap(),
            battery: vec![0xff; size],
            save,
            eeprom,
            win_start: u32::MAX,
            win_end: 0,
            plain: 0,
            z80_wrote: false,
        };
        if let Some(battery) = mem.addon.as_ref().map(|addon| addon.battery().to_vec()).filter(|battery| !battery.is_empty()) {
            (mem.battery, mem.save, mem.eeprom) = (battery, NO_SAVE, None);
        }
        if !mem.has_switch() && mem.save.start <= mem.save.end {
            // Whole words: the cartridge has no A0 line.
            mem.win_start = save.start & !1;
            mem.win_end = save.end | 1;
        }
        if let Some(addon) = &mut mem.addon {
            addon.set_pal(settings.region.pal());
        }
        mem.update_plain();
        mem
    }

    /// Must be called after any change of the window.
    fn update_plain(&mut self) {
        let other = if self.eeprom.is_some() { EEPROM_START } else { self.win_start };
        self.plain = other.min(self.rom.len().min(0x400000) as u32).saturating_sub(9);
        if self.addon.is_some() {
            self.plain = 0; // it may move the cartridge
        }
    }

    pub fn addon(&self) -> Option<&dyn AddOn> {
        self.addon.as_deref()
    }

    pub fn addon_mut(&mut self) -> Option<&mut dyn AddOn> {
        self.addon.as_deref_mut()
    }

    /// A word on the bus that the add-on answers, as it is between two frames.
    pub fn addon_word(&mut self, a: u32) -> Option<u32> {
        self.addon_read16(0, a).map(|(w, _)| w)
    }

    /// The word at `a` if the add-on answers there, and whether it can change by itself.
    #[inline]
    fn addon_read16(&mut self, now: i64, a: u32) -> Option<(u32, bool)> {
        if a >= 0xe00000 {
            return None;
        }
        if let Some(at) = self.moved_save(a) {
            return Some((self.cart8(at) << 8 | self.cart8(at + 1), true));
        }
        let addon = self.addon.as_mut()?;
        let fixed = addon.rom16(a).map(|w| (w, false));
        fixed.or_else(|| Some((addon.read16(now, a)?, true)))
    }

    /// The place in the cartridge if `a` is its save memory, moved by the add-on.
    #[inline]
    fn moved_save(&self, a: u32) -> Option<u32> {
        if self.win_start == u32::MAX {
            return None;
        }
        self.addon()?.cartridge(a).filter(|at| self.in_window(*at))
    }

    /// The same for the Z80, a byte at a time.
    #[inline]
    pub(crate) fn addon_read8(&mut self, now: i64, a: u32) -> Option<u32> {
        let (w, _) = self.addon_read16(now, a & !1)?;
        Some(w >> (8 * (!a & 1)) & 0xff)
    }

    #[inline]
    pub(crate) fn addon_write8(&mut self, now: i64, a: u32, v: u32) -> bool {
        a < 0xe00000 && self.addon.as_mut().is_some_and(|addon| addon.write8(now, a, v))
    }

    /// What an access to no chip reads: the word at the program counter.
    fn open_bus(&self, pc: u32) -> u32 {
        if pc >= 0xe00000 {
            return self.ram_word(pc);
        }
        let moved = self.addon.as_ref().filter(|_| pc >= 0x400000).and_then(|addon| addon.rom16(pc));
        moved.unwrap_or_else(|| self.rom_word(pc))
    }

    pub fn rom(&self) -> &[u8] {
        &self.rom
    }

    /// Takes the ROM and the saves out, for another console.
    fn unplug(&mut self) -> (Vec<u8>, Vec<u8>) {
        self.plain = 0;
        (core::mem::take(&mut self.rom), core::mem::take(&mut self.battery))
    }

    /// SAFETY: `a` is below `plain` or up to 8 bytes after an address that is, and N is 1, 2 or, at an
    /// address below `plain`, 4. Only `new` and `unplug` change the length of `rom`, and both set `plain`.
    #[inline(always)]
    unsafe fn plain_rom<const N: usize>(&self, a: u32) -> [u8; N] {
        debug_assert!(a as usize + N <= self.rom.len());
        *(self.rom.as_ptr().add(a as usize) as *const [u8; N])
    }

    /// The word of work RAM at an even address.
    #[inline(always)]
    fn ram16(&mut self, a: u32) -> &mut [u8; 2] {
        let at = (a & 0xfffe) as usize;
        (&mut self.ram[at..at + 2]).try_into().unwrap()
    }

    /// The long word at `a`. None outside work RAM, or when it runs past the end of it.
    #[inline(always)]
    fn ram32(&mut self, a: u32) -> Option<&mut [u8; 4]> {
        if a < 0xe00000 {
            return None;
        }
        let at = (a & 0xffff) as usize;
        self.ram.get_mut(at..at + 4)?.try_into().ok()
    }

    /// The cartridge has a mapper register at $A130F1 when its ROM covers the addresses of its save RAM: bit 0 maps
    /// save RAM in place of the ROM there, bit 1 write-protects it.
    fn has_switch(&self) -> bool {
        self.rom.len() > self.save.start as usize && self.save.start <= self.save.end
    }

    fn set_window(&mut self, on: bool) {
        (self.win_start, self.win_end) =
            if on { (self.save.start & !0xffff, self.save.end | 0xffff) } else { (u32::MAX, 0) };
        self.update_plain();
    }

    #[inline]
    pub fn in_window(&self, a: u32) -> bool {
        a >= self.win_start && a <= self.win_end
    }

    #[inline]
    pub fn rom_word(&self, a: u32) -> u32 {
        let at = (a & self.rom_mask) as usize;
        match self.rom.get(at..at + 2) {
            Some(w) => (w[0] as u32) << 8 | w[1] as u32,
            None => 0xffff,
        }
    }

    #[inline]
    pub fn ram_word(&self, a: u32) -> u32 {
        (self.ram[(a & 0xffff) as usize] as u32) << 8 | self.ram[((a + 1) & 0xffff) as usize] as u32
    }

    /// One byte of the cartridge as the bus sees it: the ROM, or save RAM where it is switched in.
    #[inline]
    pub fn cart8(&self, a: u32) -> u32 {
        if self.in_window(a) {
            return self.save_read(a);
        }
        self.rom.get((a & self.rom_mask) as usize).map_or(0xff, |b| *b as u32)
    }

    fn save_index(&self, a: u32) -> Option<usize> {
        let s = &self.save;
        if a < s.start || a > s.end || (s.lane != 0 && a & 1 != s.lane & 1) {
            return None;
        }
        Some(((a - s.start) >> (s.lane != 0) as u32) as usize)
    }

    /// Byte lanes the RAM is not wired to read $FF.
    fn save_read(&self, a: u32) -> u32 {
        self.save_index(a).map_or(0xff, |i| self.battery[i] as u32)
    }

    /// A word for the VDP's DMA, whose source is the cartridge or work RAM.
    #[inline]
    fn word(&self, a: u32) -> Option<u32> {
        if a >= 0xe00000 {
            Some(self.ram_word(a))
        } else if a < 0x400000 {
            Some(if self.in_window(a) { self.cart8(a) << 8 | self.cart8(a + 1) } else { self.rom_word(a) })
        } else {
            None
        }
    }
}

/// The console's time in master clocks: `cpu.cycles * 7 + adjust`. A wait for the VDP need not be a whole number of
/// 68000 cycles; `adjust` takes the fraction.
struct Clock {
    adjust: i64,
    frame_start: i64,
    /// Clock within the frame at the start of the current instruction, plus waits imposed during it. `at` computes it
    /// on demand.
    bus_now: i64,
    /// The `start` of the instruction for which `bus_now` was computed.
    known: i64,
    /// Wait cycles imposed on the 68000, for `Genesis::cpu_speed`.
    waited: i64,
}

impl Clock {
    #[inline]
    fn now(&self, cpu: &M68k) -> i64 {
        cpu.cycles * MCLK_PER_CPU_CYCLE + self.adjust
    }

    /// The first count of processor cycles that is not before `mclk`.
    #[inline]
    fn cycles_at(&self, mclk: i64) -> i64 {
        (mclk - self.adjust + MCLK_PER_CPU_CYCLE - 1).div_euclid(MCLK_PER_CPU_CYCLE)
    }

    /// `bus_now` for the current instruction, or the last one.
    #[inline]
    fn at(&mut self, cpu: &M68k) -> &mut i64 {
        if self.known != cpu.start {
            self.known = cpu.start;
            self.bus_now = cpu.start * MCLK_PER_CPU_CYCLE + self.adjust - self.frame_start;
        }
        &mut self.bus_now
    }
}

/// Everything on the 68000's bus.
pub struct Board {
    pub mem: Mem,
    pub vdp: Vdp,
    pub sound: SoundBoard,
    pub io: IoChip,
    clock: Clock,
    /// The current instruction has written to a video port, so it takes no refresh stall.
    vdp_written: bool,
    z_requested: bool,
    z_reset: bool,
    save_protected: bool,
    battery_dirty: bool,
    /// Not 0 once work RAM changed, another address was written, or anything but ROM and work RAM was read.
    effects: u32,
    /// Cycles per opcode, 0 while unknown: see `instruction_cost`.
    cost_cache: Box<[u16; 0x10000]>,
    pub watches: Watches,
}

/// What the VDP needs of the rest of the console.
struct Host<'a> {
    cpu: &'a mut M68k,
    mem: &'a mut Mem,
    sound: &'a mut SoundBoard,
    clock: &'a mut Clock,
}

impl VdpHost for Host<'_> {
    #[inline]
    fn dma_read16(&mut self, addr: u32) -> u32 {
        // DMA from the chips' own registers reads open bus.
        let a = addr & 0xffffff;
        if self.mem.addon.is_some() {
            let now = *self.clock.at(self.cpu);
            let addon = self.mem.addon.as_mut().filter(|_| a < 0xe00000);
            if let Some(w) = addon.and_then(|addon| addon.dma16(now, a)) {
                return w;
            }
        }
        self.mem.word(a).unwrap_or_else(|| self.open_bus())
    }

    fn cpu_mclk(&mut self) -> i64 {
        *self.clock.at(self.cpu)
    }

    fn set_cpu_mclk(&mut self, mclk: i64) {
        // Between instructions the 68000's clock is simply set; inside one, the instruction's own time is still to be
        // added.
        self.clock.at(self.cpu);
        if !self.cpu.mid_instruction {
            self.clock.bus_now = self.clock.now(self.cpu) - self.clock.frame_start;
        }
        let delta = mclk - self.clock.bus_now;
        let cycles = delta.div_euclid(MCLK_PER_CPU_CYCLE);
        self.cpu.cycles += cycles;
        self.clock.waited += cycles;
        self.clock.adjust += delta.rem_euclid(MCLK_PER_CPU_CYCLE);
        self.clock.bus_now = mclk;
        self.cpu.pause();
    }

    fn set_irq(&mut self, level: u32, delayed: bool) {
        // A level enabled by a write to a video register lets one more instruction run first.
        if delayed && level > self.cpu.irq_level {
            self.cpu.irq_inhibit = true;
        }
        self.cpu.irq_level = level;
        self.cpu.pause();
    }

    fn open_bus(&mut self) -> u32 {
        self.mem.open_bus(self.cpu.pc & 0xffffff)
    }

    fn bus_dma_chunk(&mut self, end: i64, finished: bool) {
        self.sound.dma_progress(self.clock.frame_start + end, finished);
    }
}

/// Borrows the parts of the board that the VDP calls back into.
macro_rules! host {
    ($board:expr, $cpu:expr) => {
        Host { cpu: $cpu, mem: &mut $board.mem, sound: &mut $board.sound, clock: &mut $board.clock }
    };
}

/// The bus of the scratch processor in `instruction_cost`: the words of one instruction, zero elsewhere.
struct ProbeBus {
    at: u32,
    words: [u32; 5],
}

impl Bus for ProbeBus {
    fn read8(&mut self, _cpu: &mut M68k, _a: u32) -> u32 {
        0
    }
    fn read16(&mut self, _cpu: &mut M68k, a: u32) -> u32 {
        self.words.get((a.wrapping_sub(self.at) / 2) as usize).copied().unwrap_or(0)
    }
    fn write8(&mut self, _cpu: &mut M68k, _a: u32, _v: u32) {}
    fn write16(&mut self, _cpu: &mut M68k, _a: u32, _v: u32) {}
}

impl Board {
    fn open_bus(&self, cpu: &M68k) -> u32 {
        self.mem.open_bus(cpu.pc & 0xffffff)
    }

    /// Reads for `read16_other` and `read8_other` where an add-on is present.
    #[inline(never)]
    fn addon_read16(&mut self, cpu: &M68k, a: u32) -> Option<u32> {
        let now = *self.clock.at(cpu);
        let (w, changes) = self.mem.addon_read16(now, a)?;
        self.effects |= changes as u32;
        Some(w)
    }

    /// Cycles of the instruction now executing, found by running it once on a scratch 68000 and cached by opcode.
    /// Used only for instructions that read the VDP status, whose time does not depend on data.
    fn instruction_cost(&mut self, cpu: &M68k) -> i64 {
        let slot = (cpu.opcode & 0xffff) as usize;
        if self.cost_cache[slot] == 0 {
            let mut probe = M68k::new();
            probe.r = cpu.r;
            probe.pc = cpu.opcode_pc;
            let at = cpu.opcode_pc & 0xffffff;
            let word = |i| {
                let a = at + 2 * i as u32;
                self.mem.word(a).or_else(|| self.mem.addon()?.rom16(a)).unwrap_or(0)
            };
            probe.step(&mut ProbeBus { at, words: core::array::from_fn(word) });
            self.cost_cache[slot] = probe.cycles as u16;
        }
        self.cost_cache[slot] as i64
    }

    fn vdp_read16(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        match a & 0x1c {
            0x00 => self.vdp.read_data(),
            0x04 => {
                // The read latches the status just before the instruction's last prefetch.
                self.vdp.status_read_delay = status_read_offset(self.instruction_cost(cpu) * MCLK_PER_CPU_CYCLE);
                self.vdp.read_status(&mut host!(self, cpu)) as u32
            }
            0x08 | 0x0c => self.vdp.read_hv(&mut host!(self, cpu)) as u32,
            _ => self.open_bus(cpu),
        }
    }

    fn vdp_write16(&mut self, cpu: &mut M68k, a: u32, v: u32) {
        self.vdp_written = true;
        cpu.pause();
        match a & 0x1c {
            0x00 => self.vdp.write_data(&mut host!(self, cpu), v),
            0x04 => self.vdp.write_control(&mut host!(self, cpu), v),
            0x10 | 0x14 => self.psg_write(cpu, v & 0xff),
            _ => {}
        }
    }

    fn save_write(&mut self, a: u32, v: u32) {
        if self.save_protected {
            return;
        }
        if let Some(i) = self.mem.save_index(a) {
            self.mem.battery[i] = v as u8;
            self.battery_dirty = true;
        }
    }

    fn eeprom_write(&mut self, v: u32) {
        if let Some(chip) = &mut self.mem.eeprom {
            self.battery_dirty |= chip.shift(v, &mut self.mem.battery);
        }
    }

    fn set_save_switch(&mut self, bits: u32) {
        self.save_protected = bits & 2 != 0;
        self.mem.set_window(bits & 1 != 0);
    }

    // The Z80's side of the bus. Changing a control line first brings the sound board up to the 68000's time, so that
    // the Z80 sees the two lines and its RAM change in order.

    /// Tells the sound board of a 68000-bus DMA in progress. Must be called before the Z80 runs.
    fn tell_dma(&mut self) {
        let start = self.clock.frame_start;
        self.sound.inner.bus_dma =
            self.vdp.bus_dma().map(|(end, remaining)| BusDmaInfo { end: start + end, remaining });
    }

    fn sound_time(&mut self, cpu: &M68k) -> i64 {
        self.clock.frame_start + *self.clock.at(cpu)
    }

    /// Charges the 68000 for the Z80's bus accesses since the last call, always in whole cycles. `in_instruction`:
    /// the current instruction's own time is still to be added.
    fn charge_stolen(&mut self, cpu: &mut M68k, in_instruction: bool) {
        let stolen = core::mem::take(&mut self.sound.inner.stolen_mclk);
        cpu.cycles += stolen / MCLK_PER_CPU_CYCLE;
        self.clock.waited += stolen / MCLK_PER_CPU_CYCLE;
        if in_instruction {
            *self.clock.at(cpu) += stolen;
        }
    }

    fn sync_sound(&mut self, cpu: &mut M68k, t: i64) {
        self.tell_dma();
        self.sound.sync_to(t, &mut self.mem);
        self.charge_stolen(cpu, false);
    }

    fn psg_write(&mut self, cpu: &mut M68k, v: u32) {
        self.vdp_written = true; // the PSG's port is one of the VDP's
        cpu.pause();
        let time = self.sound_time(cpu);
        self.sound.psg_write(time, v as i32);
    }

    fn granted(&self) -> bool {
        self.z_requested && !self.z_reset
    }

    fn z_bus_req(&mut self, cpu: &mut M68k, on: bool) {
        self.tell_dma();
        let time = self.sound_time(cpu);
        self.sound.set_bus_request(time, on, &mut self.mem);
        self.charge_stolen(cpu, true);
        self.z_requested = on;
    }

    fn z_reset(&mut self, cpu: &mut M68k, released: bool) {
        self.tell_dma();
        let time = self.sound_time(cpu);
        self.sound.set_reset(time, released, &mut self.mem);
        self.charge_stolen(cpu, true);
        self.z_reset = !released;
    }

    /// One wait state for an access to the Z80's side of the bus.
    fn z_latency(&mut self, cpu: &mut M68k) {
        cpu.cycles += 1;
        self.clock.waited += 1;
        *self.clock.at(cpu) += MCLK_PER_CPU_CYCLE;
    }

    fn z_read(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        if !self.granted() {
            return self.open_bus(cpu) >> 8;
        }
        self.z_latency(cpu);
        let z = a & 0x7fff;
        if z < 0x4000 {
            self.sound.z80.ram[(z & 0x1fff) as usize] as u32
        } else {
            let time = self.sound_time(cpu);
            self.sound.bus_read(time, z as i32, &mut self.mem) as u32
        }
    }

    fn z_write(&mut self, cpu: &mut M68k, a: u32, v: u32) {
        if !self.granted() {
            return;
        }
        self.z_latency(cpu);
        let z = a & 0x7fff;
        if z < 0x4000 {
            self.sound.z80.ram[(z & 0x1fff) as usize] = v as u8;
        } else {
            let time = self.sound_time(cpu);
            self.sound.bus_write(time, z as i32, v as i32, &mut self.mem);
        }
    }

    /// Reads outside the cartridge and work RAM.
    #[inline(never)]
    fn read16_chips(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        self.effects = 1;
        match a >> 16 {
            0xc0..=0xdf => self.vdp_read16(cpu, a),
            0xa0 => self.z_read(cpu, a) << 8 | self.z_read(cpu, a),
            0xa1 if a & 0xffe0 == 0 => self.io.read(a >> 1, self.clock.now(cpu)) * 0x101,
            0xa1 if a & 0xff00 == 0x1100 => (self.open_bus(cpu) & 0xfeff) | (!self.granted() as u32) << 8,
            _ => self.open_bus(cpu),
        }
    }

    #[inline(never)]
    fn read8_chips(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        self.effects = 1;
        let w = match a >> 16 {
            0xc0..=0xdf => self.vdp_read16(cpu, a & !1),
            0xa0 => return self.z_read(cpu, a),
            0xa1 if a & 0xffe0 == 0 => return self.io.read(a >> 1, self.clock.now(cpu)),
            0xa1 if a & 0xff01 == 0x1100 => return ((self.open_bus(cpu) >> 8) & 0xfe) | !self.granted() as u32,
            _ => self.open_bus(cpu),
        };
        if a & 1 != 0 {
            w & 0xff
        } else {
            w >> 8
        }
    }

    #[inline(never)]
    fn write16_chips(&mut self, cpu: &mut M68k, a: u32, v: u32) {
        if let Some(at) = self.mem.moved_save(a) {
            self.save_write(at, v >> 8);
            self.save_write(at + 1, v & 0xff);
            return;
        }
        if let Some(addon) = &mut self.mem.addon {
            if addon.write16(*self.clock.at(cpu), a, v) {
                return;
            }
        }
        match a >> 16 {
            0xc0..=0xdf => self.vdp_write16(cpu, a, v),
            0xa0 => self.z_write(cpu, a, v >> 8),
            0xa1 if a & 0xffe0 == 0 => self.io.write(a >> 1, v & 0xff, self.clock.now(cpu)),
            0xa1 if a & 0xff00 == 0x1100 => self.z_bus_req(cpu, v & 0x100 != 0),
            0xa1 if a & 0xff00 == 0x1200 => self.z_reset(cpu, v & 0x100 != 0),
            0xa1 if a | 1 == 0xa130f1 && self.mem.has_switch() => self.set_save_switch(v & 3),
            0x20..=0x3f if self.mem.eeprom.is_some() => self.eeprom_write(v & 0xff),
            0x00..=0x3f if self.mem.in_window(a) => {
                self.save_write(a, v >> 8);
                self.save_write(a + 1, v & 0xff);
            }
            _ => {}
        }
    }

    #[inline(never)]
    fn write8_chips(&mut self, cpu: &mut M68k, a: u32, v: u32) {
        if let Some(at) = self.mem.moved_save(a) {
            return self.save_write(at, v);
        }
        if let Some(addon) = &mut self.mem.addon {
            if addon.write8(*self.clock.at(cpu), a, v) {
                return;
            }
        }
        match a >> 16 {
            0xc0..=0xdf if a & 0x1f >= 0x10 => self.psg_write(cpu, v),
            0xc0..=0xdf => self.vdp_write16(cpu, a & !1, v << 8 | v),
            0xa0 => self.z_write(cpu, a, v),
            0xa1 if a & 0xffe0 == 0 => {
                if a & 1 != 0 {
                    self.io.write(a >> 1, v, self.clock.now(cpu))
                }
            }
            0xa1 if a & 0xff01 == 0x1100 => self.z_bus_req(cpu, v & 1 != 0),
            0xa1 if a & 0xff01 == 0x1200 => self.z_reset(cpu, v & 1 != 0),
            0xa1 if a == 0xa130f1 && self.mem.has_switch() => self.set_save_switch(v & 3),
            0x20..=0x3f if self.mem.eeprom.is_some() => {
                if a & 1 != 0 {
                    self.eeprom_write(v)
                }
            }
            0x00..=0x3f if self.mem.in_window(a) => self.save_write(a, v),
            _ => {}
        }
    }
}

// The accesses that `Bus` below does not handle inline.
impl Board {
    /// Reads of the cartridge outside plain ROM.
    #[inline(never)]
    fn read16_cartridge(&mut self, a: u32) -> u32 {
        if let (Some(chip), EEPROM_START..) = (&self.mem.eeprom, a) {
            self.effects = 1;
            return chip.output();
        }
        if self.mem.in_window(a) {
            self.effects = 1;
            return self.mem.cart8(a) << 8 | self.mem.cart8(a + 1);
        }
        self.mem.rom_word(a)
    }

    #[inline(never)]
    fn read16_other(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        if a >= 0xe00000 {
            return self.mem.ram_word(a);
        }
        if self.mem.addon.is_some() {
            if let Some(w) = self.addon_read16(cpu, a) {
                return w;
            }
        }
        if a < 0x400000 {
            self.read16_cartridge(a)
        } else {
            self.read16_chips(cpu, a)
        }
    }

    #[inline(never)]
    fn read8_other(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        if self.mem.addon.is_some() {
            if let Some(w) = self.addon_read16(cpu, a & !1) {
                return w >> (8 * (!a & 1)) & 0xff;
            }
        }
        if a >= 0x400000 {
            return self.read8_chips(cpu, a);
        }
        if self.mem.eeprom.is_some() && a >= EEPROM_START {
            return self.read16_cartridge(a & !1) >> (8 * (!a & 1)) & 0xff;
        }
        if self.mem.in_window(a) {
            self.effects = 1;
        }
        self.mem.cart8(a)
    }

    #[inline(never)]
    fn read32_words(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        let hi = self.read16(cpu, a);
        hi << 16 | self.read16(cpu, (a + 2) & 0xffffff)
    }

    #[inline(never)]
    fn write32_words(&mut self, cpu: &mut M68k, a: u32, v: u32) {
        self.write16(cpu, a, v >> 16);
        self.write16(cpu, (a + 2) & 0xffffff, v & 0xffff);
    }
}

impl Bus for Board {
    #[inline(always)]
    fn fetch16(&mut self, cpu: &mut M68k, pc: u32) -> u32 {
        if pc < self.mem.plain {
            // SAFETY: just checked.
            return u16::from_be_bytes(unsafe { self.mem.plain_rom(pc) }) as u32;
        }
        self.read16_other(cpu, pc & 0xffffff)
    }

    #[inline(always)]
    fn read16(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        if a >= 0xe00000 {
            return u16::from_be_bytes(*self.mem.ram16(a)) as u32;
        }
        if a < self.mem.plain {
            // SAFETY: just checked.
            return u16::from_be_bytes(unsafe { self.mem.plain_rom(a) }) as u32;
        }
        self.read16_other(cpu, a)
    }

    #[inline(always)]
    fn read32(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        if let Some(long) = self.mem.ram32(a) {
            return u32::from_be_bytes(*long);
        }
        if a < self.mem.plain {
            // SAFETY: just checked.
            return u32::from_be_bytes(unsafe { self.mem.plain_rom(a) });
        }
        self.read32_words(cpu, a)
    }

    #[inline(always)]
    fn read8(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        if a >= 0xe00000 {
            return self.mem.ram[(a & 0xffff) as usize] as u32;
        }
        if a < self.mem.plain {
            // SAFETY: just checked.
            return unsafe { self.mem.plain_rom::<1>(a) }[0] as u32;
        }
        self.read8_other(cpu, a)
    }

    #[inline(always)]
    fn write16(&mut self, cpu: &mut M68k, a: u32, v: u32) {
        self.effects = 1;
        if a >= 0xe00000 {
            *self.mem.ram16(a) = (v as u16).to_be_bytes();
            return;
        }
        self.write16_chips(cpu, a, v);
    }

    #[inline(always)]
    fn write32(&mut self, cpu: &mut M68k, a: u32, v: u32) {
        if let Some(long) = self.mem.ram32(a) {
            // Writing the same value again does not count as a change: an idle loop's call pushes the same return
            // address each time.
            if *long != v.to_be_bytes() {
                *long = v.to_be_bytes();
                self.effects = 1;
            }
            return;
        }
        self.write32_words(cpu, a, v);
    }

    #[inline(always)]
    fn write8(&mut self, cpu: &mut M68k, a: u32, v: u32) {
        self.effects = 1;
        if a >= 0xe00000 {
            self.mem.ram[(a & 0xffff) as usize] = v as u8;
            return;
        }
        self.write8_chips(cpu, a, v);
    }

    fn on_irq_ack(&mut self, cpu: &mut M68k, _level: u32) {
        self.effects = 1;
        self.vdp.irq_ack(&mut host!(self, cpu));
        // Accepted inside an instruction that lowered the mask: timed from that instruction's start.
        let at =
            if cpu.mid_instruction { self.sound_time(cpu) } else { self.clock.now(cpu) };
        cpu.cycles += interrupt_wait(at.div_euclid(MCLK_PER_CPU_CYCLE));
    }
}

/// The board for an instruction that begins in plain ROM: its further words need no address check.
#[repr(transparent)]
struct InRom(Board);

impl InRom {
    /// SAFETY: only for executing one instruction at an address below `Mem::plain`.
    #[inline(always)]
    unsafe fn new(board: &mut Board) -> &mut InRom {
        &mut *(board as *mut Board as *mut InRom)
    }
}

impl Bus for InRom {
    #[inline(always)]
    fn fetch16(&mut self, _cpu: &mut M68k, pc: u32) -> u32 {
        // SAFETY: an instruction takes its five words at most before it changes the program counter.
        u16::from_be_bytes(unsafe { self.0.mem.plain_rom(pc) }) as u32
    }
    #[inline(always)]
    fn read8(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        self.0.read8(cpu, a)
    }
    #[inline(always)]
    fn read16(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        self.0.read16(cpu, a)
    }
    #[inline(always)]
    fn read32(&mut self, cpu: &mut M68k, a: u32) -> u32 {
        self.0.read32(cpu, a)
    }
    #[inline(always)]
    fn write8(&mut self, cpu: &mut M68k, a: u32, v: u32) {
        self.0.write8(cpu, a, v)
    }
    #[inline(always)]
    fn write16(&mut self, cpu: &mut M68k, a: u32, v: u32) {
        self.0.write16(cpu, a, v)
    }
    #[inline(always)]
    fn write32(&mut self, cpu: &mut M68k, a: u32, v: u32) {
        self.0.write32(cpu, a, v)
    }
    fn on_irq_ack(&mut self, cpu: &mut M68k, level: u32) {
        self.0.on_irq_ack(cpu, level)
    }
}

/// The loop that ends at the last backward branch, for `Genesis::skip_idle`.
struct IdleLoop {
    pc: u32,
    /// Registers, status and the other stack pointer at the branch.
    regs: Registers,
    /// The 68000's cycle count at the branch, and the refresh stall cycles up to then.
    cycles: i64,
    refreshed: i64,
    /// Cycles of one iteration without refresh stalls, once the loop is known to be idle; else 0.
    loop_cycles: i64,
    /// The instructions of one iteration from `pc` on, if there are at most four and none of them changes a register or
    /// a flag; else `len` is 0.
    steps: [LoopStep; 4],
    len: usize,
}

type Registers = ([u32; 16], u32, u32);

#[derive(Clone, Copy)]
struct LoopStep {
    pc: u32,
    opcode: u32,
    cycles: i64,
}

const NO_LOOP: IdleLoop = IdleLoop {
    pc: u32::MAX,
    regs: ([0; 16], 0, 0),
    cycles: 0,
    refreshed: 0,
    loop_cycles: 0,
    steps: [LoopStep { pc: 0, opcode: 0, cycles: 0 }; 4],
    len: 0,
};

fn registers(cpu: &M68k) -> Registers {
    (cpu.r, cpu.get_sr(), cpu.other_sp)
}

impl IdleLoop {
    /// Fills `steps` by running one iteration on a scratch 68000. The real board can be used, because the loop only
    /// reads.
    fn learn_steps(&mut self, board: &mut Board) {
        let mut probe = M68k::new();
        probe.set_sr(self.regs.1);
        probe.r = self.regs.0;
        probe.other_sp = self.regs.2;
        probe.pc = self.pc;
        for n in 0..self.steps.len() {
            let pc = probe.pc;
            probe.step(board);
            if registers(&probe) != self.regs {
                return;
            }
            self.steps[n] = LoopStep { pc, opcode: probe.opcode, cycles: probe.cycles - probe.start };
            if probe.pc == self.pc {
                self.len = n + 1;
                return;
            }
        }
    }
}

pub struct Genesis<G: Game> {
    pub cpu: M68k,
    pub board: Board,
    pub game: G,
    /// Whether frames are rendered. Does not affect emulation.
    pub draw: bool,
    /// Overclock of the 68000: 1 is the console's speed, 2 runs twice the instructions a frame. Waits imposed by the
    /// other chips keep their length. A player's setting, not part of a state.
    pub cpu_speed: f64,
    /// Frames since power-on.
    pub frame: u64,
    settings: Settings,
    patches: Vec<Patch>,
    idle: IdleLoop,
    /// Refresh stall cycles so far.
    refreshed: i64,
    /// The fraction of a cycle still to be taken off for `cpu_speed`.
    speed_carry: f64,
}

impl Board {
    fn new(mem: Mem, settings: &Settings) -> Board {
        let mut sound = SoundBoard::new(settings.region.master_clock());
        sound.inner.frame_start = -BOOT_OFFSET_MCLK;
        sound.set_sample_grid(-BOOT_OFFSET_MCLK);
        let mut version = settings.region.version_register();
        if mem.addon().is_some_and(|addon| addon.at_the_side()) {
            version &= !0x20;
        }
        Board {
            mem,
            vdp: Vdp::new(settings.region.pal()),
            sound,
            io: IoChip::new(version, settings.six_button),
            clock: Clock { adjust: 0, frame_start: -BOOT_OFFSET_MCLK, bus_now: 0, known: i64::MIN, waited: 0 },
            vdp_written: false,
            z_requested: false,
            z_reset: true,
            save_protected: false,
            battery_dirty: false,
            effects: 0,
            cost_cache: vec![0; 0x10000].try_into().unwrap(),
            watches: Watches::default(),
        }
    }
}

impl<G: Game> Genesis<G> {
    /// Switches the console on with this cartridge.
    pub fn new(rom: Vec<u8>, settings: Settings, game: G) -> Self {
        let mut machine = Genesis {
            cpu: M68k::new(),
            board: Board::new(Mem::new(rom, &settings), &settings),
            game,
            draw: true,
            cpu_speed: 1.0,
            frame: 0,
            settings,
            patches: Vec::new(),
            idle: NO_LOOP,
            refreshed: 0,
            speed_carry: 0.0,
        };
        machine.start();
        machine
    }

    fn start(&mut self) {
        self.cpu.reset(&mut self.board);
        self.game.power_on(&self.board.mem, &mut self.board.watches);
    }

    /// Power off and on. The ROM with its patches, the saves, the buttons held and `cpu_speed` stay.
    pub fn power_cycle(&mut self) {
        let (rom, battery) = self.board.mem.unplug();
        let mut mem = Mem::new(rom, &self.settings);
        mem.battery = battery;
        if let (Some(addon), Some(before)) = (&mut mem.addon, &mut self.board.mem.addon) {
            addon.take_over(&mut **before);
        }
        let buttons = self.board.io.pads.each_ref().map(|pad| pad.buttons);
        let drawn = self.board.vdp.versions();
        self.board = Board::new(mem, &self.settings);
        self.board.vdp.invalidate(drawn);
        self.cpu = M68k::new();
        for (pad, held) in self.board.io.pads.iter_mut().zip(buttons) {
            pad.buttons = held;
        }
        self.idle = NO_LOOP;
        (self.frame, self.refreshed, self.speed_carry) = (0, 0, 0.0);
        self.start();
    }

    /// The buttons held on a port (0 or 1) from now on, by the bits of `iochip::ControlPad::buttons`.
    pub fn set_buttons(&mut self, pad: usize, mask: u32) {
        self.board.io.pads[pad].buttons = mask;
    }

    /// Puts a save into the console. False when it is not of the right size.
    pub fn set_battery(&mut self, bytes: &[u8]) -> bool {
        let fits = bytes.len() == self.board.mem.battery.len();
        if fits {
            self.board.mem.battery.copy_from_slice(bytes);
            if let Some(addon) = &mut self.board.mem.addon {
                addon.set_battery(bytes);
            }
        }
        fits
    }

    /// True once after the game has written to its save RAM.
    pub fn battery_changed(&mut self) -> bool {
        core::mem::take(&mut self.board.battery_dirty)
    }

    /// Applies a patch to the console's copy of the ROM. Must be called between two frames. Patches are not part of a
    /// state: loading one leaves the ROM as it is.
    pub fn apply_patch(&mut self, patch: Patch) -> Result<(), Refused> {
        let fits = patch.check(&self.board.mem.rom);
        if fits == Err(Refused::Invalid) {
            return fits;
        }
        if self.has_patch(patch.id) {
            return Err(Refused::Already);
        }
        if self.patches.iter().any(|on| on.overlaps(&patch)) {
            return Err(Refused::Overlap);
        }
        fits?;
        if self.inside(&patch) {
            return Err(Refused::Busy);
        }
        patch.write(&mut self.board.mem.rom, true);
        self.patches.push(patch);
        Ok(())
    }

    /// Removes a patch and restores the original bytes.
    pub fn remove_patch(&mut self, id: &str) -> Result<(), Refused> {
        let at = self.patches.iter().position(|p| p.id == id).ok_or(Refused::Already)?;
        if self.inside(&self.patches[at]) {
            return Err(Refused::Busy);
        }
        self.patches.remove(at).write(&mut self.board.mem.rom, false);
        Ok(())
    }

    /// Replaces all patches at once, wherever the processor is: for a state about to be loaded that was made with
    /// them. A patch that does not fit is left out.
    pub fn set_patches(&mut self, patches: Vec<Patch>) {
        let rom = &mut self.board.mem.rom;
        while let Some(on) = self.patches.pop() {
            on.write(rom, false);
        }
        for patch in patches {
            if patch.check(rom).is_ok() {
                patch.write(rom, true);
                self.patches.push(patch);
            }
        }
    }

    pub fn has_patch(&self, id: &str) -> bool {
        self.patches.iter().any(|p| p.id == id)
    }

    /// Whether the patch could break the running program now: the next instruction is in its bytes, or a long word near
    /// the top of either stack points into them. A false match only delays the patch by a frame.
    fn inside(&self, patch: &Patch) -> bool {
        let mem = &self.board.mem;
        let returns_into = |sp: u32| {
            let top = sp & 0xffffff;
            let long = |a: u32| (mem.ram_word(a) << 16 | mem.ram_word(a + 2)) & 0xffffff;
            top >= 0xe00000 && (0..PATCH_STACK_LOOK).step_by(2).any(|i| patch.covers(long(top + i)))
        };
        patch.covers(self.cpu.pc & 0xffffff) || returns_into(self.cpu.r[15]) || returns_into(self.cpu.other_sp)
    }

    /// Runs one video frame, from the first line of VBlank to the last active line.
    pub fn run_frame(&mut self) {
        self.run_frame_with(true, &mut |_| {});
    }

    /// As `run_frame`, with `on_step` called before every instruction. With `skip_idle_loops` false, idle loops are
    /// executed in full; the result is the same.
    pub fn run_frame_with(&mut self, skip_idle_loops: bool, on_step: &mut impl FnMut(&M68k)) {
        if self.board.watches.any() || self.cpu_speed != 1.0 {
            self.run_lines::<true>(skip_idle_loops && self.cpu_speed == 1.0, on_step);
        } else {
            self.run_lines::<false>(skip_idle_loops, on_step);
        }
        self.frame += 1;
    }

    /// `EXTRAS`: addresses are watched, or `cpu_speed` is not 1.
    fn run_lines<const EXTRAS: bool>(&mut self, skip_idle_loops: bool, on_step: &mut impl FnMut(&M68k)) {
        if self.draw {
            self.game.before_frame(&mut self.board.vdp, &self.board.mem);
        }
        // Work RAM may have been changed between two frames.
        self.idle = NO_LOOP;
        let start = self.board.clock.frame_start;
        self.board.sound.inner.frame_start = start;
        let active = self.board.vdp.begin_frame() as i64;
        let lines = self.board.vdp.lines_per_frame as i64;
        let at_the_side = self.board.mem.addon.as_ref().is_some_and(|addon| addon.at_the_side());
        for slot in 0..lines {
            let line = (slot + active) % lines;
            let offset = slot * MCLK_PER_LINE;
            let board = &mut self.board;
            if let Some(addon) = &mut board.mem.addon {
                addon.begin_line(offset, line as i32, line == active);
            }
            if at_the_side && line == active {
                board.vdp.count_below(&mut host!(board, &mut self.cpu));
            }
            board.vdp.start_line(&mut host!(board, &mut self.cpu), line as i32, offset);
            let line_start = start + offset;
            if self.draw && line < active {
                if at_the_side {
                    // Many of its films load the colours of each line just before that line can be seen.
                    self.run_to::<EXTRAS>(line_start + PICTURE_OFFSET, skip_idle_loops, on_step);
                }
                self.game.render_line(&mut self.board.vdp, &self.board.mem, line as i32);
            }
            if line == active {
                let vint = line_start + self.board.vdp.vint_offset();
                self.run_to::<EXTRAS>(vint, skip_idle_loops, on_step);
                let board = &mut self.board;
                board.vdp.raise_vint(&mut host!(board, &mut self.cpu));
                // The VDP asserts the Z80's interrupt line at the same moment, until the end of this scanline.
                board.sync_sound(&mut self.cpu, vint);
                board.sound.set_interrupt(true);
            }
            self.run_to::<EXTRAS>(line_start + MCLK_PER_LINE, skip_idle_loops, on_step);
            // The Z80 catches up with the 68000 at the end of each scanline.
            self.board.sync_sound(&mut self.cpu, line_start + MCLK_PER_LINE);
            if line == active {
                self.board.sound.set_interrupt(false);
            }
        }
        self.board.clock.at(&self.cpu);
        self.board.clock.frame_start += lines * MCLK_PER_LINE;
        if let Some(addon) = &mut self.board.mem.addon {
            // The video chip may go on copying from the add-on before the next instruction changes this time.
            self.board.clock.bus_now -= lines * MCLK_PER_LINE;
            addon.end_frame(lines * MCLK_PER_LINE);
            if addon.battery_changed() {
                self.board.mem.battery.copy_from_slice(addon.battery());
                self.board.battery_dirty = true;
            }
        }
    }

    /// Takes the sound made so far, as `SoundBoard::drain` does, with the add-on's.
    pub fn drain_sound(&mut self, left: &mut [f32], right: &mut [f32]) -> usize {
        let count = self.board.sound.drain(left, right);
        if let Some(addon) = &mut self.board.mem.addon {
            addon.mix(&mut left[..count], &mut right[..count]);
        }
        count
    }

    fn run_to<const EXTRAS: bool>(&mut self, mclk: i64, skip_idle_loops: bool, on_step: &mut impl FnMut(&M68k)) {
        let clock = &self.board.clock;
        let now = clock.now(&self.cpu);
        // Both in 68000 cycles: the end, and the next memory refresh.
        let mut end = clock.cycles_at(mclk);
        let mut refresh_mclk = (now.div_euclid(REFRESH_PERIOD_MCLK) + 1) * REFRESH_PERIOD_MCLK;
        let mut refresh = clock.cycles_at(refresh_mclk);
        let mut adjust = clock.adjust;
        if self.idle.loop_cycles == 0 {
            self.idle.pc = u32::MAX;
        } else if self.idle.len != 0 && self.no_effects() && self.cpu.irq_level <= self.cpu.imask {
            self.run_idle(end, refresh);
            return;
        }
        let one_by_one = EXTRAS && self.cpu_speed != 1.0;
        loop {
            let cpu = &mut self.cpu;
            let board = &mut self.board;
            if cpu.cycles >= end || cpu.halted {
                break;
            }
            let mut until = end.min(refresh);
            if cpu.irq_level > cpu.imask {
                cpu.check_interrupt(board);
                if cpu.stopped {
                    continue;
                }
                // The handler's first instruction, or the one that still runs before a newly enabled interrupt.
                until = cpu.cycles;
                refresh += periods(cpu.cycles, refresh) * REFRESH_PERIOD_68K;
            } else if cpu.stopped {
                cpu.cycles = end;
                break;
            }
            cpu.irq_inhibit = false;
            cpu.mid_instruction = true;
            cpu.until = if one_by_one { cpu.cycles } else { until };
            board.clock.waited = 0;
            loop {
                on_step(cpu);
                if EXTRAS && board.watches.has_code(cpu.pc) {
                    board.effects = 1;
                    self.game.reached(cpu, board);
                    self.game.change(board);
                }
                if cpu.pc < board.mem.plain {
                    // SAFETY: just checked.
                    cpu.step(unsafe { InRom::new(board) });
                } else {
                    cpu.step(board);
                }
                if cpu.cycles >= cpu.until {
                    break;
                }
            }
            cpu.mid_instruction = false;
            if one_by_one {
                let own = cpu.cycles - cpu.start - board.clock.waited;
                if own > 0 {
                    let saved = own as f64 * (1.0 - 1.0 / self.cpu_speed) + self.speed_carry;
                    let whole = saved as i64;
                    self.speed_carry = saved - whole as f64;
                    cpu.cycles -= whole;
                }
            }
            if board.clock.adjust != adjust {
                // The same times under the clock's new offset.
                refresh_mclk = (refresh * MCLK_PER_CPU_CYCLE + adjust).div_euclid(REFRESH_PERIOD_MCLK) * REFRESH_PERIOD_MCLK;
                adjust = board.clock.adjust;
                refresh = board.clock.cycles_at(refresh_mclk);
                end = board.clock.cycles_at(mclk);
            }
            // A refresh during the instruction adds its stall, unless the instruction wrote to a video port.
            let written = core::mem::take(&mut board.vdp_written);
            let met = periods(cpu.cycles, refresh);
            if met != 0 {
                refresh += met * REFRESH_PERIOD_68K;
                if !written {
                    cpu.cycles += met * REFRESH_STALL_68K;
                    self.refreshed += met * REFRESH_STALL_68K;
                    refresh += periods(cpu.cycles, refresh) * REFRESH_PERIOD_68K;
                }
            }
            // A backward branch (Bcc or BRA, not BSR).
            if cpu.pc <= cpu.opcode_pc && cpu.opcode >> 12 == 6 && cpu.opcode >> 8 != 0x61 && skip_idle_loops {
                refresh = self.skip_idle(end, refresh);
            }
        }
    }

    /// No memory was changed, and only ROM and work RAM were read, since `skip_idle` last reset the flags.
    fn no_effects(&self) -> bool {
        self.board.effects == 0 && !self.board.mem.z80_wrote
    }

    /// Skips idle loops; called after a backward branch. When the 68000 is back at the same instruction with the same
    /// registers, and since then no memory changed and only ROM and work RAM were read, every further iteration is the
    /// same until `end`. All but the last before `end` are skipped, and their time and refresh stalls added. Returns the
    /// next refresh after them.
    fn skip_idle(&mut self, end: i64, mut refresh: i64) -> i64 {
        let no_effects = self.no_effects();
        let cpu = &mut self.cpu;
        let idle = &mut self.idle;
        if !no_effects || cpu.pc != idle.pc || registers(cpu) != idle.regs {
            self.board.effects = 0;
            self.board.mem.z80_wrote = false;
            idle.pc = cpu.pc;
            idle.regs = registers(cpu);
            idle.cycles = cpu.cycles;
            idle.refreshed = self.refreshed;
            idle.loop_cycles = 0;
            idle.len = 0;
            return refresh;
        }
        if idle.loop_cycles == 0 {
            let cycles = cpu.cycles - idle.cycles - (self.refreshed - idle.refreshed);
            // An iteration shorter than the refresh period meets one refresh at most, whose stall is added to it as a
            // whole.
            if cycles <= 0 || cycles >= REFRESH_PERIOD_68K - REFRESH_STALL_68K {
                idle.cycles = cpu.cycles;
                idle.refreshed = self.refreshed;
                return refresh;
            }
            idle.loop_cycles = cycles;
            idle.learn_steps(&mut self.board);
        }
        if cpu.irq_level > cpu.imask || cpu.irq_inhibit || cpu.stopped || cpu.halted {
            return refresh;
        }
        loop {
            // All iterations that end before the refresh, then the one that meets it.
            let free = (refresh.min(end) - 1 - cpu.cycles).max(0) as u32 / idle.loop_cycles as u32;
            let over = cpu.cycles + (free as i64 + 1) * idle.loop_cycles;
            let next = if over >= refresh { over + REFRESH_STALL_68K } else { over };
            if next >= end {
                cpu.cycles = over - idle.loop_cycles;
                return refresh;
            }
            cpu.cycles = next;
            refresh += REFRESH_PERIOD_68K;
        }
    }

    /// All of `run_to` for a 68000 in an idle loop whose steps are known: only time passes.
    fn run_idle(&mut self, end: i64, mut refresh: i64) {
        let len = self.idle.len;
        let mut n = self.idle.steps[..len].iter().position(|s| s.pc == self.cpu.pc).unwrap_or(0);
        let mut skipped = false;
        while self.cpu.cycles < end {
            if n == 0 && !skipped {
                refresh = self.skip_idle(end, refresh);
                skipped = true;
            }
            let cpu = &mut self.cpu;
            let step = &self.idle.steps[n];
            n = if n + 1 == len { 0 } else { n + 1 };
            cpu.start = cpu.cycles;
            cpu.opcode_pc = step.pc;
            cpu.opcode = step.opcode;
            cpu.pc = self.idle.steps[n].pc;
            cpu.cycles += step.cycles;
            if cpu.cycles >= refresh {
                cpu.cycles += REFRESH_STALL_68K;
                self.refreshed += REFRESH_STALL_68K;
                refresh += REFRESH_PERIOD_68K;
            }
        }
    }
}

/// The number of refreshes up to `cycles`, the next one being at `refresh`.
#[inline]
fn periods(cycles: i64, refresh: i64) -> i64 {
    if cycles < refresh {
        0
    } else {
        (cycles - refresh) / REFRESH_PERIOD_68K + 1
    }
}

impl Keep for Mem {
    fn keep(&mut self, s: &mut Stream) {
        s.field("ram", |s| self.ram.keep(s));
        // The state may come from a version that took this cartridge's save RAM for another kind. Parts that do not fit
        // are ignored, and the console keeps its own.
        let own = (self.win_start, self.win_end);
        s.spare_field("battery", |s| self.battery.keep(s));
        s.spare_field("eeprom", |s| self.eeprom.keep(s));
        s.field("win_start", |s| self.win_start.keep(s));
        s.field("win_end", |s| self.win_end.keep(s));
        if s.reading() {
            if self.has_switch() {
                self.set_window(self.win_start <= self.win_end);
            } else {
                (self.win_start, self.win_end) = own;
                self.update_plain();
            }
        }
    }
}

crate::state::keep!(Clock:
    adjust, frame_start, bus_now
);

crate::state::keep!(Board:
    vdp, sound, io, clock, vdp_written, z_requested, z_reset, save_protected, battery_dirty, effects
);

impl<G: Game> Genesis<G> {
    /// The console between two frames, as the body of a saved state (`mdstate`).
    pub fn save_state(&mut self) -> Vec<u8> {
        self.save_state_in(Vec::new())
    }

    /// The same, reusing the allocation of `room`.
    pub fn save_state_in(&mut self, room: Vec<u8>) -> Vec<u8> {
        let mut s = Stream::to_write(room);
        self.keep(&mut s);
        s.into_body()
    }

    /// Restores what `save_state` wrote for the same ROM. Returns false, and changes nothing, when the bytes are not
    /// such a state.
    pub fn load_state(&mut self, state: &[u8]) -> bool {
        let before = self.save_state();
        let mut s = Stream::to_read(state.to_vec());
        self.keep(&mut s);
        if !s.complete() || !self.fits() {
            self.board.sound.halt();
            self.keep(&mut Stream::to_read(before));
            return false;
        }
        true
    }

    /// Whether a state just loaded is one the console can go on from: its parts are about as far in time.
    fn fits(&self) -> bool {
        let (clock, sound) = (&self.board.clock, &self.board.sound);
        let near = |time: i64| time.checked_sub(clock.frame_start).is_some_and(|away| away.abs() <= FAR);
        [clock.frame_start, clock.adjust, self.cpu.cycles].into_iter().all(|time| (-1 << 52..1 << 52).contains(&time))
            && near(clock.now(&self.cpu))
            && near(sound.inner.now)
            && sound.fits()
            && self.board.vdp.fits()
            && self.board.mem.addon.as_ref().is_none_or(|addon| addon.fits())
    }

    fn keep(&mut self, s: &mut Stream) {
        s.field("machine", |s| {
            s.field("cpu", |s| self.cpu.keep(s));
            self.board.mem.keep(s);
            self.board.keep(s);
            s.field("frame", |s| self.frame.keep(s));
            if let Some(addon) = &mut self.board.mem.addon {
                s.field("addon", |s| addon.keep(s));
            }
        });
        // A game's own part that does not fit must not make the whole state unusable.
        if !s.spare_field("game", |s| self.game.keep(s)) {
            self.board.watches.clear();
            self.game.power_on(&self.board.mem, &mut self.board.watches);
        }
        if s.reading() {
            // The state decides whether this is a 50 Hz console, and the pitch depends on it.
            let region = if self.board.vdp.pal { Region::Europe } else { Region::Overseas };
            self.board.sound.set_master_clock(region.master_clock());
            if let Some(addon) = &mut self.board.mem.addon {
                addon.set_pal(region.pal());
            }
            let drawn = self.board.vdp.versions();
            self.board.vdp.invalidate(drawn);
            self.board.clock.known = self.cpu.start;
            self.speed_carry = 0.0;
        }
    }
}
