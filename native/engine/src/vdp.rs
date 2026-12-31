// SPDX-License-Identifier: GPL-3.0-only
//! The Sega 315-5313 Video Display Processor, NTSC and PAL, written from public documents: Charles MacDonald's Genesis
//! VDP documentation, hardware notes and mode 5 HV counter notes; Kabuto's hardware notes; plutiedev.com's VDP pages;
//! the Mega Drive wiki (md.railgun.works); and the measurements by Nemesis, Mask of Destiny, HardWareMan, Eke, TmEE and
//! others on the SpritesMind forum. "No public source" below marks what these leave open.

use crate::timing::MCLK_PER_LINE;

pub const LINES_PER_FRAME: i32 = 262;
pub const PAL_LINES_PER_FRAME: i32 = 313;
pub const ACTIVE_LINES: i32 = 224;
/// Active lines in V30 mode, which only a PAL console displays.
pub const TALL_LINES: i32 = 240;

// From the measured pixel clock and HCounter (Nemesis, HardWareMan): the VCounter increments at
// internal HCounter 0x149->0x14A (H40) / 0x109->0x10A (H32), the V-Int flag sets at 0x000->0x001.
// H40: 91 pixels * 8 + 60 for the slower pixels in the sync. H32: 77 pixels * 10.
pub const VINT_OFFSET_H40: i64 = 788;
pub const VINT_OFFSET_H32: i64 = 770;

const STAT_PAL: u32 = 0x0001;
const STAT_DMA: u32 = 0x0002;
const STAT_HB: u32 = 0x0004;
const STAT_VB: u32 = 0x0008;
const STAT_ODD: u32 = 0x0010;
const STAT_SCOL: u32 = 0x0020;
const STAT_SOVR: u32 = 0x0040;
const STAT_VIP: u32 = 0x0080;
const STAT_FULL: u32 = 0x0100;
const STAT_EMPT: u32 = 0x0200;

/// Start of each of the 33 pixels at internal HCounter 0x1CD..0x1ED in H40, in master clocks from
/// the first: 4 bursts of 15 ticks of 5 clocks, with 2 ticks of 4 between them; two ticks a pixel.
const H40_HSYNC_MCLK: [i32; 34] = {
    let mut starts = [0; 34];
    let mut sum = 0;
    let mut tick = 0;
    while tick < 66 {
        sum += if tick % 17 < 15 { 5 } else { 4 };
        if tick & 1 == 1 {
            starts[(tick + 1) >> 1] = sum;
        }
        tick += 1;
    }
    starts
};

/// What the VDP needs of the rest of the console. Times are master clocks from the start of the frame.
pub trait VdpHost {
    fn dma_read16(&mut self, addr: u32) -> u32;
    fn cpu_mclk(&mut self) -> i64;
    fn set_cpu_mclk(&mut self, mclk: i64);
    fn set_irq(&mut self, level: u32, delayed: bool);
    fn open_bus(&mut self) -> u32;
    fn bus_dma_chunk(&mut self, end: i64, finished: bool);
}

/// A sprite on the current line.
#[derive(Clone, Copy)]
pub struct LineSprite {
    /// The nine-bit X of the sprite table: 128 is the left edge of the screen.
    pub x: i32,
    /// Row of the sprite, before its vertical flip.
    pub row: i32,
    /// Size and attributes as in the sprite table.
    pub size: i32,
    pub attr: i32,
    /// How many of its cells, from the left, fit into the line's sprite pixel limit.
    pub cells: i32,
}

pub struct Vdp {
    pub reg: [u8; 32],
    pub vram: [u8; 0x10000],
    /// Public for reading. Only the chip writes it, counting the changes in `cram_version`.
    pub cram: [u16; 64],
    pub cram_version: u32,
    pub vsram: [u16; 64],
    /// The VDP's internal copy of the sprite attribute table.
    pub sat: [u8; 1024],
    /// Counts the changes of all the memory above. While this and the registers stay the same, so does the image.
    pub version: u32,
    /// Counts active lines: the timestamp of the VRAM caches in `cells`.
    pub(crate) line_clock: u64,
    /// `line_clock` of the last change of VRAM, and of each tile's 32 bytes.
    pub(crate) vram_changed: u64,
    pub(crate) tile_changed: [u64; 0x800],

    pub status: u32,
    pub line: i32,
    /// Active lines in the current frame.
    pub picture_lines: i32,
    pub lines_per_frame: i32,
    pub(crate) pal: bool,
    pub status_read_delay: i64,

    line_start_mclk: i64,

    // Control port command state
    pending: bool,
    code: u32,
    addr: u32,
    read_buffer: u32,
    hv_latched: u32,

    vint_pending: bool,
    hint_pending: bool,
    hint_counter: i32,

    // The 4-word write FIFO: when each word leaves it, the oldest first, and the last four words.
    fifo_drain: [i64; 4],
    fifo_count: usize,
    fifo_ring: [u16; 4],
    fifo_idx: usize,

    dma_fill_armed: bool,
    bus_dma_remaining: i32,
    bus_dma_target: u32,
    bus_dma_high: u32,
    bus_dma_low: u32,
    bus_dma_end: i64,
    bus_dma_active: bool,

    internal_dma_bytes: i64,
    internal_dma_end_mclk: i64,
    internal_dma_is_copy: bool,

