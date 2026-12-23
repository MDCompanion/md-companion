// SN76489 tone generator as built into the Genesis video chip (the Sega variant). Pure.
//
// Three square-wave channels with a 10-bit period each, one noise channel driven by a 16-bit
// shift register (feedback from bits 0 and 3 for white noise, bit 0 alone for periodic noise),
// and a 4-bit attenuator per channel, 2 dB per step, 15 = silent.
//
// The chip is clocked at master clock / 15 (3.58 MHz) and divides that by 16 internally:
// `tick()` is one step of that divided clock (223.7 kHz). A tone of period N flips its output
// every N ticks, so its frequency is 3,579,545 / (32 * N) Hz.

/** Master clocks per internal step of the chip: 15 (its input clock) times 16. */
export const PSG_MCLK_PER_TICK = 15 * 16;

/** Output level for each attenuation value: 2 dB per step, 15 is off. Full level = 1. */
const LEVEL = new Float64Array(16);
for (let i = 0; i < 15; i++) LEVEL[i] = 10 ** ((-2 * i) / 20);
LEVEL[15] = 0;

export interface PsgState {
  period: number[];
  atten: number[];
  counter: number[];
  high: number[];
  lfsr: number;
  noiseCtl: number;
  latch: number;
}

export class Psg {
  /** Tone periods of channels 0-2 (10 bits). */
  readonly period = new Int32Array(3);
  /** Attenuation of channels 0-3 (3 is noise). */
  readonly atten = new Int32Array(4).fill(15);
  /** Bytes written so far. */
  writes = 0;
  /** Current output, 0 to 4 (the four channels added, each 0 to 1). */
  out = 0;

  private readonly counter = new Int32Array(4);
  /** Whether each tone's (and the noise clock's) square wave is in its high half. */
  private readonly high = new Int32Array(4);
  private lfsr = 0x8000;
  private noiseCtl = 0;
  private latch = 0;

  reset(): void {
    this.period.fill(0);
    this.atten.fill(15);
    this.counter.fill(0);
    this.high.fill(0);
    this.lfsr = 0x8000;
    this.noiseCtl = 0;
    this.latch = 0;
    this.out = 0;
  }

  /**
   * One byte from the bus. With bit 7 set it selects a register (bits 6-5 channel, bit 4:
   * 1 = attenuation, 0 = tone or noise) and gives its low 4 bits; with bit 7 clear it gives
   * the upper 6 bits of the tone period last selected (or rewrites a 4-bit register).
   */
  write(v: number): void {
    this.writes++;
    if (v & 0x80) this.latch = (v >> 4) & 7;
    const channel = this.latch >> 1;
    if (this.latch & 1) {
      this.atten[channel] = v & 0x0f;
    } else if (channel === 3) {
      this.noiseCtl = v & 7;
      this.lfsr = 0x8000;
    } else if (v & 0x80) {
      this.period[channel] = (this.period[channel] & 0x3f0) | (v & 0x0f);
    } else {
      this.period[channel] = (this.period[channel] & 0x00f) | ((v & 0x3f) << 4);
    }
    this.mix();
  }

  /** One step of the chip's divided clock. */
  tick(): void {
    const counter = this.counter;
    const high = this.high;
    for (let ch = 0; ch < 3; ch++) {
      if (--counter[ch] <= 0) {
        // A period of 0 behaves as 1 on this variant: the output flips every step.
        counter[ch] = this.period[ch] || 1;
        high[ch] ^= 1;
      }
    }
    if (--counter[3] <= 0) {
      const rate = this.noiseCtl & 3;
      counter[3] = rate === 3 ? this.period[2] || 1 : 0x10 << rate;
      high[3] ^= 1;
      if (high[3]) {
        // The shift register moves on each rising edge of the noise clock.
        const lfsr = this.lfsr;
        const feedback = this.noiseCtl & 4 ? (lfsr ^ (lfsr >> 3)) & 1 : lfsr & 1;
        this.lfsr = (lfsr >> 1) | (feedback << 15);
      }
    }
    this.mix();
  }

  /** False while all four channels are fully attenuated: the output is then 0 whatever the counters do. */
  get audible(): boolean {
    const a = this.atten;
    return (a[0] & a[1] & a[2] & a[3]) !== 15;
  }

  private mix(): void {
    const high = this.high;
    const atten = this.atten;
    // A tone whose period is 0 or 1 is far above hearing: it is taken as its average level.
    let out = 0;
    for (let ch = 0; ch < 3; ch++) out += this.period[ch] > 1 ? (high[ch] ? LEVEL[atten[ch]] : 0) : LEVEL[atten[ch]] * 0.5;
    if (this.lfsr & 1) out += LEVEL[atten[3]];
    this.out = out;
  }

  snapshot(): PsgState {
    return {
      period: [...this.period],
      atten: [...this.atten],
      counter: [...this.counter],
      high: [...this.high],
      lfsr: this.lfsr,
      noiseCtl: this.noiseCtl,
      latch: this.latch,
    };
  }

  restore(s: PsgState): void {
    this.period.set(s.period);
    this.atten.set(s.atten);
    this.counter.set(s.counter);
    this.high.set(s.high);
    this.lfsr = s.lfsr;
    this.noiseCtl = s.noiseCtl;
    this.latch = s.latch;
    this.mix();
  }
}
