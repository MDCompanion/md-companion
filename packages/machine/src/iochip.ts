// Sega Mega Drive / Genesis control pads (3-button and 6-button), I/O chip ($A10001-$A1001F),
// and cartridge save-memory switch address decoder ($A130F1). Pure.
//
// Written from public hardware documentation:
// - Plutiedev (plutiedev.com/io-ports, /controllers, /io-pinout, /saving-sram, /a130xx-usage)
// - Sega Retro (Six_Button_Control_Pad, Control_Pad_(Mega_Drive), Sega_Mega_Drive/Memory_map,
//   Sega_Mega_Drive/Control_pad_inputs, SSFII_Genesis_Technical_Information_(2000-07-26))
// - Charles MacDonald's gen-hw.txt / Sega Genesis Technical Overview I/O register tables.

/**
 * 6-button pad timeout in master clocks: ~1.5 ms (Sega Retro Six_Button_Control_Pad).
 * At NTSC master clock 53,693,175 Hz, 1.5 ms is 80,540 master clocks (~1.51 ms at PAL 53.203 MHz).
 */
export const PAD_TIMEOUT_MCLK = Math.round(53_693_175 * 0.0015);

/** Version tag distinguishing this class's 6-element snapshot from legacy 4-element states. */
const PAD_SNAPSHOT_TAG = 2;

/** Bit masks in the app's 12-bit `buttons` field (bit 0 = Up .. bit 11 = Mode). */
const BTN_MODE = 1 << 11;

/**
 * A Sega 3-button or 6-button control pad connected to one controller port.
 *
 * `buttons` holds pressed buttons as active-high bits:
 *   0:Up, 1:Down, 2:Left, 3:Right, 4:B, 5:C, 6:A, 7:Start, 8:Z, 9:Y, 10:X, 11:Mode.
 *
 * Hardware pin layout returned by `pins()` (active-low on bits 0..5, bit 6 = TH):
 *   3-button (and 6-button cycles 1..5):
 *     TH=1: 1, C, B, Right, Left, Down, Up
 *     TH=0: 0, Start, A, 0, 0, Down, Up
 *   6-button extended cycles (after 3 rapid TH high-to-low transitions within ~1.5 ms):
 *     Cycle 6 (3rd low):  0, Start, A, 0, 0, 0, 0   (6-button presence signature)
 *     Cycle 7 (4th high): 1, C, B, Mode, X, Y, Z
 *     Cycle 8 (4th low):  0, Start, A, 1, 1, 1, 1
 *   Counter wraps back to cycle 1 on the next TH rising edge, or resets after ~1.5 ms idle.
 */
export class ControlPad {
  sixButton: boolean;
  /** Currently held buttons (bits 0..11, 1 = pressed). */
  buttons = 0;

  private readonly now: () => number;
  /** Current TH select line level (pulled HIGH at power-on while port pin 6 is an input). */
  private thHigh = true;
  /** Number of TH high-to-low transitions in the current 8-cycle 6-button window (0..4). */
  private lowCount = 0;
  /** Master clock of the most recent TH edge (-1 before any edge). */
  private lastEdgeMclk = -1;
  /** Set when Mode is held during power-on reset, locking a 6-button pad to 3-button mode. */
  private compat3Button = false;

  constructor(sixButton: boolean, now: () => number) {
    this.sixButton = sixButton;
    this.now = now;
  }

  /**
   * Power-on reset: clears the 6-button sequence and latches 3-button compatibility mode
   * if Mode is held at power-on (plutiedev.com/controllers, Six_Button_Control_Pad).
   */
  reset(): void {
    this.thHigh = true;
    this.lowCount = 0;
    this.lastEdgeMclk = -1;
    this.compat3Button = this.sixButton && (this.buttons & BTN_MODE) !== 0;
  }

  /** Console drives the pad's TH (select) line high or low. */
  select(th: boolean): void {
    const tick = this.now();
    this.expireIfIdle(tick);
    if (th === this.thHigh) return;

    if (this.thHigh && !th) {
      // Falling edge (1 -> 0): advances to the next low half of the 8-cycle sequence.
      this.lowCount = this.lowCount < 4 ? this.lowCount + 1 : 1;
    } else if (!this.thHigh && th) {
      // Rising edge (0 -> 1): after cycle 8 (4th low), counter automatically wraps to cycle 1.
      if (this.lowCount >= 4) this.lowCount = 0;
    }

    this.thHigh = th;
    this.lastEdgeMclk = tick;
  }