    /// For each line the indices of the sprites on it, in link order: as many as the VDP draws, and one more to detect
    /// overflow. Filled for a block of lines at a time when first needed; `sorted` has a bit for each block.
    sprites_on: [[u8; MAX_PER_LINE + 1]; 256],
    sprites_on_count: [u8; 256],
    sorted: u8,
    prev_line_last_x_non_zero: bool,
    line_sprites: [LineSprite; MAX_PER_LINE],
    line_sprite_count: usize,
}

/// The sprite limit per line in H40.
const MAX_PER_LINE: usize = 20;
/// Lines in a block of `Vdp::sprites_on`.
const SORTED_LINES: i32 = 32;

/// A bit for each 8-pixel column, of the 64 in the 512 sprite positions, that `cells` cells starting at `x` touch.
#[inline]
fn columns(x: i32, cells: i32) -> u64 {
    ((1 << (cells + (x & 7 != 0) as i32)) - 1u64).rotate_left(x as u32 >> 3)
}

/// Eight 4-bit pixels in reverse order.
#[inline]
fn mirrored(row: u32) -> u32 {
    let row = row.swap_bytes();
    ((row >> 4) & 0x0f0f_0f0f) | ((row & 0x0f0f_0f0f) << 4)
}

/// a / b rounded up, for a not below 0.
fn ceil_div(a: i64, b: i64) -> i64 {
    (a + b - 1) / b
}

impl Vdp {
    pub fn new(pal: bool) -> Vdp {
        // No public source gives the power-on registers: 0 here for all except reg[10] = 0xFF.
        let mut reg = [0; 32];
        reg[10] = 0xff;
        Vdp {
            reg,
            vram: [0; 0x10000],
            cram: [0; 64],
            cram_version: 0,
            version: 0,
            line_clock: 1,
            vram_changed: 1,
            tile_changed: [0; 0x800],
            vsram: [0; 64],
            sat: [0; 1024],
            status: STAT_VB | if pal { STAT_PAL } else { 0 },
            line: ACTIVE_LINES,
            picture_lines: ACTIVE_LINES,
            lines_per_frame: if pal { PAL_LINES_PER_FRAME } else { LINES_PER_FRAME },
            pal,
            status_read_delay: 0,
            line_start_mclk: 0,
            pending: false,
            code: 0,
            addr: 0,
            read_buffer: 0,
            hv_latched: 0,
            vint_pending: false,
            hint_pending: false,
            hint_counter: 0xff,
            fifo_drain: [0; 4],
            fifo_count: 0,
            fifo_ring: [0; 4],
            fifo_idx: 0,
            dma_fill_armed: false,
            bus_dma_remaining: 0,
            bus_dma_target: 0,
            bus_dma_high: 0,
            bus_dma_low: 0,
            bus_dma_end: 0,
            bus_dma_active: false,
            internal_dma_bytes: 0,
            internal_dma_end_mclk: 0,
            internal_dma_is_copy: false,
            sprites_on: [[0; MAX_PER_LINE + 1]; 256],
            sprites_on_count: [0; 256],
            sorted: 0,
            prev_line_last_x_non_zero: false,
            line_sprites: [LineSprite { x: 0, row: 0, size: 0, attr: 0, cells: 0 }; MAX_PER_LINE],
            line_sprite_count: 0,
        }
    }

    /// True in the 320-pixel mode, false in the 256-pixel one.
    #[inline]
    pub fn h40(&self) -> bool {
        self.reg[12] & 1 != 0
    }

    /// Returns the line a frame begins with: the first line of VBlank.
    pub fn begin_frame(&mut self) -> i32 {
        self.picture_lines = if self.pal && self.reg[1] & 0x08 != 0 { TALL_LINES } else { ACTIVE_LINES };
        self.line = self.picture_lines;
        self.line_start_mclk = 0;

        // Shift any pending FIFO timestamps from the prior frame into the new frame's clock origin.
        // They are in order, so what has left the FIFO by then is at the front.
        let frame_mclk = self.lines_per_frame as i64 * MCLK_PER_LINE;
        self.drain_fifo_to(frame_mclk);
        for t in &mut self.fifo_drain {
            *t -= frame_mclk;
        }

        // One that ended on the last line, with no status read since, ends here: the shift would lose its end.
        self.end_internal_dma_by(frame_mclk);
        if self.internal_dma_end_mclk > 0 {
            self.internal_dma_end_mclk = (self.internal_dma_end_mclk - frame_mclk).max(0);
        }

        if self.bus_dma_remaining == 0 {
            self.bus_dma_active = false;
        }

        self.picture_lines
    }

    pub(crate) fn versions(&self) -> (u32, u32, u64) {
        (self.version, self.cram_version, self.line_clock)
    }

    /// Invalidates everything cached. `drawn`: the `versions` when a frame was last rendered.
    pub(crate) fn invalidate(&mut self, drawn: (u32, u32, u64)) {
        self.version = drawn.0.wrapping_add(1);
        self.cram_version = drawn.1.wrapping_add(1);
        self.line_clock = drawn.2 + 1;
        self.vram_changed = self.line_clock;
        self.tile_changed.fill(self.line_clock);
        self.sorted = 0;
    }

    pub fn vint_offset(&self) -> i64 {
        if self.h40() {
            VINT_OFFSET_H40
        } else {
            VINT_OFFSET_H32
        }
    }

