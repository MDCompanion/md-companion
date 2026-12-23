// Xicor X24C01 128 x 8 two-wire serial EEPROM ("Mode 1": 7-bit word address + R/W bit
// directly in the first byte after START), written from the Xicor X24C01 datasheet. Pure.
//
// Datasheet protocol summary (Xicor X24C01, 1024-bit CMOS serial E2PROM):
// - Clock/data validity: SDA may change only while SCL is LOW; transitions on SDA while
//   SCL is HIGH signal START (HIGH -> LOW) or STOP (LOW -> HIGH).
// - First byte after START: bits 7..1 carry the 7-bit word address A6..A0 (MSB first),
//   bit 0 is R/W_bar (0 = write, 1 = read). The chip drives SDA LOW on the 9th clock (ACK).
// - Byte Write / 4-Byte Page Write: up to four data bytes follow the write address byte,
//   each acknowledged on the 9th clock. After each received byte the low two address bits
//   (A1..A0) increment while the upper five page bits (A6..A2) stay fixed, rolling over
//   within the 4-byte page if more than four bytes are sent. STOP commits the latched page
//   bytes to the 128-byte array and returns to standby.
// - Byte Read / Sequential Read: after acknowledging the read address byte, the chip
//   shifts out eight data bits MSB first (updating SDA on SCL falling edges so data is
//   stable across SCL HIGH). On the 9th clock, master ACK (SDA LOW) increments all seven
//   address bits (wrapping 127 -> 0) and continues with the next byte; master NACK
//   (SDA HIGH) or STOP ends the read.

/** Which bits of the cartridge EEPROM register carry SCL and SDA. */
export type EepromLines = "sega" | "ea";

const PIN_MAP: Record<EepromLines, { scl: number; sda: number }> = {
  sega: { scl: 1, sda: 0 },
  ea: { scl: 6, sda: 7 },
};

const STORAGE_SIZE = 128;
const PAGE_SIZE = 4;

export type EepromPhase = "standby" | "address" | "addressAck" | "write" | "writeAck" | "read" | "readAck";

export interface EepromState {
  /** Tells this layout from the older snapshot shape. */
  format: 2;
  clockLine: number;
  dataLine: number;
  phase: EepromPhase;
  wordAddr: number;
  readOp: boolean;
  shifter: number;
  bitsDone: number;
  sdaOut: number;
  masterAck: boolean;
  pageLatch: number[];
  pageMask: number;
}

/** The older snapshot shape, still read from old saved states. */
interface LegacyEepromState {
  scl: number;
  sda: number;
  oldScl?: number;
  oldSda?: number;
  cycles?: number;
  rw?: number;
  address?: number;
  buffer?: number;
  state?: number;
}

export class SerialEeprom {
  /** The 128 bytes of nonvolatile storage (erased state is $FF). */
  readonly bytes: Uint8Array;

  private readonly sclBit: number;
  private readonly sdaBit: number;

  private clockLine = 1;
  private dataLine = 1;
  private phase: EepromPhase = "standby";
  private wordAddr = 0;
  private readOp = false;
  private shifter = 0;
  private bitsDone = 0;
  private sdaOut = 1;
  private masterAck = false;
  private readonly pageLatch = new Uint8Array(PAGE_SIZE);
  private pageMask = 0;

  constructor(lines: EepromLines, storage?: Uint8Array) {
    const pins = PIN_MAP[lines];
    this.sclBit = pins.scl;
    this.sdaBit = pins.sda;
    this.bytes = storage ?? new Uint8Array(STORAGE_SIZE).fill(0xff);
  }