  /**
   * The seven port pins (bit 6 = TH, bits 0..5 = active-low button lines) as driven by the pad.
   */
  pins(): number {
    this.expireIfIdle(this.now());
    const useSix = this.sixButton && !this.compat3Button;

    if (this.thHigh) {
      if (useSix && this.lowCount === 3) {
        // Cycle 7 (4th high, after the 3rd low): 1, C, B, Mode, X, Y, Z.
        const bc = this.buttons & 0x30;
        const mxyz = (this.buttons >> 8) & 0x0f;
        return 0x40 | (~(bc | mxyz) & 0x3f);
      }
      // Cycles 1, 3, 5 (and all 3-button high reads): 1, C, B, Right, Left, Down, Up.
      return 0x40 | (~this.buttons & 0x3f);
    }

    // TH is low: bit 5 = ~Start (buttons bit 7), bit 4 = ~A (buttons bit 6).
    const startA = (~this.buttons >> 2) & 0x30;
    if (useSix) {
      if (this.lowCount === 3) return startA; // Cycle 6: 0, Start, A, 0, 0, 0, 0
      if (this.lowCount === 4) return startA | 0x0f; // Cycle 8: 0, Start, A, 1, 1, 1, 1
    }
    // Cycles 2, 4 (and all 3-button low reads): 0, Start, A, 0, 0, Down, Up.
    return startA | (~this.buttons & 0x03);
  }

  /**
   * Serializes pad state as a 6-element v2 array:
   * `[tag=2, buttons, thHigh, lowCount, lastEdgeMclk, compat3Button]`.
   */
  snapshot(): number[] {
    return [PAD_SNAPSHOT_TAG, this.buttons & 0xfff, this.thHigh ? 1 : 0, this.lowCount, this.lastEdgeMclk, this.compat3Button ? 1 : 0];
  }

  /**
   * Restores pad state from either the 6-element v2 format (`state.length === 6 && state[0] === 2`)
   * or the legacy 4-element format `[buttons, th, counter, last]` (preserving buttons
   * and TH level, and resetting the 6-button sequence to its first step).
   */
  restore(state: number[]): void {
    if (state.length === 6 && state[0] === PAD_SNAPSHOT_TAG) {
      this.buttons = state[1] & 0xfff;
      this.thHigh = state[2] !== 0;
      this.lowCount = Math.max(0, Math.min(4, state[3] | 0));
      this.lastEdgeMclk = state[4];
      this.compat3Button = state[5] !== 0;
      return;
    }

    // Legacy 4-element state: [buttons, th (0x40 or 0), counter, last].
    this.buttons = (state[0] ?? 0) & 0xfff;
    this.thHigh = (state[1] ?? 0x40) !== 0;
    this.lowCount = 0;
    this.lastEdgeMclk = -1;
    this.compat3Button = false;
  }

  private expireIfIdle(tick: number): void {
    if (this.lastEdgeMclk >= 0 && tick - this.lastEdgeMclk > PAD_TIMEOUT_MCLK) {
      this.lowCount = 0;
      this.lastEdgeMclk = -1;
    }
  }
}

// ---- I/O chip ($A10001-$A1001F, odd byte addresses, offset = (address >> 1) & 15) ----

const REG_VERSION = 0;
const REG_DATA1 = 1;
const REG_DATA2 = 2;
const REG_DATA_EXT = 3;
const REG_CTRL1 = 4;
const REG_CTRL2 = 5;
const REG_CTRL_EXT = 6;
const REG_TX1 = 7;
const REG_RX1 = 8;
const REG_SCTRL1 = 9;
const REG_TX2 = 10;
const REG_RX2 = 11;
const REG_SCTRL2 = 12;
const REG_TX_EXT = 13;
const REG_RX_EXT = 14;
const REG_SCTRL_EXT = 15;

/** Unconnected port pins float high via pull-up resistors (bits 0..6 = 1). */
const UNCONNECTED_PINS = 0x7f;

/**
 * Sega Mega Drive / Genesis I/O chip: the 16 byte registers at $A10001-$A1001F (odd addresses).
 *
 * Register layout (offset = (address >> 1) & 15):
 *   0: Version (RO)
 *   1..3: Port 1, Port 2, Expansion DATA (bits 0..6 per CTRL direction; bit 7 latched)
 *   4..6: Port 1, Port 2, Expansion CTRL (bits 0..6: 0=in, 1=out; bit 7: TH-int enable)
 *   7, 10, 13: TxData (R/W, power-on $FF)
 *   8, 11, 14: RxData (RO, power-on $00)
 *   9, 12, 15: S-Ctrl (bits 7..3 R/W, bits 2..0 RO status, power-on $00)
 */