    fn update_vb(&mut self) {
        // Set on the blanking lines, cleared on the line before active display and on active lines when DISP = 1;
        // forced to 1 when DISP = 0.
        let in_vblank = self.line >= self.picture_lines && self.line < self.lines_per_frame - 1;
        if in_vblank || self.reg[1] & 0x40 == 0 {
            self.status |= STAT_VB;
        } else {
            self.status &= !STAT_VB;
        }
    }

    fn count_line<H: VdpHost>(&mut self, host: &mut H) {
        self.hint_counter -= 1;
        if self.hint_counter < 0 {
            self.hint_counter = self.reg[10] as i32;
            self.hint_pending = true;
            if self.reg[0] & 0x10 != 0 {
                self.update_irq(host, false);
            }
        }
    }

    /// The H-Int counter also counts the first line below the picture (Charles MacDonald's notes on the VDP: it is loaded
    /// on lines 225 to 261, not on 224). To be called just before that line begins.
    /// shortcut: only the Sega CD's games get this, one of which waits for that interrupt; for all, once the cartridge games
    /// have been compared with it.
    pub fn count_below<H: VdpHost>(&mut self, host: &mut H) {
        self.count_line(host);
    }

    /// Begins line `line`. In a rendered frame, an active line (below `picture_lines`) is drawn right after this.
    pub fn start_line<H: VdpHost>(&mut self, host: &mut H, line: i32, line_start_mclk: i64) {
        self.line = line;
        self.line_start_mclk = line_start_mclk;
        self.update_vb();

        // Reload the H-Int counter on blanking lines, decrement it on active lines. `count_below` has the line between.
        if line < self.picture_lines {
            self.count_line(host);
        } else {
            self.hint_counter = self.reg[10] as i32;
        }

        // Advance internal DMA (VRAM fill or copy) busy timer across lines.
        if self.internal_dma_bytes > 0 {
            let rate = self.internal_dma_rate_per_line();
            if self.internal_dma_bytes <= rate {
                self.internal_dma_end_mclk = line_start_mclk + ceil_div(self.internal_dma_bytes * MCLK_PER_LINE, rate);
                self.internal_dma_bytes = 0;
            } else {
                self.internal_dma_bytes -= rate;
                self.internal_dma_end_mclk = line_start_mclk + MCLK_PER_LINE;
            }
        } else {
            self.end_internal_dma_by(line_start_mclk);
        }

        // Continue an in-progress 68000-bus DMA across scanlines.
        if self.bus_dma_remaining > 0 {
            self.run_bus_dma_slice(host, line_start_mclk, line_start_mclk + MCLK_PER_LINE);
        }

        if line < self.picture_lines {
            self.line_clock += 1;
            self.scan_sprites(line);
        }
    }

    /// Drops the busy flag of a fill or copy that has ended by `mclk`.
    fn end_internal_dma_by(&mut self, mclk: i64) {
        if self.internal_dma_bytes == 0 && self.internal_dma_end_mclk > 0 && mclk >= self.internal_dma_end_mclk {
            self.internal_dma_end_mclk = 0;
            if self.bus_dma_remaining == 0 && !self.dma_fill_armed {
                self.status &= !STAT_DMA;
            }
        }
    }

    pub fn raise_vint<H: VdpHost>(&mut self, host: &mut H) {
        self.vint_pending = true;
        self.status |= STAT_VIP;
        // Toggle ODD flag in interlace modes; clear when non-interlaced.
        if self.reg[12] & 0x02 != 0 {
            self.status ^= STAT_ODD;
        } else {
            self.status &= !STAT_ODD;
        }
        self.update_irq(host, false);
    }

    pub fn irq_ack<H: VdpHost>(&mut self, host: &mut H) {
        // Clear the pending flag matching the currently asserted /IPL level.
        if self.vint_pending && self.reg[1] & 0x20 != 0 {
            self.vint_pending = false;
            self.status &= !STAT_VIP;
        } else if self.hint_pending && self.reg[0] & 0x10 != 0 {
            self.hint_pending = false;
        }
        self.update_irq(host, false);
    }

    fn update_irq<H: VdpHost>(&mut self, host: &mut H, delayed: bool) {
        let level = if self.vint_pending && self.reg[1] & 0x20 != 0 {
            6
        } else if self.hint_pending && self.reg[0] & 0x10 != 0 {
            4
        } else {
            0
        };
        host.set_irq(level, delayed);
    }

    /// The 68000-bus DMA in progress: when the current slice ends, and the words left after it.
    pub fn bus_dma(&self) -> Option<(i64, i32)> {
        self.bus_dma_active.then_some((self.bus_dma_end, self.bus_dma_remaining))
    }

    pub fn read_status<H: VdpHost>(&mut self, host: &mut H) -> u32 {
        self.pending = false;
        let mclk = host.cpu_mclk() + self.status_read_delay;
        self.drain_fifo_to(mclk);

        let line_mclk = mclk.rem_euclid(MCLK_PER_LINE);
        // H-Blank window relative to line start (VCounter increment):
        // H32: 0x126..0x009 => 280..860 MCLK; H40: 0x166.5..0x00B.5 => 228..872 MCLK.
        let hb = if self.h40() { (228..872).contains(&line_mclk) } else { (280..860).contains(&line_mclk) };

        self.end_internal_dma_by(mclk);

        let mut out = self.status & !(STAT_HB | STAT_FULL | STAT_EMPT);
        if hb {
            out |= STAT_HB;
        }
        if self.fifo_count == 0 {
            out |= STAT_EMPT;
        } else if self.fifo_count >= 4 {
            out |= STAT_FULL;
        }

        // Top 6 bits (15..10) reflect floating open bus.
        out = (out & 0x03ff) | (host.open_bus() & 0xfc00);

        // SOVR and SCOL clear on Status Register read.
        self.status &= !(STAT_SOVR | STAT_SCOL);
        out
    }