  /**
   * Applies a register write carrying new SCL and SDA levels on the board's pins.
   * Returns true when one or more bytes were committed to storage.
   */
  shift(raw: number): boolean {
    const prevClk = this.clockLine;
    const prevDat = this.dataLine;
    const clk = (raw >> this.sclBit) & 1;
    const dat = (raw >> this.sdaBit) & 1;
    this.clockLine = clk;
    this.dataLine = dat;

    // SDA transitions while SCL stays HIGH define START and STOP conditions.
    if (prevClk === 1 && clk === 1) {
      if (prevDat === 1 && dat === 0) {
        // START (or repeated START): discard any uncommitted write latch and expect address byte.
        this.phase = "address";
        this.shifter = 0;
        this.bitsDone = 0;
        this.readOp = false;
        this.sdaOut = 1;
        this.pageMask = 0;
        return false;
      }
      if (prevDat === 0 && dat === 1) {
        // STOP: commit any latched page-write bytes and return to standby.
        const committed = this.commitPage();
        this.phase = "standby";
        this.shifter = 0;
        this.bitsDone = 0;
        this.sdaOut = 1;
        return committed;
      }
      return false;
    }

    // SCL rising edge: sample incoming data or master ACK/NACK.
    if (prevClk === 0 && clk === 1) {
      switch (this.phase) {
        case "address":
          this.shifter = ((this.shifter << 1) | dat) & 0xff;
          this.bitsDone++;
          if (this.bitsDone === 8) {
            this.wordAddr = (this.shifter >> 1) & 0x7f;
            this.readOp = (this.shifter & 1) === 1;
          }
          break;
        case "write":
          this.shifter = ((this.shifter << 1) | dat) & 0xff;
          this.bitsDone++;
          if (this.bitsDone === 8) {
            const slot = this.wordAddr & (PAGE_SIZE - 1);
            this.pageLatch[slot] = this.shifter;
            this.pageMask |= 1 << slot;
            // X24C01 Page Write: increment A1..A0, keep A6..A2 fixed (wraps within 4-byte page).
            this.wordAddr = (this.wordAddr & ~3) | ((this.wordAddr + 1) & 3);
          }
          break;
        case "readAck":
          // Master pulls SDA LOW on the 9th clock to request the next sequential byte.
          this.masterAck = dat === 0;
          break;
        default:
          break;
      }
      return false;
    }

    // SCL falling edge: update chip-driven SDA output while SCL is LOW.
    if (prevClk === 1 && clk === 0) {
      switch (this.phase) {
        case "address":
          if (this.bitsDone === 8) {
            this.phase = "addressAck";
            this.sdaOut = 0;
          }
          break;
        case "addressAck":
          if (this.readOp) {
            this.beginReadByte();
          } else {
            this.phase = "write";
            this.shifter = 0;
            this.bitsDone = 0;
            this.sdaOut = 1;
          }
          break;
        case "write":
          if (this.bitsDone === 8) {
            this.phase = "writeAck";
            this.sdaOut = 0;
          }
          break;
        case "writeAck":
          this.phase = "write";
          this.shifter = 0;
          this.bitsDone = 0;
          this.sdaOut = 1;
          break;
        case "read":
          this.bitsDone++;
          if (this.bitsDone < 8) {
            this.sdaOut = (this.shifter >> (7 - this.bitsDone)) & 1;
          } else {
            // Release SDA so the master can send ACK (0) or NACK (1) on the 9th clock.
            this.phase = "readAck";
            this.sdaOut = 1;
            this.masterAck = false;
          }
          break;
        case "readAck":
          if (this.masterAck) {
            // X24C01 Sequential Read: increment all 7 address bits, rolling over 127 -> 0.
            this.wordAddr = (this.wordAddr + 1) & 0x7f;
            this.beginReadByte();
          } else {
            this.phase = "standby";
            this.sdaOut = 1;
          }
          break;
        default:
          break;
      }
    }

    return false;
  }

  /** Byte presented on the cartridge EEPROM register (chip's SDA level on the board's data bit). */
  output(): number {
    return this.sdaOut << this.sdaBit;
  }

  snapshot(): EepromState {
    return {
      format: 2,
      clockLine: this.clockLine,
      dataLine: this.dataLine,
      phase: this.phase,
      wordAddr: this.wordAddr,
      readOp: this.readOp,
      shifter: this.shifter,
      bitsDone: this.bitsDone,
      sdaOut: this.sdaOut,
      masterAck: this.masterAck,
      pageLatch: Array.from(this.pageLatch),
      pageMask: this.pageMask,
    };
  }

  restore(saved: EepromState | LegacyEepromState): void {
    if (saved && typeof saved === "object" && "format" in saved && saved.format === 2) {
      this.clockLine = saved.clockLine & 1;
      this.dataLine = saved.dataLine & 1;
      this.phase = saved.phase;
      this.wordAddr = saved.wordAddr & 0x7f;
      this.readOp = Boolean(saved.readOp);
      this.shifter = saved.shifter & 0xff;
      this.bitsDone = saved.bitsDone;
      this.sdaOut = saved.sdaOut & 1;
      this.masterAck = Boolean(saved.masterAck);
      this.pageLatch.fill(0);
      for (let i = 0; i < PAGE_SIZE && i < saved.pageLatch.length; i++) {
        this.pageLatch[i] = saved.pageLatch[i] & 0xff;
      }
      this.pageMask = saved.pageMask & 0x0f;
      return;
    }

    // An older snapshot (has scl/sda/oldScl/oldSda/cycles/rw/address/buffer/state, no format: 2):
    // enter standby preserving line levels and leaving the 128 stored bytes untouched.
    const legacy = saved as LegacyEepromState;
    this.clockLine = (legacy?.scl ?? 1) & 1;
    this.dataLine = (legacy?.sda ?? 1) & 1;
    this.phase = "standby";
    this.wordAddr = (legacy?.address ?? 0) & 0x7f;
    this.readOp = false;
    this.shifter = 0;
    this.bitsDone = 0;
    this.sdaOut = 1;
    this.masterAck = false;
    this.pageLatch.fill(0);
    this.pageMask = 0;
  }

  private beginReadByte(): void {
    this.phase = "read";
    this.shifter = this.bytes[this.wordAddr];
    this.bitsDone = 0;
    this.sdaOut = (this.shifter >> 7) & 1;
  }

  private commitPage(): boolean {
    if (this.pageMask === 0) return false;
    const base = this.wordAddr & ~3;
    for (let i = 0; i < PAGE_SIZE; i++) {
      if (this.pageMask & (1 << i)) {
        this.bytes[base | i] = this.pageLatch[i];
      }
    }
    this.pageMask = 0;
    return true;
  }
}