export class IoChip {
  private readonly regs = new Uint8Array(16);
  private readonly pads: [ControlPad, ControlPad];

  constructor(version: number, pads: [ControlPad, ControlPad]) {
    this.pads = pads;
    this.regs[REG_VERSION] = version & 0xff;
    this.regs[REG_TX1] = 0xff;
    this.regs[REG_TX2] = 0xff;
    this.regs[REG_TX_EXT] = 0xff;
  }

  /** Reads one of the 16 I/O chip registers (`offset = (address >> 1) & 15`). */
  read(offset: number): number {
    const reg = offset & 15;
    switch (reg) {
      case REG_DATA1:
        return this.readDataPort(REG_DATA1, REG_CTRL1, this.pads[0].pins());
      case REG_DATA2:
        return this.readDataPort(REG_DATA2, REG_CTRL2, this.pads[1].pins());
      case REG_DATA_EXT:
        return this.readDataPort(REG_DATA_EXT, REG_CTRL_EXT, UNCONNECTED_PINS);
      default:
        return this.regs[reg];
    }
  }

  /** Writes one of the 16 I/O chip registers (`offset = (address >> 1) & 15`). */
  write(offset: number, value: number): void {
    const reg = offset & 15;
    const byte = value & 0xff;
    switch (reg) {
      case REG_VERSION:
      case REG_RX1:
      case REG_RX2:
      case REG_RX_EXT:
        // Version and serial receive registers are read-only.
        return;
      case REG_DATA1:
        this.regs[REG_DATA1] = byte;
        this.driveSelect(0, REG_DATA1, REG_CTRL1);
        return;
      case REG_DATA2:
        this.regs[REG_DATA2] = byte;
        this.driveSelect(1, REG_DATA2, REG_CTRL2);
        return;
      case REG_DATA_EXT:
        this.regs[REG_DATA_EXT] = byte;
        return;
      case REG_CTRL1:
        this.regs[REG_CTRL1] = byte;
        this.driveSelect(0, REG_DATA1, REG_CTRL1);
        return;
      case REG_CTRL2:
        this.regs[REG_CTRL2] = byte;
        this.driveSelect(1, REG_DATA2, REG_CTRL2);
        return;
      case REG_CTRL_EXT:
      case REG_TX1:
      case REG_TX2:
      case REG_TX_EXT:
        this.regs[reg] = byte;
        return;
      case REG_SCTRL1:
      case REG_SCTRL2:
      case REG_SCTRL_EXT:
        // Bits 7..3 are writable (baud, TR/TL serial mode, Rx IRQ); bits 2..0 are RO status.
        this.regs[reg] = byte & 0xf8;
        return;
    }
  }

  /** Returns a copy of the 16 register bytes (matching the existing saved-state layout). */
  snapshot(): Uint8Array {
    return this.regs.slice();
  }

  restore(bytes: Uint8Array): void {
    this.regs.set(bytes.subarray(0, 16));
  }

  private readDataPort(dataReg: number, ctrlReg: number, devicePins: number): number {
    const ctrl = this.regs[ctrlReg];
    const data = this.regs[dataReg];
    const outMask = ctrl & 0x7f;
    const inMask = ~ctrl & 0x7f;
    // Bit 7 latches the last written value (Control_Pad_(Mega_Drive)); pins 0..6 follow CTRL.
    return (data & (0x80 | outMask)) | (devicePins & inMask);
  }

  private driveSelect(port: 0 | 1, dataReg: number, ctrlReg: number): void {
    // When bit 6 is configured as input (0), TH floats HIGH; when output (1), DATA bit 6 drives it.
    const thHigh = (this.regs[ctrlReg] & 0x40) === 0 || (this.regs[dataReg] & 0x40) !== 0;
    this.pads[port].select(thHigh);
  }
}

/**
 * True for the cartridge save-memory switch register in the $A130xx /TIME area:
 * bit 0 maps save RAM in place of ROM at $200000-$3FFFFF, bit 1 write-protects it.
 *
 * Uses the narrowest address documented in Sega's SSF2 technical note, Sega Retro's memory map,
 * and Plutiedev's SRAM guide ($A130F1, the odd byte of $A130F0-$A130F1).
 */
export function isSaveMemorySwitch(address: number): boolean {
  return (address & 0xffffff) === 0xa130f1;
}