    pub fn read_hv<H: VdpHost>(&mut self, host: &mut H) -> u32 {
        if self.reg[0] & 0x02 != 0 {
            return self.hv_latched;
        }
        self.live_hv(host.cpu_mclk())
    }

    fn live_hv(&self, mclk: i64) -> u32 {
        let t = mclk.rem_euclid(self.lines_per_frame as i64 * MCLK_PER_LINE) as i32;
        let slot = t / MCLK_PER_LINE as i32;
        let line_mclk = t % MCLK_PER_LINE as i32;

        // Internal 9-bit VCounter from slot index (slot 0 = first VBlank line). It counts on through VBlank to 0x0EA
        // (NTSC), 0x102 (PAL, 224 lines) or 0x10A (PAL, 240 lines), and then jumps so that it reaches 0x1FF on the line
        // before active display.
        let below = match (self.pal, self.picture_lines) {
            (false, _) => 11,
            (true, TALL_LINES) => 27,
            (true, _) => 35,
        };
        let v9 = if slot < below {
            self.picture_lines + slot
        } else {
            (slot + self.picture_lines - self.lines_per_frame) & 0x1ff
        };

        // Interlace V-counter bit remapping.
        let v_ext = match (self.reg[12] >> 1) & 3 {
            1 => (v9 & 0xfe) | ((v9 >> 8) & 1),
            3 => ((v9 << 1) & 0xfe) | ((v9 >> 7) & 1),
            _ => v9 & 0xff,
        };

        // Internal 9-bit HCounter from the clock in the line.
        let h9 = if self.h40() { mclk_to_h9_h40(line_mclk) } else { mclk_to_h9_h32(line_mclk) };
        ((v_ext << 8) | ((h9 >> 1) & 0xff)) as u32
    }

    pub fn write_control<H: VdpHost>(&mut self, host: &mut H, word: u32) {
        let word = word & 0xffff;
        if !self.pending {
            if word & 0xc000 == 0x8000 {
                let r = ((word >> 8) & 0x1f) as usize;
                // Register write clears code register.
                self.code = 0;
                // Writes to register indices 24..31 are ignored and 0..23 always stored: no public source.
                if r < 24 {
                    self.write_register(host, r, word as u8);
                }
                return;
            }
            // First half of 32-bit command
            self.addr = (self.addr & 0xc000) | (word & 0x3fff);
            self.code = (self.code & 0x3c) | ((word >> 14) & 0x03);
            self.pending = true;
            return;
        }

        // Second half of 32-bit command
        self.pending = false;
        self.addr = (self.addr & 0x3fff) | ((word & 0x0003) << 14);
        let hi_code = (word >> 2) & 0x3c;
        let dma_enabled = self.reg[1] & 0x10 != 0;
        if dma_enabled {
            self.code = (self.code & 0x03) | hi_code;
        } else {
            // M1 = 0 masks Control Port updates to CD5.
            self.code = (self.code & 0x23) | (hi_code & 0x1c);
        }

        if dma_enabled && self.code & 0x20 != 0 {
            self.trigger_dma(host);
            return;
        }

        // Valid read command (CD0 = 0, CD4 = 0): prefetch first word into read buffer.
        if self.code & 0x11 == 0 {
            self.prefetch_read();
        }
    }

    fn write_register<H: VdpHost>(&mut self, host: &mut H, r: usize, val: u8) {
        let changed = self.reg[r] ^ val;
        self.reg[r] = val;

        if r == 0 {
            // M3 (bit 1): rising edge freezes HV counter.
            if changed & val & 0x02 != 0 {
                self.hv_latched = self.live_hv(host.cpu_mclk());
            }
            // IE1 (bit 4): H-Int enable changed.
            if changed & 0x10 != 0 {
                self.update_irq(host, val & 0x10 != 0);
            }
        } else if r == 1 {
            // DISP (bit 6): forces VB = 1 when off.
            if changed & 0x40 != 0 {
                self.update_vb();
            }
            // IE0 (bit 5): V-Int enable changed.
            if changed & 0x20 != 0 {
                self.update_irq(host, val & 0x20 != 0);
            }
        } else if r == 12 && changed & 1 != 0 {
            // The sprite limits depend on the width.
            self.sorted = 0;
        }
    }

    pub fn write_data<H: VdpHost>(&mut self, host: &mut H, word: u32) {
        let word = word as u16;
        self.pending = false;

        // Old FIFO words show up in the unused bits of CRAM and VSRAM reads, and CRAM and VSRAM fills write them.
        self.push_ring(word);

        // Queue write into the FIFO and stall the CPU if it is full.
        // Memory is written at once; FIFO occupancy and the /DTACK stall count access slots. No public source
        // gives the exact commit and release edges.
        let mut now = host.cpu_mclk();
        self.drain_fifo_to(now);
        if self.fifo_count >= 4 {
            now = self.fifo_drain[0];
            host.set_cpu_mclk(now);
            self.drain_fifo_to(now);
        }

        let target = self.code & 0x0f;
        let slots_needed = if target == 1 { 2 } else { 1 }; // VRAM takes 2 slots a word; CRAM and VSRAM 1
        let start_mclk = self.last_drain().map_or(now, |last| last.max(now));
        self.fifo_drain[self.fifo_count & 3] = start_mclk + ceil_div(slots_needed * MCLK_PER_LINE, self.external_slots_per_line());
        self.fifo_count += 1;

        // Commit write to destination memory (ignores writes when configured for a read command).
        if self.code & 1 != 0 {
            self.commit_write(target, word);
        }

        // If a VRAM fill was armed, this write triggers the fill loop after the initial normal write.
        if self.dma_fill_armed {
            self.dma_fill_armed = false;
            self.execute_dma_fill(host, word);
        }
    }

    pub fn read_data(&mut self) -> u32 {
        self.pending = false;
        let result = self.read_buffer;
        if self.code & 0x11 == 0 {
            self.prefetch_read();
        }
        result
    }

    #[inline]
    fn push_ring(&mut self, word: u16) {
        self.fifo_ring[self.fifo_idx & 3] = word;
        self.fifo_idx = (self.fifo_idx + 1) & 3;
    }

    #[inline]
    fn next_addr(&mut self) {
        self.addr = (self.addr + self.reg[15] as u32) & 0xffff;
    }

    #[inline]
    fn commit_write(&mut self, target: u32, word: u16) {
        let index = ((self.addr >> 1) & 0x3f) as usize;
        match target {
            1 => {
                // At an odd address the two bytes are swapped.
                let word = if self.addr & 1 != 0 { word.swap_bytes() } else { word };
                self.write_vram(self.addr & !1, word.to_be_bytes());
            }
            3 => {
                let colour = word & 0x0eee;
                if self.cram[index] != colour {
                    self.cram[index] = colour;
                    self.cram_version = self.cram_version.wrapping_add(1);
                    self.version = self.version.wrapping_add(1);
                }
            }
            5 => {
                let scroll = word & 0x07ff;
                if self.vsram[index] != scroll {
                    self.vsram[index] = scroll;
                    self.version = self.version.wrapping_add(1);
                }
            }
            _ => {}
        }
        self.next_addr();
    }

    /// Writes a byte, or a word at an even address, to VRAM, and to the internal sprite table where the address lies in
    /// it.
    #[inline]
    fn write_vram<const N: usize>(&mut self, addr: u32, value: [u8; N]) {
        let addr = (addr & 0xffff) as usize;
        let place = &mut self.vram[addr..addr + N];
        let mut changed = place != value;
        if changed {
            place.copy_from_slice(&value);
            self.vram_changed = self.line_clock;
            self.tile_changed[addr >> 5] = self.line_clock;
        }
        // The copy holds 640 bytes (80 sprites) in H40, 512 bytes (64 sprites) in H32.
        let (base, size) = if self.h40() {
            (((self.reg[5] & 0x7e) as usize) << 9, 640)
        } else {
            (((self.reg[5] & 0x7f) as usize) << 9, 512)
        };
        let offset = addr.wrapping_sub(base);
        if offset < size {
            let place = &mut self.sat[offset..offset + N];
            if place != value {
                changed = true;
                place.copy_from_slice(&value);
                self.sorted = 0;
            }
        }
        self.version = self.version.wrapping_add(changed as u32);
    }

    /// Writes a word to VRAM as the 68000 would, for `Game::change`.
    pub fn put(&mut self, addr: u32, word: u16) {
        self.write_vram(addr & !1, word.to_be_bytes());
    }

    /// The registers that affect rendering, with all other bits cleared.
    pub fn picture_registers(&self) -> [u8; 19] {
        let mut r = [0; 19];
        r.copy_from_slice(&self.reg[..19]);
        r[0] &= !0x12; // H-Int enable, HV counter latch
        r[1] &= !0x30; // V-Int enable, DMA enable
        (r[8], r[9], r[10], r[14], r[15]) = (0, 0, 0, 0, 0);
        r
    }

    fn prefetch_read(&mut self) {
        let index = ((self.addr >> 1) & 0x3f) as usize;
        let ring = self.fifo_ring[self.fifo_idx & 3];
        let addr = (self.addr & 0xffff) as usize;
        let value = match self.code & 0x0f {
            0x00 => u16::from_be_bytes([self.vram[addr & 0xfffe], self.vram[addr | 1]]),
            0x04 => self.vsram[index] | (ring & 0xf800),
            0x08 => self.cram[index] | (ring & 0xf111),
            // Undocumented 8-bit VRAM read
            0x0c => u16::from_be_bytes([self.vram[0xc000], self.vram[addr]]),
            _ => return,
        };
        self.read_buffer = value as u32;
        self.next_addr();
    }

    /// When the last word in the FIFO leaves it.
    fn last_drain(&self) -> Option<i64> {
        self.fifo_drain[..self.fifo_count.min(4)].last().copied()
    }

    fn drain_fifo_to(&mut self, mclk: i64) {
        while self.fifo_count > 0 && self.fifo_drain[0] <= mclk {
            self.fifo_drain.copy_within(1.., 0);
            self.fifo_count -= 1;
        }
    }

    fn external_slots_per_line(&self) -> i64 {
        // The line before active display already has its access slots.
        // Active: measured (Kabuto, SpritesMind); blanking: measured by Mask of Destiny.
        match (self.status & STAT_VB == 0, self.h40()) {
            (true, true) => 18,
            (true, false) => 16,
            (false, true) => 204,
            (false, false) => 166,
        }
    }

    /// The length registers; 0 stands for 65536, as the length counts down past 0.
    fn dma_length(&self) -> i32 {
        match ((self.reg[20] as i32) << 8) | self.reg[19] as i32 {
            0 => 0x10000,
            len => len,
        }
    }

    fn dma_source_low(&self) -> u32 {
        ((self.reg[22] as u32) << 8) | self.reg[21] as u32
    }

    /// The length and source registers as a copy or fill leaves them.
    fn set_dma_registers(&mut self, len: i32, source_low: u32) {
        self.reg[19] = len as u8;
        self.reg[20] = (len >> 8) as u8;
        self.reg[21] = source_low as u8;
        self.reg[22] = (source_low >> 8) as u8;
    }

    fn trigger_dma<H: VdpHost>(&mut self, host: &mut H) {
        match self.reg[23] >> 6 {
            2 => {
                // VRAM fill: arm and set DMA busy immediately; starts on next Data Port write.
                self.dma_fill_armed = true;
                self.status |= STAT_DMA;
                return;
            }
            3 => {
                self.execute_dma_copy(host);
                return;
            }
            _ => {}
        }

        self.bus_dma_remaining = self.dma_length();
        self.bus_dma_target = self.code & 0x0f;
        self.bus_dma_high = ((self.reg[23] & 0x7f) as u32) << 17; // DMD0 = SA23, bits 5..0 = SA22..SA17
        self.bus_dma_low = self.dma_source_low();
        self.bus_dma_active = true;
        self.status |= STAT_DMA;

        let now = host.cpu_mclk();
        self.run_bus_dma_slice(host, now, self.line_start_mclk + MCLK_PER_LINE);
    }

    fn bus_dma_words_per_line(&self) -> i64 {
        let active = self.status & STAT_VB == 0;
        // VRAM takes 2 external slots a word; CRAM and VSRAM 1.
        match (self.bus_dma_target == 1, active, self.h40()) {
            (true, true, true) => 9,
            (true, true, false) => 8,
            (true, false, true) => 102,
            (true, false, false) => 83,
            (false, true, true) => 18,
            (false, true, false) => 16,
            (false, false, true) => 198,
            (false, false, false) => 161,
        }
    }

    fn run_bus_dma_slice<H: VdpHost>(&mut self, host: &mut H, start_mclk: i64, line_end_mclk: i64) {
        let words_per_line = self.bus_dma_words_per_line();
        let avail_mclk = (line_end_mclk - start_mclk).max(0);

        // No public source splits up the /BR->/BG->/BGACK startup: no extra time here beyond the slot transfer rate.
        // `needed` is the time, times words_per_line.
        let needed = self.bus_dma_remaining as i64 * MCLK_PER_LINE;
        let (count, end_mclk) = if needed <= avail_mclk * words_per_line {
            let rounded = (2 * needed + words_per_line) / (2 * words_per_line);
            (self.bus_dma_remaining, line_end_mclk.min(start_mclk + rounded))
        } else {
            let count = (avail_mclk * words_per_line / MCLK_PER_LINE) as i32;
            (count.min(self.bus_dma_remaining), start_mclk.max(line_end_mclk))
        };

        let target = self.bus_dma_target;
        for _ in 0..count {
            let word = host.dma_read16(self.bus_dma_high | (self.bus_dma_low << 1)) as u16;
            // 68000-bus DMA passes through the 4-word write FIFO.
            self.push_ring(word);
            self.commit_write(target, word);
            // 128 KB source wrap: only the lower 16 bits (registers $15 and $16) count up.
            self.bus_dma_low = (self.bus_dma_low + 1) & 0xffff;
        }

        self.bus_dma_remaining -= count;
        self.set_dma_registers(self.bus_dma_remaining, self.bus_dma_low);

        self.bus_dma_end = end_mclk;
        host.set_cpu_mclk(end_mclk);

        let finished = self.bus_dma_remaining == 0;
        if finished {
            self.code &= !0x20;
            if self.internal_dma_bytes == 0 && !self.dma_fill_armed {
                self.status &= !STAT_DMA;
            }
        }
        host.bus_dma_chunk(end_mclk, finished);
    }

    fn execute_dma_fill<H: VdpHost>(&mut self, host: &mut H, trigger_word: u16) {
        let len = self.dma_length();
        match self.code & 0x0f {
            1 => {
                // Writes the upper byte to addr ^ 1. It updates the internal sprite table, as CPU and DMA writes do in
                // general; no public test covers a fill.
                for _ in 0..len {
                    self.write_vram(self.addr ^ 1, [(trigger_word >> 8) as u8]);
                    self.next_addr();
                }
            }
            target @ (3 | 5) => {
                // Undocumented CRAM / VSRAM fill: writes next available FIFO entry.
                let word = self.fifo_ring[self.fifo_idx & 3];
                for _ in 0..len {
                    self.commit_write(target, word);
                }
            }
            _ => {}
        }

        self.set_dma_registers(0, self.dma_source_low() + len as u32);
        self.code &= !0x20;

        // The initial 16-bit write consumes its slots before the fill loop begins.
        self.internal_dma_is_copy = false;
        let fill_start = self.last_drain().unwrap_or_else(|| host.cpu_mclk());
        self.schedule_internal_dma_busy(len as i64, fill_start);
    }

    fn execute_dma_copy<H: VdpHost>(&mut self, host: &mut H) {
        let len = self.dma_length();
        let mut src = self.dma_source_low();

        // Both source and destination use addr ^ 1. A copy updates the internal sprite table, as CPU and DMA writes do
        // in general; no public test covers it.
        for _ in 0..len {
            let value = self.vram[((src ^ 1) & 0xffff) as usize];
            self.write_vram(self.addr ^ 1, [value]);
            src = (src + 1) & 0xffff;
            self.next_addr();
        }

        self.set_dma_registers(0, src);
        self.code &= !0x20;

        self.internal_dma_is_copy = true;
        self.schedule_internal_dma_busy(len as i64, host.cpu_mclk());
    }

    /// The 68000 keeps running during a fill or a copy: only the busy flag lasts.
    fn schedule_internal_dma_busy(&mut self, bytes: i64, start_mclk: i64) {
        let rate = self.internal_dma_rate_per_line();
        let line_end = self.line_start_mclk + MCLK_PER_LINE;
        let line_remaining = rate * (line_end - start_mclk).max(0) / MCLK_PER_LINE;
        self.status |= STAT_DMA;
        if bytes <= line_remaining {
            self.internal_dma_bytes = 0;
            self.internal_dma_end_mclk = start_mclk + ceil_div(bytes * MCLK_PER_LINE, rate);
        } else {
            self.internal_dma_bytes = bytes - line_remaining;
            self.internal_dma_end_mclk = line_end;
        }
    }

    fn internal_dma_rate_per_line(&self) -> i64 {
        // Fill: 1 byte a slot; copy: 2 slots a byte.
        let slots = self.external_slots_per_line();
        if self.internal_dma_is_copy {
            slots >> 1
        } else {
            slots
        }
    }

    /// The four bytes of VRAM at `at` (a tile's row), the first highest.
    #[inline]
    pub fn vram_row(&self, at: usize) -> u32 {
        let at = at & 0xfffc;
        u32::from_be_bytes([self.vram[at], self.vram[at | 1], self.vram[at | 2], self.vram[at | 3]])
    }

    /// Y, size and link of sprite `index` from the internal sprite table: bits 31-16, 15-8 and 6-0.
    #[inline]
    pub fn sprite_head(&self, index: i32) -> u32 {
        let at = (index * 8) as usize & 0x3f8;
        u32::from_be_bytes([self.sat[at], self.sat[at | 1], self.sat[at | 2], self.sat[at | 3]])
    }

    /// The sprites shown on the current line, the first in front; none while the display is off.
    pub fn line_sprites(&self) -> &[LineSprite] {
        &self.line_sprites[..self.line_sprite_count.min(MAX_PER_LINE)]
    }

    /// Follows the sprite list and records which sprites lie on the lines of one block.
    fn sort_sprites(&mut self, block: i32) {
        self.sorted |= 1 << block;
        let first = block * SORTED_LINES;
        self.sprites_on_count[first as usize..][..SORTED_LINES as usize].fill(0);
        let max_sprites = if self.h40() { 80 } else { 64 };
        let mut index = 0;
        for _ in 0..max_sprites {
            let head = self.sprite_head(index);
            let top = (head >> 16 & 0x1ff) as i32 - 128;
            let end = top + (head >> 8 & 3) as i32 * 8 + 8;
            for y in top.max(first)..end.min(first + SORTED_LINES) {
                let count = &mut self.sprites_on_count[y as usize];
                if let Some(place) = self.sprites_on[y as usize].get_mut(*count as usize) {
                    *place = index as u8;
                    *count += 1;
                }
            }
            index = (head & 0x7f) as i32;
            if index == 0 || index >= max_sprites {
                break;
            }
        }
    }

    /// Scans the sprites of line `y`: sets the overflow and collision flags and collects those to draw.
    fn scan_sprites(&mut self, y: i32) {
        self.line_sprite_count = 0;
        // When DISP = 0, the sprite pipeline does not run and the line buffer is neither read nor cleared.
        // No public source settles these three: DISP = 0 does not clear already-set SOVR/SCOL; off-screen overlaps
        // and shadow/highlight operators trigger SCOL; H32 X = 0 masking uses the same cache-slot rule as H40.
        if self.reg[1] & 0x40 == 0 {
            return;
        }
        let block = y / SORTED_LINES;
        if self.sorted >> block & 1 == 0 {
            self.sort_sprites(block);
        }

        let h40 = self.h40();
        let max_per_line = if h40 { MAX_PER_LINE } else { 16 };
        let table = (self.reg[5] & if h40 { 0x7e } else { 0x7f }) as usize * 512;

        let mut pixels_left = if h40 { 320 } else { 256 };
        let mut saw_non_zero_x = self.prev_line_last_x_non_zero;
        // What is drawn is masked by this line's sprites alone.
        let mut drawn_non_zero_x = false;
        let mut drawn_masked = false;
        let mut last_sprite_x_non_zero = false;
        // The number of sprites drawn before the masking one, the columns they touch, and the columns two of them
        // touch.
        let mut unmasked = 0;
        let mut masked = false;
        let mut touched = 0;
        let mut shared = 0;

        for n in 0..self.sprites_on_count[y as usize] as usize {
            if n >= max_per_line {
                self.status |= STAT_SOVR;
                break;
            }
            let index = self.sprites_on[y as usize][n] as i32;
            let head = self.sprite_head(index);
            let row = y + 128 - ((head >> 16) & 0x1ff) as i32;
            let size = ((head >> 8) & 0xff) as i32;

            // Phase 2: tile and attributes, and X, from VRAM.
            let tail = self.vram_row(table + index as usize * 8 + 4);
            let attr = (tail >> 16) as i32;
            let raw_x = (tail & 0x1ff) as i32;

            // Sprite masking (X = 0): no pixels if a sprite before had X != 0, while the tile and
            // pixel budget still counts.
            last_sprite_x_non_zero = raw_x != 0;
            masked |= raw_x == 0 && saw_non_zero_x;
            saw_non_zero_x |= last_sprite_x_non_zero;
            drawn_masked |= raw_x == 0 && drawn_non_zero_x;
            drawn_non_zero_x |= last_sprite_x_non_zero;

            let cells_h = ((size >> 2) & 3) + 1;
            if cells_h * 8 > pixels_left {
                self.status |= STAT_SOVR;
            }
            // `pixels_left` is always whole cells.
            let cells = cells_h.min(pixels_left >> 3);
            pixels_left -= cells * 8;

            if !drawn_masked {
                self.line_sprites[self.line_sprite_count] = LineSprite { x: raw_x, row, size, attr, cells };
                self.line_sprite_count += 1;
            }
            if !masked {
                unmasked = self.line_sprite_count;
                let columns = columns(raw_x, cells);
                shared |= touched & columns;
                touched |= columns;
            }
            if pixels_left <= 0 {
                break;
            }
        }

        // Trailing unused tile slots behave as dummy X = 0 sprites (Kabuto Phase 3).
        self.prev_line_last_x_non_zero = pixels_left == 0 && last_sprite_x_non_zero;

        if shared != 0 && self.status & STAT_SCOL == 0 && self.sprites_collide(unmasked, shared) {
            self.status |= STAT_SCOL;
        }
    }

    /// Whether two of the line's first `count` sprites have an opaque pixel at the same place. This can happen only
    /// in the columns `shared` (see `columns`).
    fn sprites_collide(&self, count: usize, shared: u64) -> bool {
        // A bit per opaque pixel, eight pixels a word, the leftmost highest.
        let mut marks = [0u32; 64];
        for &LineSprite { x, row, size, attr, cells } in &self.line_sprites[..count] {
            if columns(x, cells) & shared == 0 {
                continue;
            }
            let cells_h = ((size >> 2) & 3) + 1;
            let cells_v = (size & 3) + 1;
            let row = if attr & 0x1000 != 0 { cells_v * 8 - 1 - row } else { row };
            let h_flip = attr & 0x0800 != 0;
            for c in 0..cells {
                let t = ((attr & 0x7ff) + (if h_flip { cells_h - 1 - c } else { c }) * cells_v + (row >> 3)) & 0x7ff;
                let bits = self.vram_row(((t << 5) + ((row & 7) << 2)) as usize);
                if bits == 0 {
                    continue;
                }
                let mut solid = (bits | (bits >> 1) | (bits >> 2) | (bits >> 3)) & 0x1111_1111;
                if h_flip {
                    solid = mirrored(solid);
                }
                let x = x + c * 8;
                let shift = (x & 7) << 2;
                let here = ((x >> 3) & 63) as usize;
                let next = (here + 1) & 63;
                let in_here = solid >> shift;
                let in_next = (solid << 4) << (28 - shift); // 0 when the cell lies on the grid
                if (marks[here] & in_here) | (marks[next] & in_next) != 0 {
                    return true;
                }
                marks[here] |= in_here;
                marks[next] |= in_next;
            }
        }
        false
    }
}

fn mclk_to_h9_h32(line_mclk: i32) -> i32 {
    match line_mclk / 10 {
        px @ ..=29 => 0x10a + px,
        px @ 30..=75 => 0x1d2 + (px - 30),
        px => px - 76,
    }
}

fn mclk_to_h9_h40(line_mclk: i32) -> i32 {
    match line_mclk {
        ..=279 => 0x14a + (line_mclk >> 3),
        280..=311 => 0x1c9 + ((line_mclk - 280) >> 3),
        // The last pixel that has begun.
        312..=635 => 0x1cd + H40_HSYNC_MCLK[1..33].iter().filter(|&&start| start <= line_mclk - 312).count() as i32,
        636..=779 => 0x1ee + ((line_mclk - 636) >> 3),
        _ => (line_mclk - 780) >> 3,
    }
}

impl Vdp {
    /// Whether the chip can go on with the values of a state just loaded.
    pub(crate) fn fits(&self) -> bool {
        [262, 313].contains(&self.lines_per_frame) && [224, 240].contains(&self.picture_lines) && self.fifo_count <= 4
    }
}

crate::state::keep!(Vdp:
    reg, vram, cram, vsram, sat, status, line, picture_lines, lines_per_frame, pal,
    status_read_delay, line_start_mclk, pending, code, addr, read_buffer, hv_latched, vint_pending,
    hint_pending, hint_counter, fifo_drain, fifo_count, fifo_ring, fifo_idx, dma_fill_armed,
    bus_dma_remaining, bus_dma_target, bus_dma_high, bus_dma_low, bus_dma_end, bus_dma_active,
    internal_dma_bytes, internal_dma_end_mclk, internal_dma_is_copy, prev_line_last_x_non_zero
);
