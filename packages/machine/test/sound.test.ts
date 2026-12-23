import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../src/genesis.ts";
import type { MachineState } from "../src/genesis.ts";
import { Psg, PSG_MCLK_PER_TICK } from "../src/psg.ts";
import { MASTER_CLOCK, OUTPUT_LOW_PASS_HZ, SoundBoard } from "../src/sound.ts";
import type { SoundOptions } from "../src/sound.ts";
import { decodeState, encodeState } from "../src/state.ts";
import { DETUNE_TABLE, Ym2612, YM_BUSY_MCLK, YM_MCLK_PER_SAMPLE } from "../src/ym2612.ts";

const FM_RATE = MASTER_CLOCK / YM_MCLK_PER_SAMPLE; // 53,267 samples per second
const PSG_RATE = MASTER_CLOCK / PSG_MCLK_PER_TICK; // 223,722 steps per second
const MCLK_PER_FRAME = 3420 * 262;

/** Counts changes of sign, skipping zeros: two per cycle of a simple wave. */
function crossings(samples: ArrayLike<number>): number {
  let last = 0;
  let n = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.sign(samples[i]);
    if (s === 0) continue;
    if (last !== 0 && s !== last) n++;
    last = s;
  }
  return n;
}

function peak(samples: ArrayLike<number>, from = 0, to = samples.length): number {
  let p = 0;
  for (let i = from; i < to; i++) p = Math.max(p, Math.abs(samples[i]));
  return p;
}

test("PSG: a tone of period N flips every N steps, so 254 gives 440 Hz", () => {
  const psg = new Psg();
  psg.write(0x8e); // channel 0 period, low 4 bits
  psg.write(0x0f); // upper 6 bits: period = $0FE = 254
  psg.write(0x90); // channel 0 at full level
  assert.equal(psg.period[0], 254);
  const flips: number[] = [];
  let last = psg.out;
  const steps = Math.round(PSG_RATE);
  for (let i = 0; i < steps; i++) {
    psg.tick();
    if (psg.out !== last) flips.push(i);
    last = psg.out;
  }
  for (let i = 2; i < flips.length; i++) assert.equal(flips[i] - flips[i - 1], 254);
  // Two flips per cycle: 3,579,545 / (32 * 254) = 440.4 Hz.
  assert.ok(Math.abs(flips.length / 2 - 440.4) <= 1, `${flips.length / 2} cycles in a second`);
});

test("PSG: attenuation is 2 dB per step and 15 is silence", () => {
  const level = (atten: number) => {
    const psg = new Psg();
    psg.write(0x80 | 10); // period 10
    psg.write(0x00);
    psg.write(0x90 | atten);
    let max = 0;
    for (let i = 0; i < 40; i++) {
      psg.tick();
      max = Math.max(max, psg.out);
    }
    return max;
  };
  assert.equal(level(0), 1);
  assert.ok(Math.abs(level(1) / level(0) - 10 ** (-2 / 20)) < 1e-9);
  assert.ok(Math.abs(level(10) - 0.1) < 1e-9); // 20 dB down
  assert.ok(Math.abs(20 * Math.log10(level(14)) + 28) < 1e-9);
  assert.equal(level(15), 0);
  // All four channels start silent.
  const quiet = new Psg();
  for (let i = 0; i < 5000; i++) {
    quiet.tick();
    assert.equal(quiet.out, 0);
  }
});

test("PSG: latch and data bytes address the right register", () => {
  const psg = new Psg();
  psg.write(0xa5); // channel 1 period low = 5
  psg.write(0x3f); // high = $3F: period $3F5
  assert.equal(psg.period[1], 0x3f5);
  psg.write(0xc1); // channel 2 period low = 1, upper bits untouched (0)
  assert.equal(psg.period[2], 1);
  psg.write(0xb7); // channel 1 attenuation 7
  assert.equal(psg.atten[1], 7);
  psg.write(0x02); // a data byte now goes to that attenuation register
  assert.equal(psg.atten[1], 2);
  assert.equal(psg.period[1], 0x3f5);
  psg.write(0xff); // noise attenuation 15
  assert.equal(psg.atten[3], 15);
  assert.equal(psg.writes, 6);
});

test("PSG: periodic noise is one pulse in 16, white noise repeats after 57,337 shifts", () => {
  // Periodic, fastest fixed rate: the register shifts every 32 steps.
  const psg = new Psg();
  psg.write(0xe0);
  psg.write(0xf0);
  let high = 0;
  for (let i = 0; i < 16 * 32 * 10; i++) {
    psg.tick();
    if (psg.out > 0) high++;
  }
  assert.equal(high, 32 * 10);

  // White noise: feedback from bits 0 and 3 of a 16-bit register (the Sega arrangement).
  const white = new Psg();
  white.write(0xe4);
  white.write(0xf0);
  const start = white.snapshot().lfsr;
  let shifts = 0;
  let ones = 0;
  let previous = start;
  for (let ticks = 0; ; ticks++) {
    if (ticks >= 70000 * 32) assert.fail(`white noise stalled after ${shifts} shifts in ${ticks} ticks`);
    white.tick();
    const now = white.snapshot().lfsr;
    if (now === previous) continue;
    previous = now;
    shifts++;
    ones += now & 1;
    if (now === start || shifts > 70000) break;
  }
  assert.equal(shifts, 57337);
  assert.ok(Math.abs(ones / shifts - 0.5) < 0.01, `ones ${ones}`);

  // Rate 3 takes its clock from channel 2's period.
  const linked = new Psg();
  linked.write(0xc8); // channel 2 period 8
  linked.write(0x00);
  linked.write(0xe3); // periodic, clocked by channel 2
  linked.write(0xf0);
  let pulses = 0;
  let was = 0;
  for (let i = 0; i < 16 * 16 * 8; i++) {
    linked.tick();
    if (linked.out > 0 && was === 0) pulses++;
    was = linked.out;
  }
  assert.equal(pulses, 8); // one pulse per 16 shifts, a shift every 2 * 8 steps
});

test("PSG: a snapshot continues identically", () => {
  const psg = new Psg();
  for (const b of [0x83, 0x02, 0x92, 0xa7, 0x01, 0xb4, 0xe5, 0xf3]) psg.write(b);
  for (let i = 0; i < 1234; i++) psg.tick();
  const copy = new Psg();
  copy.restore(JSON.parse(JSON.stringify(psg.snapshot())));
  for (let i = 0; i < 5000; i++) {
    psg.tick();
    copy.tick();
    assert.equal(copy.out, psg.out);
  }
});

/** Writes one register of part 1 (channels 1-3, global) or part 2 (channels 4-6). */
function reg(ym: Ym2612, part: number, address: number, value: number): void {
  ym.write(part * 2, address);
  ym.write(part * 2 + 1, value);
}

interface Voice {
  channel?: number;
  block?: number;
  fnum?: number;
  /** Total level of operator 1 (0 = loudest). */
  tl?: number;
  mul?: number;
  ar?: number;
  dr?: number;
  sr?: number;
  sl?: number;
  rr?: number;
  alg?: number;
  fb?: number;
  pan?: number;
  keyOn?: boolean;
}

/** One plain sine on a channel: operator 1 alone in algorithm 7, the other three silenced. */
function voice(ym: Ym2612, v: Voice = {}): void {
  const ch = v.channel ?? 0;
  const part = ch >= 3 ? 1 : 0;
  const c = ch % 3;
  reg(ym, part, 0x30 + c, v.mul ?? 1);
  reg(ym, part, 0x40 + c, v.tl ?? 0);
  reg(ym, part, 0x50 + c, v.ar ?? 31);
  reg(ym, part, 0x60 + c, v.dr ?? 0);
  reg(ym, part, 0x70 + c, v.sr ?? 0);
  reg(ym, part, 0x80 + c, ((v.sl ?? 0) << 4) | (v.rr ?? 15));
  for (const slot of [4, 8, 12]) reg(ym, part, 0x40 + slot + c, 0x7f);
  reg(ym, part, 0xb0 + c, ((v.fb ?? 0) << 3) | (v.alg ?? 7));
  reg(ym, part, 0xb4 + c, v.pan ?? 0xc0);
  const fnum = v.fnum ?? 1083; // with block 4: 440 Hz
  reg(ym, part, 0xa4 + c, ((v.block ?? 4) << 3) | (fnum >> 8));
  reg(ym, part, 0xa0 + c, fnum & 0xff);
  if (v.keyOn ?? true) reg(ym, 0, 0x28, 0xf0 | (part ? 4 : 0) | c);
}

/** Runs the chip for `count` samples and returns its left output. */
function render(ym: Ym2612, count: number, side: "L" | "R" = "L"): Int32Array {
  const out = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    ym.clock();
    out[i] = side === "L" ? ym.outL : ym.outR;
  }
  return out;
}

const ONE_SECOND = Math.round(FM_RATE);

test("FM: timer A overflows every (1024 - N) samples and sets its flag only when allowed", () => {
  const ym = new Ym2612();
  reg(ym, 0, 0x24, 0xff); // N = $3FC: 4 samples
  reg(ym, 0, 0x25, 0x00);
  reg(ym, 0, 0x27, 0x05); // start timer A, let it set its flag
  for (let i = 0; i < 3; i++) ym.clock();
  assert.equal(ym.read(0) & 3, 0);
  ym.clock();
  assert.equal(ym.read(0) & 3, 1);
  // The flag stays until cleared; clearing does not stop the timer.
  for (let i = 0; i < 2; i++) ym.clock();
  assert.equal(ym.read(0) & 3, 1);
  reg(ym, 0, 0x27, 0x15);
  assert.equal(ym.read(0) & 3, 0);
  for (let i = 0; i < 2; i++) ym.clock();
  assert.equal(ym.read(0) & 3, 1);
  assert.equal(ym.stats.timerAOverflows, 2);
  // With the flag not allowed the timer still runs but status stays clear.
  reg(ym, 0, 0x27, 0x11);
  for (let i = 0; i < 40; i++) ym.clock();
  assert.equal(ym.read(0) & 3, 0);
  assert.equal(ym.stats.timerAOverflows, 12);
  // The longest period: N = 0 is 1024 samples (19.2 ms).
  const slow = new Ym2612();
  reg(slow, 0, 0x24, 0);
  reg(slow, 0, 0x25, 0);
  reg(slow, 0, 0x27, 0x05);
  for (let i = 0; i < 1023; i++) slow.clock();
  assert.equal(slow.read(0) & 1, 0);
  slow.clock();
  assert.equal(slow.read(0) & 1, 1);
});

test("FM: timer B counts sixteen times slower, (256 - N) * 16 samples", () => {
  const ym = new Ym2612();
  reg(ym, 0, 0x26, 0xfd); // 3 * 16 = 48 samples
  reg(ym, 0, 0x27, 0x0a);
  for (let i = 0; i < 47; i++) ym.clock();
  assert.equal(ym.read(0) & 3, 0);
  ym.clock();
  assert.equal(ym.read(0) & 3, 2);
  reg(ym, 0, 0x27, 0x2a); // clear flag B
  assert.equal(ym.read(0) & 3, 0);
  for (let i = 0; i < 48; i++) ym.clock();
  assert.equal(ym.read(0) & 3, 2);
  assert.equal(ym.stats.timerBOverflows, 2);
  // Both timers together report both flags.
  reg(ym, 0, 0x24, 0xff);
  reg(ym, 0, 0x25, 0x03); // 1 sample
  reg(ym, 0, 0x27, 0x0f);
  ym.clock();
  assert.equal(ym.read(0) & 3, 3);
});

test("FM: the busy flag follows a data write for 32 internal cycles", () => {
  const ym = new Ym2612();
  ym.write(0, 0x30, 1000); // choosing a register does not make the chip busy
  assert.equal(ym.read(0, 1000) & 0x80, 0);
  ym.write(1, 0x01, 1000);
  assert.equal(ym.read(0, 1000) & 0x80, 0x80);
  assert.equal(ym.read(0, 1000 + YM_BUSY_MCLK - 1) & 0x80, 0x80);
  assert.equal(ym.read(0, 1000 + YM_BUSY_MCLK) & 0x80, 0);
  assert.equal(YM_BUSY_MCLK, 1344);
  assert.equal(ym.stats.statusReads, 4);
  assert.equal(ym.stats.busyReads, 2);
});

test("FM: a key-on at frequency number 1083, block 4 sounds at 440 Hz", () => {
  const ym = new Ym2612();
  voice(ym);
  const out = render(ym, ONE_SECOND);
  assert.ok(Math.abs(crossings(out) - 880) <= 2, `${crossings(out)} crossings`);
  // Full level in steps of 32 (9 bits, rounded down: -8192 to 8160).
  assert.ok(peak(out) >= 8128 && peak(out) <= 8192, `peak ${peak(out)}`);
  assert.equal(Math.max(...out), 8160);
  assert.equal(Math.min(...out), -8192);
  for (let i = 0; i < 200; i++) assert.equal(out[i] & 31, 0);
  // Before the key-on there is silence.
  const idle = new Ym2612();
  voice(idle, { keyOn: false });
  assert.equal(peak(render(idle, 2000)), 0);
});

test("FM: block and multiple scale the frequency; detune shifts it slightly", () => {
  const hz = (v: Voice, setup?: (ym: Ym2612) => void) => {
    const ym = new Ym2612();
    voice(ym, { ...v, keyOn: false });
    if (setup) setup(ym);
    reg(ym, 0, 0x28, 0xf0);
    return crossings(render(ym, ONE_SECOND)) / 2;
  };
  assert.ok(Math.abs(hz({ block: 5 }) - 880) <= 1);
  assert.ok(Math.abs(hz({ block: 3 }) - 220) <= 1);
  assert.ok(Math.abs(hz({ mul: 2 }) - 880) <= 1);
  assert.ok(Math.abs(hz({ mul: 0 }) - 220) <= 1); // multiple 0 means one half
  assert.ok(Math.abs(hz({ mul: 15, block: 2 }) - 1650) <= 2);
  assert.ok(Math.abs(hz({ fnum: 644, block: 4 }) - 261.6) <= 1); // middle C
  // Detune 3 at this pitch (key code 18) adds 9 to a phase increment of 8664: about +0.46 Hz;
  // detune 7 subtracts the same.
  const long = (dt: number) => {
    const ym = new Ym2612();
    voice(ym, { keyOn: false });
    reg(ym, 0, 0x30, (dt << 4) | 1);
    reg(ym, 0, 0x28, 0xf0);
    return crossings(render(ym, ONE_SECOND * 20)) / 40;
  };
  const plain = long(0);
  assert.ok(Math.abs(long(3) - plain - 0.457) < 0.06, `up ${long(3) - plain}`);
  assert.ok(Math.abs(long(7) - plain + 0.457) < 0.06, `down ${long(7) - plain}`);
});

test("FM: total level attenuates by 0.75 dB per step", () => {
  const level = (tl: number) => {
    const ym = new Ym2612();
    voice(ym, { tl });
    return peak(render(ym, 2000));
  };
  const full = level(0);
  assert.ok(Math.abs(level(8) / full - 0.5) < 0.01, `TL 8: ${level(8) / full}`); // 6 dB
  assert.ok(Math.abs(level(16) / full - 0.25) < 0.01);
  assert.ok(Math.abs(level(40) / full - 10 ** (-30 / 20)) < 0.005);
  assert.equal(level(127), 0);
});

test("FM: an instant attack with sustain level zero skips even a stationary first decay", () => {
  const ym = new Ym2612();
  voice(ym, { ar: 31, dr: 0, sl: 0, sr: 22 });
  assert.equal(ym.envelope(0), 0);
  render(ym, 12000);
  assert.ok(ym.envelope(0) > 0);
});

test("FM: the envelope attacks, decays to the sustain level, and releases at key-off", () => {
  // Decay rate 20, sustain level 4 (12 dB down), no further fall while held.
  const ym = new Ym2612();
  voice(ym, { dr: 20, sl: 4, sr: 0, rr: 15 });
  const held = render(ym, 12000);
  const start = peak(held, 0, 400);
  const settled = peak(held, 10000, 12000);
  assert.ok(start > 7500, `start ${start}`); // already falling a little by the first crest
  assert.ok(Math.abs(settled / 8168 - 10 ** (-12 / 20)) < 0.01, `sustain ${settled / 8168}`);
  assert.equal(peak(held, 8000, 10000), settled); // and it stays there
  // On the way down it only falls.
  let previous = start;
  for (let at = 400; at < 4000; at += 400) {
    const p = peak(held, at, at + 400);
    assert.ok(p <= previous, `rising at ${at}`);
    previous = p;
  }
  // Key off with the fastest release: silent within 400 samples (128 envelope clocks).
  reg(ym, 0, 0x28, 0x00);
  const tail = render(ym, 1000);
  assert.ok(peak(tail, 0, 100) > 0);
  assert.equal(peak(tail, 400, 1000), 0);

  // Sustain level 15 with a sustain rate: all the way to silence.
  const fall = new Ym2612();
  voice(fall, { dr: 20, sl: 15 });
  const down = render(fall, 16000);
  assert.ok(peak(down, 2000, 2400) < peak(down, 0, 400));
  assert.equal(peak(down, 12000, 16000), 0);

  // A slow attack (rate 12) builds up; a slow release (rate 4) lingers.
  const slow = new Ym2612();
  voice(slow, { ar: 12, rr: 4 });
  const rise = render(slow, 20000);
  assert.ok(peak(rise, 0, 500) < 2000, `early ${peak(rise, 0, 500)}`);
  assert.ok(peak(rise, 19000, 20000) > 8000);
  for (let at = 1000; at < 20000; at += 1000) assert.ok(peak(rise, at, at + 1000) >= peak(rise, at - 1000, at));
  reg(slow, 0, 0x28, 0x00);
  const linger = render(slow, 6000);
  assert.ok(peak(linger, 5000, 6000) > 1000);
  assert.ok(peak(linger, 5000, 6000) < peak(linger, 0, 1000));

  // Attack rate 0 never starts.
  const never = new Ym2612();
  voice(never, { ar: 0 });
  assert.equal(peak(render(never, 5000)), 0);
});

test("FM: key scaling makes high notes decay faster", () => {
  const after = (block: number, ks: number) => {
    const ym = new Ym2612();
    voice(ym, { block, dr: 10, sl: 15, keyOn: false });
    reg(ym, 0, 0x50, (ks << 6) | 31);
    reg(ym, 0, 0x28, 0xf0);
    const out = render(ym, 30000);
    return peak(out, 29000, 30000);
  };
  assert.ok(Math.abs(after(1, 0) - after(7, 0)) < after(1, 0) * 0.5); // almost no scaling
  assert.ok(after(7, 3) < after(1, 3) * 0.2, `${after(7, 3)} against ${after(1, 3)}`);
});

test("FM: left and right switches, and both parts of the register set", () => {
  const ym = new Ym2612();
  voice(ym, { channel: 0, pan: 0x80 }); // channel 1, left only
  voice(ym, { channel: 4, pan: 0x40, block: 5 }); // channel 5 (part 2), right only, an octave up
  const left = new Int32Array(ONE_SECOND);
  const right = new Int32Array(ONE_SECOND);
  for (let i = 0; i < ONE_SECOND; i++) {
    ym.clock();
    left[i] = ym.outL;
    right[i] = ym.outR;
  }
  assert.ok(Math.abs(crossings(left) - 880) <= 2);
  assert.ok(Math.abs(crossings(right) - 1760) <= 2);
  // Both switches off: nothing.
  reg(ym, 0, 0xb4, 0x00);
  reg(ym, 1, 0xb5, 0x00);
  ym.clock();
  assert.equal(ym.outL, 0);
  assert.equal(ym.outR, 0);
  // A key write naming channel "3" or "7" addresses nothing.
  const none = new Ym2612();
  voice(none, { keyOn: false });
  reg(none, 0, 0x28, 0xf3);
  assert.equal(peak(render(none, 500)), 0);
});

test("FM: the sample register replaces channel 6 when switched on", () => {
  const ym = new Ym2612();
  voice(ym, { channel: 5 });
  reg(ym, 0, 0x2b, 0x80);
  reg(ym, 0, 0x2a, 0xff);
  ym.clock();
  assert.equal(ym.outL, 0x7f << 6);
  assert.equal(ym.outR, 0x7f << 6);
  reg(ym, 0, 0x2a, 0x00);
  ym.clock();
  assert.equal(ym.outL, -8192);
  reg(ym, 0, 0x2a, 0x80);
  ym.clock();
  assert.equal(ym.outL, 0);
  assert.equal(ym.stats.dacWrites, 3);
  // Switched off again, the FM voice is back.
  reg(ym, 0, 0x2b, 0x00);
  assert.ok(peak(render(ym, 500)) > 8000);
});

test("FM: algorithms add carriers or chain modulators; feedback bends the wave", () => {
  // Algorithm 7: four carriers. Two at full level clip at the channel's limit.
  const two = new Ym2612();
  voice(two);
  reg(two, 0, 0x48, 0x08); // operator 2 at half level
  reg(two, 0, 0x38, 0x01);
  reg(two, 0, 0x58, 0x1f);
  reg(two, 0, 0x28, 0x00);
  reg(two, 0, 0x28, 0xf0);
  const sum = peak(render(two, 2000));
  assert.ok(sum >= 8160 && sum <= 8192, `sum ${sum}`); // 8168 + 4084 limited to 14 bits, then 9 bits

  // Algorithm 4: operator 1 modulates operator 2. With the modulator silent it is a sine;
  // with it loud and at three times the frequency the wave crosses zero more often.
  const fm = (modulatorLevel: number) => {
    const ym = new Ym2612();
    voice(ym, { alg: 4, tl: modulatorLevel, mul: 3, keyOn: false });
    reg(ym, 0, 0x38, 0x01); // operator 2 (register slot 3): multiple 1
    reg(ym, 0, 0x48, 0x00); // full level
    reg(ym, 0, 0x58, 0x1f);
    reg(ym, 0, 0x88, 0x0f);
    reg(ym, 0, 0x28, 0xf0);
    return render(ym, ONE_SECOND);
  };
  assert.ok(Math.abs(crossings(fm(127)) - 880) <= 2);
  assert.ok(crossings(fm(0)) > 880 * 2, `${crossings(fm(0))} crossings with modulation`);
  assert.ok(peak(fm(0)) > 8000);

  // Algorithm 0 is a chain of four: only operator 4 is heard.
  const chain = new Ym2612();
  voice(chain, { alg: 0 }); // operator 1 loud, operators 2-4 silent: nothing comes out
  assert.equal(peak(render(chain, 2000)), 0);

  // Feedback on operator 1 keeps the pitch but changes the shape.
  const plain = new Ym2612();
  voice(plain);
  const bent = new Ym2612();
  voice(bent, { fb: 4 });
  const a = render(plain, ONE_SECOND);
  const b = render(bent, ONE_SECOND);
  assert.ok(Math.abs(crossings(b) - 880) <= 4, `${crossings(b)} crossings with feedback`);
  let differing = 0;
  for (let i = 0; i < 2000; i++) if (Math.abs(a[i] - b[i]) > 500) differing++;
  assert.ok(differing > 500, `${differing} samples differ`);
});

test("FM: channel 3's special mode gives its operators their own frequencies", () => {
  const ym = new Ym2612();
  voice(ym, { channel: 2, block: 3, keyOn: false }); // the channel itself: 220 Hz
  reg(ym, 0, 0xad, (4 << 3) | (1083 >> 8)); // operator 1's own frequency: 440 Hz
  reg(ym, 0, 0xa9, 1083 & 0xff);
  reg(ym, 0, 0x28, 0xf2);
  assert.ok(Math.abs(crossings(render(ym, ONE_SECOND)) - 440) <= 2); // mode off: the channel's
  reg(ym, 0, 0x27, 0x40);
  assert.ok(Math.abs(crossings(render(ym, ONE_SECOND)) - 880) <= 2); // mode on: operator 1's
  assert.equal(ym.stats.ch3ModeWrites, 1);
});

test("FM: the low-frequency oscillator modulates loudness and pitch", () => {
  // Amplitude: sensitivity 3 swings 11.8 dB. A 3.5 kHz tone, oscillator at its fastest (69 Hz here).
  const cycle = new Ym2612();
  voice(cycle, { block: 7, pan: 0xc0 | 0x30, keyOn: false });
  reg(cycle, 0, 0x60, 0x80);
  reg(cycle, 0, 0x22, 0x08); // slowest: the manual's 3.98 Hz at 8 MHz is 109 samples a step
  reg(cycle, 0, 0x28, 0xf0);
  const slowOut = render(cycle, 109 * 128 * 3);
  const quietest: number[] = [];
  for (let c = 0; c < 3; c++) {
    let best = 0;
    let bestLevel = Infinity;
    for (let at = 0; at + 64 <= 109 * 128; at += 64) {
      const p = peak(slowOut, c * 109 * 128 + at, c * 109 * 128 + at + 64);
      if (p < bestLevel) {
        bestLevel = p;
        best = at;
      }
    }
    quietest.push(best);
  }
  // The quietest moment falls at the same place in every cycle of 109 * 128 samples.
  assert.ok(Math.abs(quietest[1] - quietest[0]) <= 128 && Math.abs(quietest[2] - quietest[1]) <= 128, `quietest at ${quietest}`);
  const am = new Ym2612();
  voice(am, { block: 7, pan: 0xc0 | 0x30, keyOn: false });
  reg(am, 0, 0x60, 0x80); // operator 1 takes amplitude modulation
  reg(am, 0, 0x22, 0x0f);
  reg(am, 0, 0x28, 0xf0);
  const out = render(am, 6400);
  let low = Infinity;
  let high = 0;
  for (let at = 640; at + 32 <= 6400; at += 32) {
    const p = peak(out, at, at + 32);
    low = Math.min(low, p);
    high = Math.max(high, p);
  }
  assert.ok(high > 7900, `loudest ${high}`);
  assert.ok(low / high > 0.22 && low / high < 0.32, `swing ${low / high}`); // 11.8 dB is 0.257

  // Pitch: sensitivity 7 swings about 80 cents (4.7%) each way, at the slowest rate (3.8 Hz here).
  const spread = (fms: number) => {
    const ym = new Ym2612();
    voice(ym, { block: 7, pan: 0xc0 | fms, keyOn: false });
    reg(ym, 0, 0x22, 0x08);
    reg(ym, 0, 0x28, 0xf0);
    const counts: number[] = [];
    for (let w = 0; w < 16; w++) counts.push(crossings(render(ym, 1728)));
    return { min: Math.min(...counts), max: Math.max(...counts) };
  };
  const still = spread(0);
  const wobble = spread(7);
  assert.ok(still.max - still.min <= 2);
  // 228 crossings per window when still; the fastest and slowest eighths differ by about 6%.
  assert.ok(wobble.max - wobble.min >= 10 && wobble.max - wobble.min <= 24, `spread ${wobble.max - wobble.min}`);
  assert.ok(wobble.max > still.max && wobble.min < still.min);
});

test("FM: detune follows the YM2608 manual's table 2-6 (Hz at an 8 MHz clock, by block and note)", () => {
  // The manual's columns for detune 1, 2 and 3, key code 0 to 31 (its arrows written out).
  const manualHz = [
    [
      0, 0, 0, 0, 0.053, 0.053, 0.053, 0.053, 0.053, 0.053, 0.053, 0.053, 0.106, 0.106, 0.106, 0.106, 0.106, 0.159, 0.159, 0.159, 0.212,
      0.212, 0.212, 0.264, 0.264, 0.317, 0.317, 0.37, 0.423, 0.423, 0.423, 0.423,
    ],
    [
      0.053, 0.053, 0.053, 0.053, 0.106, 0.106, 0.106, 0.106, 0.106, 0.159, 0.159, 0.159, 0.212, 0.212, 0.212, 0.264, 0.264, 0.317, 0.317,
      0.37, 0.423, 0.423, 0.476, 0.529, 0.582, 0.635, 0.688, 0.741, 0.846, 0.846, 0.846, 0.846,
    ],
    [
      0.106, 0.106, 0.106, 0.106, 0.106, 0.159, 0.159, 0.159, 0.212, 0.212, 0.212, 0.264, 0.264, 0.317, 0.317, 0.37, 0.423, 0.423, 0.476,
      0.529, 0.582, 0.635, 0.688, 0.741, 0.846, 0.899, 1.005, 1.058, 1.164, 1.164, 1.164, 1.164,
    ],
  ];
  const unitHz = 8e6 / 144 / 2 ** 20;
  for (let dt = 1; dt <= 3; dt++) {
    for (let kc = 0; kc < 32; kc++) {
      // The manual rounds its Hz to three places (within 0.2% of whole units).
      const units = manualHz[dt - 1][kc] / unitHz;
      assert.ok(Math.abs(units - Math.round(units)) < 0.05, `manual value ${manualHz[dt - 1][kc]}`);
      assert.equal(DETUNE_TABLE[dt][kc], Math.round(units), `detune ${dt}, key code ${kc}`);
    }
  }
  assert.deepEqual(DETUNE_TABLE[0], new Array(32).fill(0));
  // The chip uses it: at block 7 (key code 30) detune 3 adds 22 units, times multiple 15.
  const cycles = (dt: number) => {
    const ym = new Ym2612();
    voice(ym, { block: 7, fnum: 1500, mul: 15, keyOn: false });
    reg(ym, 0, 0x30, (dt << 4) | 15);
    reg(ym, 0, 0x28, 0xf0);
    return crossings(render(ym, ONE_SECOND)) / 2;
  };
  const shift = cycles(3) - cycles(0);
  const expected = (22 * 15 * FM_RATE) / 2 ** 20; // 16.8 Hz at the console's clock
  assert.ok(Math.abs(shift - expected) <= 1.5, `shift ${shift} Hz, expected ${expected.toFixed(1)}`);
  assert.ok(Math.abs(cycles(7) - cycles(0) + expected) <= 1.5);
});

/**
 * Keys on operator 1 with an SSG-EG shape and follows its envelope, one value per envelope clock,
 * as a string: "+" getting quieter, "-" getting louder, "J+" / "J-" a jump of 256 or more, with
 * repeats folded together. Also returns the last attenuation.
 */
function ssgShape(shape: number, samples = 9000): { path: string; last: number; ym: Ym2612 } {
  const ym = new Ym2612();
  voice(ym, { dr: 20, sl: 15, sr: 20, keyOn: false });
  reg(ym, 0, 0x90, shape);
  reg(ym, 0, 0x28, 0xf0);
  let last = ym.envelope(0);
  const tokens: string[] = [];
  for (let i = 0; i < samples; i++) {
    ym.clock();
    const now = ym.envelope(0);
    const d = now - last;
    last = now;
    if (d === 0) continue;
    const t = Math.abs(d) >= 256 ? (d > 0 ? "J+" : "J-") : d > 0 ? "+" : "-";
    if (tokens[tokens.length - 1] !== t) tokens.push(t);
  }
  return { path: tokens.join(""), last, ym };
}

test("FM: the eight SSG-EG shapes (repeat, alternate, hold, invert) of register $90", () => {
  // The shapes the YM2608 manual draws (those of its SSG envelope register): \\\\ \___ \/\/ \"""
  // and the same upside down: //// /""" /\/\ /___. Each cycle spans attenuation 0 to $200.
  const saw = ssgShape(0x08);
  assert.match(saw.path, /^(\+J-){3,}\+?$/, `shape 0: ${saw.path}`);
  const once = ssgShape(0x09);
  assert.equal(once.path, "+J+");
  assert.equal(once.last, 1023); // silent afterwards
  const zigzag = ssgShape(0x0a);
  assert.match(zigzag.path, /^(\+-){3,}\+?$/, `shape 2: ${zigzag.path}`);
  const onceHigh = ssgShape(0x0b);
  assert.equal(onceHigh.path, "+J-");
  assert.equal(onceHigh.last, 0); // full level afterwards
  const sawUp = ssgShape(0x0c);
  assert.match(sawUp.path, /^(-J\+){3,}-?$/, `shape 4: ${sawUp.path}`);
  const onceUpHigh = ssgShape(0x0d);
  assert.equal(onceUpHigh.path, "-");
  assert.equal(onceUpHigh.last, 0);
  const zigzagUp = ssgShape(0x0e);
  assert.match(zigzagUp.path, /^(-\+){3,}-?$/, `shape 6: ${zigzagUp.path}`);
  const onceUp = ssgShape(0x0f);
  assert.equal(onceUp.path, "-J+");
  assert.equal(onceUp.last, 1023);
  // The turning points: a cycle ends at $200, and the inverted shapes start there.
  const sawTrace = new Ym2612();
  voice(sawTrace, { dr: 20, sl: 15, sr: 20, keyOn: false });
  reg(sawTrace, 0, 0x90, 0x0c);
  reg(sawTrace, 0, 0x28, 0xf0);
  assert.equal(sawTrace.envelope(0), 0x200);
  let lowest = 0x3ff;
  let highest = 0;
  for (let i = 0; i < 9000; i++) {
    sawTrace.clock();
    lowest = Math.min(lowest, sawTrace.envelope(0));
    highest = Math.max(highest, sawTrace.envelope(0));
  }
  assert.equal(lowest, 0);
  assert.equal(highest, 0x200);
  // Steps are four times as large: a cycle is a quarter of the time the plain decay takes to fall
  // as far.
  const cycleClocks = (() => {
    const ym = new Ym2612();
    voice(ym, { dr: 20, sl: 15, sr: 20, keyOn: false });
    reg(ym, 0, 0x90, 0x09);
    reg(ym, 0, 0x28, 0xf0);
    let n = 0;
    while (ym.envelope(0) < 0x200) {
      assert.ok(n < 9000, "SSG envelope did not reach $200 in 9000 clocks");
      ym.clock();
      n++;
    }
    return n;
  })();
  const plainClocks = (() => {
    const ym = new Ym2612();
    voice(ym, { dr: 20, sl: 15, sr: 20 });
    let n = 0;
    while (ym.envelope(0) < 0x200) {
      assert.ok(n < 4 * 9000, "plain envelope did not reach $200 in 36000 clocks");
      ym.clock();
      n++;
    }
    return n;
  })();
  assert.ok(Math.abs(plainClocks / cycleClocks - 4) < 0.2, `${plainClocks} against ${cycleClocks} samples`);
  // It is heard: shape 2 swings the loudness up and down again while the key is held.
  const heard = new Ym2612();
  voice(heard, { dr: 20, sl: 15, sr: 20, keyOn: false });
  reg(heard, 0, 0x90, 0x0a);
  reg(heard, 0, 0x28, 0xf0);
  const out = render(heard, 4000);
  const windows = [];
  for (let at = 0; at < 4000; at += 200) windows.push(peak(out, at, at + 200));
  const firstQuiet = windows.findIndex((p) => p < 200);
  assert.ok(firstQuiet > 0, `windows ${windows}`);
  assert.ok(
    windows.slice(firstQuiet).some((p) => p > 6000),
    `comes back up: ${windows}`,
  );
});

test("FM: SSG-EG key-off releases from the level heard, and the release ends at $200", () => {
  // Inverted saw, keyed off half way up: the release starts where the output was, not mirrored.
  const ym = new Ym2612();
  voice(ym, { dr: 20, sl: 15, sr: 20, rr: 2, keyOn: false });
  reg(ym, 0, 0x90, 0x0c);
  reg(ym, 0, 0x28, 0xf0);
  for (let i = 0; i < 300; i++) ym.clock();
  const before = ym.envelope(0);
  assert.ok(before > 0 && before < 0x200);
  reg(ym, 0, 0x28, 0x00);
  assert.equal(ym.envelope(0), before);
  let previous = before;
  let reached = -1;
  for (let i = 0; i < 200000 && reached < 0; i++) {
    ym.clock();
    const e = ym.envelope(0);
    assert.ok(e >= previous, "a release only gets quieter");
    if (e === 1023) reached = previous;
    previous = e;
  }
  // From below $200 straight to silence.
  assert.ok(reached >= 0x200 - 32 && reached <= 0x200, `last level before silence ${reached}`);
});

test("FM: CSM mode keys channel 3 at each overflow of timer A, for one sample", () => {
  const run = (mode: number) => {
    const ym = new Ym2612();
    voice(ym, { channel: 2, rr: 15, keyOn: false });
    // CSM, like the special mode, gives operator 1 its own frequency ($AD, $A9): 440 Hz.
    reg(ym, 0, 0xad, (4 << 3) | (1083 >> 8));
    reg(ym, 0, 0xa9, 1083 & 0xff);
    reg(ym, 0, 0x24, 0x80); // timer A: N = $200, an overflow every 512 samples
    reg(ym, 0, 0x25, 0x00);
    reg(ym, 0, 0x27, mode | 0x01);
    return { ym, out: render(ym, 4096) };
  };
  // Normal and special mode: the timer runs, nothing sounds.
  assert.equal(peak(run(0x00).out), 0);
  assert.equal(peak(run(0x40).out), 0);
  // CSM: every 512 samples a burst starts at full level and the fastest release (128 envelope
  // clocks, 384 samples) ends it, since the key lasts only one sample.
  const { ym, out } = run(0x80);
  assert.equal(peak(out, 0, 511), 0);
  for (let k = 1; k < 8; k++) {
    const start = k * 512;
    assert.ok(peak(out, start, start + 60) > 2500, `burst ${k}: ${peak(out, start, start + 60)}`);
    assert.equal(peak(out, start + 400, start + 511), 0, `silent before overflow ${k + 1}`);
  }
  assert.equal(ym.stats.operatorKeyOns, 8 * 4);
  // The key register's own key-on stays on through the CSM keying.
  const held = new Ym2612();
  voice(held, { channel: 2, rr: 15 });
  reg(held, 0, 0xad, (4 << 3) | (1083 >> 8));
  reg(held, 0, 0xa9, 1083 & 0xff);
  reg(held, 0, 0x24, 0x80);
  reg(held, 0, 0x27, 0x81);
  const heldOut = render(held, 1024);
  for (let at = 0; at < 1024; at += 64) assert.ok(peak(heldOut, at, at + 64) > 7000);
});

test("FM: reset silences the chip, and a snapshot continues identically", () => {
  const ym = new Ym2612();
  voice(ym, { dr: 8, sl: 3, fb: 3 });
  voice(ym, { channel: 3, block: 5, pan: 0x80 });
  reg(ym, 0, 0x91, 0x0e); // channel 2: an SSG-EG shape, part way through its cycles
  voice(ym, { channel: 1, dr: 20, sl: 15, sr: 20, block: 3 });
  reg(ym, 0, 0x22, 0x0b);
  reg(ym, 0, 0x26, 0xf0);
  reg(ym, 0, 0x27, 0x0a);
  render(ym, 3000);
  const copy = new Ym2612();
  copy.restore(decodeState(encodeState(ym.snapshot())) as ReturnType<Ym2612["snapshot"]>);
  for (let i = 0; i < 5000; i++) {
    ym.clock();
    copy.clock();
    if (copy.outL !== ym.outL || copy.outR !== ym.outR) assert.fail(`sample ${i} differs`);
  }
  assert.equal(copy.read(0), ym.read(0));
  ym.reset();
  assert.equal(peak(render(ym, 1000)), 0);
  assert.equal(ym.read(0), 0);
});

/** A cartridge image whose every byte tells where it is. */
function patternRom(size = 0x40000): Uint8Array {
  const rom = new Uint8Array(size);
  for (let i = 0; i < size; i++) rom[i] = (i ^ (i >> 8) ^ (i >> 15)) & 0xff;
  return rom;
}

test("board: the Z80 memory map (RAM mirror, FM ports, tone chip, bank window)", () => {
  const zram = new Uint8Array(0x2000);
  const rom = patternRom();
  const board = new SoundBoard(zram, rom);
  board.write(0x0005, 0x11);
  board.write(0x2006, 0x22); // the mirror
  assert.equal(zram[5], 0x11);
  assert.equal(zram[6], 0x22);
  assert.equal(board.read(0x2005), 0x11);
  assert.equal(board.read(0x3fff), zram[0x1fff]);

  board.write(0x4000, 0x2a); // FM part 1 address
  board.write(0x4001, 0x55);
  board.write(0x5ffe, 0x30); // the ports repeat up to $5FFF: this is port 2 (part 2 address)
  board.write(0x5fff, 0x71);
  assert.equal(board.ym.stats.dacWrites, 1);
  assert.equal(board.ym.stats.writes[0x2a], 1);
  assert.equal(board.ym.stats.writes[256 + 0x30], 1);
  assert.equal(board.read(0x4000) & 0x7f, 0); // status: no timer flags

  board.write(0x7f11, 0x9f);
  board.write(0x7f11, 0x85);
  assert.equal(board.psg.writes, 2);
  assert.equal(board.psg.period[0], 5);

  // Bank register: nine writes of bit 0, lowest bit first. Bank 3 is 68000 address $018000.
  assert.equal(board.read(0x8000), rom[0]);
  for (const bit of [1, 1, 0, 0, 0, 0, 0, 0, 0]) board.write(0x6000, bit);
  assert.equal(board.bankBase, 0x18000);
  assert.equal(board.read(0x8000), rom[0x18000]);
  assert.equal(board.read(0xffff), rom[0x1ffff]);
  assert.equal(board.read(0x9234), rom[0x19234]);
  // Other bits of the written byte are ignored; a tenth write pushes the first bit out.
  board.write(0x6000, 0xfe);
  assert.equal(board.bankBase, 0x08000);
  // Bank $1FF is the top of the 68000's memory (its RAM): not readable from here.
  for (let i = 0; i < 9; i++) board.write(0x6000, 1);
  assert.equal(board.bankBase, 0xff8000);
  assert.equal(board.read(0x8000), 0xff);
  assert.equal(board.stats.bankWrites, 19);
  // Nothing else answers.
  assert.equal(board.read(0x6000), 0xff);
  assert.equal(board.read(0x7f11), 0xff);
  // Writes into the window go nowhere,
  board.write(0x8000, 0x12);
  assert.equal(rom[0], patternRom(1)[0]);
  // except to the 68000's work RAM, which the Z80 can write (not read) when the machine connects it.
  const ram = new Uint8Array(0x10000);
  board.workRam = ram;
  assert.equal(board.bankBase, 0xff8000);
  board.write(0x8123, 0x5a);
  assert.equal(ram[0x8123], 0x5a);
  assert.equal(board.read(0x8123), 0xff);
});

/** Puts a Z80 program at address 0 of `zram`. */
function load(zram: Uint8Array, program: number[], at = 0): void {
  zram.set(program, at);
}

test("board: the Z80 runs at master clock / 15, stops for a bus request, restarts on reset", () => {
  const zram = new Uint8Array(0x2000);
  // loop: INC HL ; JR loop   (6 + 12 T-states)
  load(zram, [0x23, 0x18, 0xfd]);
  const board = new SoundBoard(zram, patternRom(0x1000));
  board.syncTo(15 * 1800);
  assert.equal(board.z80.cycles, 0); // still held in reset, as at power-on
  assert.equal(board.running, false);

  board.setReset(15 * 1800, true);
  assert.equal(board.running, true);
  board.syncTo(15 * 1800 + 15 * 18 * 100);
  assert.equal(board.z80.cycles, 1800);
  assert.equal(board.z80.hl, 100);

  board.setBusRequest(15 * 3600, true); // runs up to the request, then stands still
  assert.equal(board.z80.hl, 100);
  board.syncTo(15 * 9000);
  assert.equal(board.z80.hl, 100);
  board.setBusRequest(15 * 9000, false);
  board.syncTo(15 * 9000 + 15 * 18 * 50);
  assert.equal(board.z80.hl, 150);

  // Pulling reset restarts the program and clears the FM chip.
  board.ym.write(0, 0x27);
  board.ym.write(1, 0x05);
  board.setReset(15 * 12000, false);
  assert.equal(board.z80.pc, 0);
  assert.equal(board.stats.z80Resets, 1);
  board.syncTo(15 * 20000);
  assert.equal(board.z80.pc, 0);
  assert.equal(board.ym.stats.timerAOverflows, 0);
  // A time in the past changes nothing.
  board.syncTo(0);
  assert.equal(board.z80.pc, 0);
});

/** IM 1, then HALT in a loop; the handler counts at $1000 and outlasts the interrupt line. */
const COUNTING_PROGRAM = [0xed, 0x56, 0x31, 0x00, 0x20, 0xfb, 0x76, 0x18, 0xfc];
const COUNTING_HANDLER = [0x21, 0x00, 0x10, 0x34, 0x06, 0x20, 0x10, 0xfe, 0xc9];

test("board: the frame interrupt wakes a halted Z80 once per frame", () => {
  const zram = new Uint8Array(0x2000);
  load(zram, COUNTING_PROGRAM);
  load(zram, COUNTING_HANDLER, 0x38);
  const board = new SoundBoard(zram, patternRom(0x1000));
  board.setReset(0, true);
  // The machine raises the line at the vertical interrupt and lowers it at the end of that
  // scanline, each time after bringing the board up to date.
  const frame = (b: SoundBoard, f: number) => {
    b.syncTo(f * MCLK_PER_FRAME + 788);
    b.setInterrupt(true);
    b.syncTo(f * MCLK_PER_FRAME + 3420);
    b.setInterrupt(false);
    b.syncTo((f + 1) * MCLK_PER_FRAME);
  };
  for (let f = 0; f < 50; f++) frame(board, f);
  assert.equal(zram[0x1000], 50);
  assert.equal(board.z80.interrupts, 50);
  assert.equal(board.stats.halts, 51);
  assert.ok(board.stats.haltedCycles > 50 * 59000);
  assert.equal(board.stats.pcOutsideRam, 0);
  // The line is a level held for one scanline: a Z80 with interrupts off for that long misses it.
  const late = new SoundBoard(zram.slice(), patternRom(0x1000));
  late.setReset(0, true);
  late.syncTo(100000);
  late.z80.iff1 = false;
  late.setInterrupt(true);
  late.syncTo(100000 + 2632);
  late.setInterrupt(false);
  late.z80.iff1 = true;
  late.syncTo(300000);
  assert.equal(late.z80.irqLine, false);
  assert.equal(late.z80.interrupts, 0);
});

/** `count` times LD A,(address), then a loop that stays in RAM. */
function readerProgram(address: number, count: number): number[] {
  const program: number[] = [];
  for (let i = 0; i < count; i++) program.push(0x3a, address & 0xff, address >> 8);
  program.push(0x18, 0xfe); // JR to itself
  return program;
}

test("bus: each Z80 access to the 68000's bus costs the 68000 10 or 11 cycles and the Z80 3", () => {
  const COUNT = 14;
  const run = (address: number, options = {}) => {
    const zram = new Uint8Array(0x2000);
    load(zram, readerProgram(address, COUNT));
    const board = new SoundBoard(zram, patternRom(0x10000), options);
    board.setReset(0, true);
    // The first read runs here; each further step runs one more (the clock stands at its end).
    board.syncTo(1);
    const steps: { clock: number; stolen: number }[] = [];
    for (let i = 0; i < COUNT - 1; i++) {
      const before = board.stolenMclk;
      board.syncTo(board.z80Time + 1);
      steps.push({ clock: board.z80Time, stolen: board.stolenMclk - before });
    }
    return { board, steps };
  };
  // In RAM a read takes 13 Z80 cycles of 15 master clocks and costs the 68000 nothing.
  const ram = run(0x1000);
  ram.steps.forEach((s, i) => {
    assert.equal(s.clock, 195 * (i + 2));
  });
  assert.equal(ram.board.stolenMclk, 0);
  assert.equal(ram.board.stats.busAccesses, 0);

  // Through the bank window: 45 master clocks more per read. The 68000 loses 70 master clocks,
  // or 77 when the Z80's clock at the access (counted from the frame's start) is 5 or 6 past a
  // multiple of 7.
  const win = run(0x8000);
  let at = 0;
  const seen = new Set<number>();
  win.steps.forEach((s, i) => {
    // (The first read happened inside the first call; steps[i] is read i + 2's end.)
    assert.equal(s.clock, 240 * (i + 2), `read ${i}`);
  });
  for (let i = 0; i < COUNT; i++) {
    const access = at + 195;
    const lost = Math.floor(((access % 7) + 72) / 7) * 7;
    seen.add(lost);
    if (i >= 1) assert.equal(win.steps[i - 1].stolen, lost, `read ${i} at clock ${access}`);
    at = access + 45;
  }
  assert.deepEqual([...seen].sort(), [70, 77]);
  assert.equal(win.board.stats.busAccesses, COUNT);
  assert.equal(win.board.stolenMclk, win.board.stats.busStolenMclk);

  // The video chip's window at $7F00 is on the 68000's bus too; the FM chip and the bank register are not.
  assert.equal(run(0x7f11).board.stats.busAccesses, COUNT);
  assert.equal(run(0x4000).board.stats.busAccesses, 0);
  assert.equal(run(0x6000).board.stats.busAccesses, 0);

  // The phase is counted from the start of the video frame, which the machine tells the board.
  const shifted = (() => {
    const zram = new Uint8Array(0x2000);
    load(zram, readerProgram(0x8000, 1));
    const board = new SoundBoard(zram, patternRom(0x10000), {}, 1000);
    board.frameStart = 1000 - 3; // the Z80 starts 3 master clocks into the frame: aligned up to 15
    board.setReset(1000, true);
    board.syncTo(1000 + 13);
    return board;
  })();
  // Start at 15 past the frame's start, access at 15 + 195 = 210: a multiple of 7, so 70.
  assert.equal(shifted.z80Time - shifted.frameStart, 15 + 240);
  assert.equal(shifted.stolenMclk, 70);

  // With bus stealing switched off the 68000 loses nothing (the Z80 still waits).
  const off = run(0x8000, { busStealing: false });
  assert.equal(off.board.stolenMclk, 0);
  assert.equal(off.board.stats.busStolenMclk, 0);
  assert.equal(off.steps[0].clock, 480);
});

test("bus: an instruction that reads and writes the bus pays for each access", () => {
  const zram = new Uint8Array(0x2000);
  // LD HL,$8000 ; INC (HL) ; JR self
  load(zram, [0x21, 0x00, 0x80, 0x34, 0x18, 0xfe]);
  const board = new SoundBoard(zram, patternRom(0x10000));
  board.setReset(0, true);
  board.syncTo(151); // LD HL (10 cycles) done, INC (HL) started and finished
  // INC (HL) is 11 cycles, all counted before its two accesses, each of which adds 45.
  assert.equal(board.z80Time, 150 + 165 + 90);
  assert.equal(board.stats.busAccesses, 2);
  const first = 150 + 165;
  const lost = (clock: number) => Math.floor(((clock % 7) + 72) / 7) * 7;
  assert.equal(board.stolenMclk, lost(first) + lost(first + 45));
});

test("bus: the Z80 waits for a copy the video chip is making from the 68000's bus", () => {
  const make = () => {
    const zram = new Uint8Array(0x2000);
    load(zram, [0x3a, 0x00, 0x80, 0x23, 0x18, 0xfd]); // LD A,($8000) ; loop: INC HL ; JR loop
    const board = new SoundBoard(zram, patternRom(0x10000));
    board.setReset(0, true);
    return board;
  };
  // A copy whose last part ends at 5000: the access (clock 195) is moved to 5000, the 68000's
  // loss is worked out from there, and the Z80 goes on 45 later.
  const short = make();
  short.busDma = () => ({ end: 5000, remaining: 0 });
  short.syncTo(1);
  assert.equal(short.z80Time, 5045);
  assert.equal(short.stolenMclk, Math.floor(((5000 % 7) + 72) / 7) * 7);
  assert.equal(short.running, true);

  // A copy with more to come after this part: the Z80 stands still until the copy is over,
  // moved to the end of each further part.
  const long = make();
  long.busDma = () => ({ end: 5000, remaining: 300 });
  long.syncTo(1);
  assert.equal(long.running, false);
  long.syncTo(20000);
  assert.equal(long.z80.hl, 0); // nothing executed meanwhile
  long.dmaProgress(9000, false);
  assert.equal(long.running, false);
  assert.equal(long.z80Time, 9000);
  long.dmaProgress(12345, true);
  assert.equal(long.running, true);
  assert.equal(long.z80Time, 12345);
  long.busDma = () => null;
  long.syncTo(12345 + 270 * 10);
  assert.equal(long.z80.hl, 10); // INC HL ; JR is 18 cycles

  // A copy that is already over, or one that does not use the 68000's bus (null), holds nothing up.
  const past = make();
  past.busDma = () => ({ end: 100, remaining: 0 });
  past.syncTo(1);
  assert.equal(past.z80Time, 240);
  const none = make();
  none.busDma = () => null;
  none.syncTo(1);
  assert.equal(none.z80Time, 240);
});

test("bus: let go by the 68000, the Z80 goes on from the 68000's time on its own grid of 15", () => {
  const zram = new Uint8Array(0x2000);
  load(zram, [0x23, 0x18, 0xfd]); // loop: INC HL ; JR loop (6 + 12 cycles)
  const board = new SoundBoard(zram, patternRom(0x1000), {}, 0);
  board.frameStart = 7;
  board.setReset(7, true);
  assert.equal(board.z80Time, 7);
  // Requested at 1000: the Z80 finishes the instruction it is in and stops.
  board.setBusRequest(1000, true);
  const stopped = board.z80Time;
  assert.ok(stopped >= 1000 && stopped < 1000 + 12 * 15);
  assert.equal((stopped - 7) % 15, 0);
  const hl = board.z80.hl;
  // Released at 50,003: the next multiple of 15 counted from the frame's start (7) is 50,017.
  board.setBusRequest(50003, false);
  assert.equal(board.z80Time, 50017);
  assert.equal(board.z80.hl, hl);
  board.syncTo(50017 + 270 * 4);
  assert.equal(board.z80.hl, hl + 4);
  // A time already on the grid is kept.
  board.setBusRequest(60000, true);
  board.setBusRequest(7 + 15 * 5000, false);
  assert.equal(board.z80Time, 7 + 15 * 5000);
  // Released before the Z80's last instruction was over, its clock goes back to the 68000's time.
  board.setBusRequest(90000, true);
  const over = board.z80Time;
  board.setBusRequest(90001, false);
  assert.ok(board.z80Time <= over);
  assert.equal(board.z80Time, 7 + Math.ceil((90001 - 7) / 15) * 15);
  // Coming out of reset does the same, unless the bus is requested: then the release sets the clock.
  board.setReset(100000, false);
  board.setReset(100001, true);
  assert.equal(board.z80Time, 7 + Math.ceil((100001 - 7) / 15) * 15);
  assert.equal(board.z80.pc, 0);
});

/** Timer A overflowing every sample, its flag allowed: every sample the chip makes is counted. */
function countingBoard(board = new SoundBoard(new Uint8Array(0x2000), patternRom(0x1000))): SoundBoard {
  board.setSampleGrid(0);
  for (const [a, v] of [
    [0x24, 0xff],
    [0x25, 0x03],
    [0x27, 0x05],
  ]) {
    board.busWrite(0, 0x4000, a);
    board.busWrite(0, 0x4001, v);
  }
  return board;
}

test("FM in time: a sample is made once something uses the chip past the sample's start", () => {
  const board = countingBoard();
  const made = () => board.ym.stats.timerAOverflows;
  // Samples start every 1008 master clocks from the grid's origin. Nothing has looked past 0 yet.
  assert.equal(made(), 0);
  assert.equal(board.busRead(0, 0x4000) & 1, 0);
  // A status read at 1: the sample that started at 0 is made, and its timer step is seen.
  assert.equal(board.busRead(1, 0x4000) & 1, 1);
  assert.equal(made(), 1);
  // Up to and including the next sample's start nothing more; one past it, the next sample.
  board.busWrite(1, 0x4000, 0x27);
  board.busWrite(1, 0x4001, 0x15); // clear the flag
  assert.equal(board.busRead(1008, 0x4000) & 1, 0);
  assert.equal(made(), 1);
  assert.equal(board.busRead(1009, 0x4000) & 1, 1);
  assert.equal(made(), 2);
  // Catching up over a longer time makes every sample in between.
  board.syncTo(1008 * 10);
  assert.equal(made(), 10);
  board.syncTo(1008 * 10 + 1);
  assert.equal(made(), 11);
});

test("FM in time: only port 0 answers with the status; the others read 0 and do not use the chip", () => {
  const board = countingBoard();
  assert.equal(board.busRead(5000, 0x4001), 0);
  assert.equal(board.busRead(5000, 0x4002), 0);
  assert.equal(board.busRead(5000, 0x4003), 0);
  assert.equal(board.ym.stats.statusReads, 0);
  // Right after a data write the chip is busy: port 0 says so, the other ports still read 0.
  board.busWrite(5000, 0x4001, 0x05);
  assert.equal(board.busRead(5001, 0x4000) & 0x80, 0x80);
  assert.equal(board.busRead(5001, 0x4002), 0);
  // Busy ends 32 of the chip's ticks (42 master clocks each) after the next tick, counted from
  // the frame's start: written at 5000, next tick 5040, so busy until 5040 + 1344.
  assert.equal(board.busRead(5040 + 1343, 0x4000) & 0x80, 0x80);
  assert.equal(board.busRead(5040 + 1344, 0x4000) & 0x80, 0);
  // The same from the Z80's side of the map.
  assert.equal(board.read(0x4002), 0);
});

test("FM in time: an older state with a rewound sample resumes after the last mixed sample", () => {
  const board = countingBoard();
  board.syncTo(10081);
  const state = board.snapshot();
  state.timing[2] -= YM_MCLK_PER_SAMPLE;
  const copy = countingBoard();
  copy.restore(state);
  for (const chip of [board, copy]) chip.syncTo(11089);
  assert.deepEqual(copy.snapshot(), board.snapshot());
});

// End the first NTSC frame at the requested time, keeping the FM sample origin at zero.
function countingMachine(end: number) {
  const machine = new Genesis(cart([0x60fe]), { sound: true, bootOffsetMclk: 262 * 3420 - end });
  const board = countingBoard(machine.sound!);
  return { machine, board };
}

test("FM in time: a sample reached past the frame's end is counted only once", () => {
  // The frame ends at 10,000. The first sample boundary at or after that is 10,080 (10 * 1008).
  const END = 10000;
  const BOUNDARY = 10080;
  const samples = (touch: (board: SoundBoard) => void) => {
    const { machine, board } = countingMachine(END);
    board.syncTo(END);
    assert.equal(board.ym.stats.timerAOverflows, 10); // samples starting at 0 .. 9072
    touch(board);
    machine.runFrame();
    board.frameStart = END;
    board.syncTo(BOUNDARY + 1008 * 5 + 1);
    return board.ym.stats.timerAOverflows;
  };
  // Nothing past the end, or a use of the chip that stays short of the boundary: samples starting
  // at 0 .. 15,120, each once.
  assert.equal(
    samples(() => {}),
    16,
  );
  assert.equal(
    samples((b) => b.busRead(BOUNDARY, 0x4000)),
    16,
  );
  // A status read past the boundary (the Z80 finishing its instruction after the frame's end):
  // the sample starting at the boundary has already been made for that read.
  assert.equal(
    samples((b) => b.busRead(BOUNDARY + 1, 0x4000)),
    16,
  );
  assert.equal(
    samples((b) => {
      b.busWrite(BOUNDARY - 500, 0x4000, 0x22);
      b.busWrite(BOUNDARY + 30, 0x4001, 0);
    }),
    16,
  );
  // Choosing a register, reading another port or writing the tone chip there is not a use of the FM chip.
  assert.equal(
    samples((b) => b.busWrite(BOUNDARY + 30, 0x4000, 0x30)),
    16,
  );
  assert.equal(
    samples((b) => b.busRead(BOUNDARY + 30, 0x4002)),
    16,
  );
  assert.equal(
    samples((b) => b.psgWrite(BOUNDARY + 30, 0x9f)),
    16,
  );
  // Two boundaries past: neither sample repeats.
  assert.equal(
    samples((b) => b.busRead(BOUNDARY + 1009, 0x4000)),
    16,
  );

  // Even when a sample starts exactly at the frame boundary, it only counts once.
  const { machine, board: exact } = countingMachine(BOUNDARY);
  exact.syncTo(BOUNDARY);
  exact.busRead(BOUNDARY + 15, 0x4000);
  machine.runFrame();
  exact.frameStart = BOUNDARY;
  exact.syncTo(BOUNDARY + 1008 + 1);
  assert.equal(exact.ym.stats.timerAOverflows, 10 + 2);
});

test("FM in time: sample timing survives a saved state taken between frames", () => {
  const { machine, board } = countingMachine(10000);
  board.syncTo(10000);
  board.busRead(10081, 0x4000);
  machine.runFrame();
  const copy = new SoundBoard(new Uint8Array(0x2000), patternRom(0x1000));
  copy.setSampleGrid(0);
  copy.restore(decodeState(encodeState(board.snapshot())) as ReturnType<SoundBoard["snapshot"]>);
  for (const b of [board, copy]) b.syncTo(10080 + 1008 * 3 + 1);
  assert.equal(board.ym.stats.timerAOverflows, 14);
  assert.equal(copy.ym.snapshot().misc.join(), board.ym.snapshot().misc.join());
  assert.equal(copy.busRead(20000, 0x4000), board.busRead(20000, 0x4000));
});

test("board: samples come out at the requested rate and drain in order", () => {
  const zram = new Uint8Array(0x2000);
  const board = new SoundBoard(zram, patternRom(0x1000), { sampleRate: 44100 });
  assert.equal(board.sampleRate, 44100);
  // A tone straight into the tone chip.
  board.psgWrite(0, 0x8e);
  board.psgWrite(0, 0x0f);
  board.psgWrite(0, 0x90);
  board.syncTo(MASTER_CLOCK / 4);
  assert.ok(Math.abs(board.available - 44100 / 4) <= 1, `${board.available} samples`);
  const left = new Float32Array(20000);
  const right = new Float32Array(20000);
  const n = board.drain(left, right);
  assert.equal(n, board.stats.samples);
  assert.equal(board.available, 0);
  assert.ok(Math.abs(crossings(left.subarray(0, n)) - 220) <= 2, `${crossings(left.subarray(0, n))} crossings`);
  for (let i = 0; i < n; i++) assert.equal(left[i], right[i]);
  // One tone channel at full level is 1/12 of full scale, centred by the offset filter.
  const p = peak(left, 2000, n);
  assert.ok(p > 0.03 && p < 0.09, `peak ${p}`);
  // A small buffer takes a part; the rest stays.
  board.syncTo(MASTER_CLOCK / 2);
  const small = new Float32Array(100);
  assert.equal(board.drain(small, small), 100);
  assert.ok(board.available > 10000);
});

/** A 64 KB cartridge of our own: vectors, then `words` at $200. Handlers default to an endless loop. */
function cart(words: number[]): Uint8Array {
  const rom = new Uint8Array(0x10000);
  const w16 = (a: number, v: number) => {
    rom[a] = (v >> 8) & 0xff;
    rom[a + 1] = v & 0xff;
  };
  w16(0, 0xffff);
  w16(2, 0xff00);
  w16(6, 0x200);
  w16(0x1f0, 0x60fe);
  for (let v = 2; v < 64; v++) w16(v * 4 + 2, 0x1f0);
  words.forEach((w, i) => {
    w16(0x200 + i * 2, w);
  });
  return rom;
}

/**
 * A Z80 program of our own: sets up a 440 Hz sine on FM channel 1 from a table, programs the
 * tone chip (silent), then loops counting at $1F10 and copying the byte the 68000 posts at
 * $1F00 to $1F11.
 */
const TONE_PROGRAM = [
  0x21,
  0x30,
  0x00, // LD HL,table
  0x06,
  0x0e, // LD B,14
  0x7e,
  0x32,
  0x00,
  0x40,
  0x23, // LD A,(HL) ; LD ($4000),A ; INC HL
  0x7e,
  0x32,
  0x01,
  0x40,
  0x23, // LD A,(HL) ; LD ($4001),A ; INC HL
  0x10,
  0xf4, // DJNZ
  0x3e,
  0x8e,
  0x32,
  0x11,
  0x7f, // tone chip: period low
  0x3e,
  0x0f,
  0x32,
  0x11,
  0x7f, // period high
  0x3e,
  0x9f,
  0x32,
  0x11,
  0x7f, // attenuation 15
  0x21,
  0x10,
  0x1f,
  0x34, // loop: LD HL,$1F10 ; INC (HL)
  0x3a,
  0x00,
  0x1f,
  0x32,
  0x11,
  0x1f, // LD A,($1F00) ; LD ($1F11),A
  0x18,
  0xf4, // JR loop
  0,
  0,
  0,
  0,
  // table at $30: register, value
  0x30,
  0x01,
  0x40,
  0x00,
  0x50,
  0x1f,
  0x60,
  0x00,
  0x70,
  0x00,
  0x80,
  0x0f,
  0x44,
  0x7f,
  0x48,
  0x7f,
  0x4c,
  0x7f,
  0xb0,
  0x07,
  0xb4,
  0xc0,
  0xa4,
  0x24,
  0xa0,
  0x3b,
  0x28,
  0xf0,
];

/**
 * A 68000 program that uploads 128 bytes from ROM $400 to the Z80, restarts it, and then loops:
 * count in RAM, take the Z80 bus, post a byte, give the bus back, write the tone chip.
 */
function uploaderCart(z80Program: number[]): Uint8Array {
  const rom = cart([
    0x33fc,
    0x0100,
    0x00a1,
    0x1100, // move.w #$0100,$A11100   request the bus
    0x33fc,
    0x0100,
    0x00a1,
    0x1200, // move.w #$0100,$A11200   release reset
    0x41f8,
    0x0400, // lea $0400.w,a0
    0x43f9,
    0x00a0,
    0x0000, // lea $A00000,a1
    0x707f, // moveq #127,d0
    0x12d8, // move.b (a0)+,(a1)+
    0x51c8,
    0xfffc, // dbra d0
    0x33fc,
    0x0000,
    0x00a1,
    0x1200, // reset the Z80
    0x33fc,
    0x0000,
    0x00a1,
    0x1100, // give the bus back
    0x33fc,
    0x0100,
    0x00a1,
    0x1200, // release reset: the program starts
    0x5278,
    0x8000, // main: addq.w #1,$FFFF8000
    0x33fc,
    0x0100,
    0x00a1,
    0x1100, // request the bus
    0x13c1,
    0x00a0,
    0x1f00, // move.b d1,$A01F00
    0x33fc,
    0x0000,
    0x00a1,
    0x1100, // give it back
    0x5201, // addq.b #1,d1
    0x13fc,
    0x009f,
    0x00c0,
    0x0011, // move.b #$9F,$C00011
    0x60da, // bra main
  ]);
  rom.set(z80Program, 0x400);
  return rom;
}

test("machine: sound is off unless asked for, and chip writes are then dropped as before", () => {
  const m = new Genesis(cart([0x60fe]));
  assert.equal(m.sound, null);
  m.write16(0xa11100, 0x0100);
  m.write16(0xa11200, 0x0100);
  m.write8(0xa04000, 0x2a);
  m.write8(0xc00011, 0x9f);
  assert.equal(m.read8(0xa04000), 0);
  assert.equal(m.counts.get("sound: FM chip write (ignored)"), 1);
  assert.equal(m.counts.get("sound: PSG write (ignored)"), 1);
  assert.equal(m.counts.get("sound: FM chip status read (stub answers 0)"), 1);
  assert.equal("sound" in m.snapshot(), false);
});

test("machine: the 68000 reaches the FM chip at $A04000, the tone chip at $C00011, and shares the Z80's RAM", () => {
  const m = new Genesis(cart([0x60fe]), { sound: true });
  const sound = m.sound!;
  // Without the bus nothing gets through.
  m.write8(0xa04000, 0x2a);
  assert.equal(sound.ym.stats.writes[0x2a], 0);
  m.write16(0xa11100, 0x0100);
  m.write16(0xa11200, 0x0100);
  assert.equal(sound.running, false);
  m.write8(0xa04000, 0x2a);
  m.write8(0xa04001, 0x44);
  m.write8(0xa04002, 0xb4);
  m.write8(0xa04003, 0x80);
  assert.equal(sound.ym.stats.dacWrites, 1);
  assert.equal(sound.ym.stats.writes[256 + 0xb4], 1);
  // Status: start timer A with one sample to go, run a frame, read the flag from the 68000.
  for (const [a, v] of [
    [0x24, 0xff],
    [0x25, 0x03],
    [0x27, 0x05],
  ]) {
    m.write8(0xa04000, a);
    m.write8(0xa04001, v);
  }
  m.runFrame();
  assert.equal(m.read8(0xa04000) & 1, 1);
  // The tone chip, by byte and by word.
  m.write8(0xc00011, 0x9f);
  m.write16(0xc00010, 0x0085);
  assert.equal(sound.psg.writes, 2);
  assert.equal(sound.psg.period[0], 5);
  // The bank register and the Z80's RAM through the 68000's window.
  m.write8(0xa06000, 1);
  assert.equal(sound.stats.bankWrites, 1);
  m.write8(0xa00123, 0x77);
  assert.equal(sound.read(0x0123), 0x77);
  assert.equal(m.zram[0x123], 0x77);
  m.write16(0xa11100, 0x0000);
  assert.equal(sound.running, true);
});

test("machine: a Z80 program uploaded by the 68000 plays a 440 Hz tone", () => {
  const m = new Genesis(uploaderCart(TONE_PROGRAM), { sound: true });
  const sound = m.sound!;
  const left = new Float32Array(4096);
  const right = new Float32Array(4096);
  const all: number[] = [];
  for (let f = 0; f < 64; f++) {
    m.runFrame();
    const n = sound.drain(left, right);
    // Skip the first frames: upload, and the offset filter settling.
    if (f >= 4) for (let i = 0; i < n; i++) all.push(left[i]);
  }
  assert.equal(sound.stats.z80Resets, 1);
  assert.equal(sound.ym.stats.keyOns, 1);
  assert.equal(sound.ym.stats.writes[0xa0], 1);
  assert.equal(sound.psg.writes >= 3, true);
  assert.equal(sound.stats.pcOutsideRam, 0);
  assert.ok(sound.z80.instructions > 100000);
  // 60 frames at 59.92 frames per second.
  const seconds = all.length / 48000;
  assert.ok(Math.abs(seconds - 60 / 59.92) < 0.002, `${seconds} s`);
  assert.ok(Math.abs(crossings(all) / seconds - 880) <= 3, `${crossings(all) / seconds} crossings per second`);
  // One FM channel at full level is a sixth of full scale.
  assert.ok(Math.abs(peak(all) - 1 / 6) < 0.01, `peak ${peak(all)}`);
  // The Z80 saw the bytes the 68000 posted (it may be one behind), and kept counting.
  assert.ok(((m.zram[0x1f00] - m.zram[0x1f11]) & 0xff) <= 1, `${m.zram[0x1f00]} posted, ${m.zram[0x1f11]} seen`);
  assert.ok(m.zram[0x1f00] > 0);
});

test("machine: the frame interrupt reaches the Z80 once per frame", () => {
  const m = new Genesis(cart([0x60fe]), { sound: true });
  m.write16(0xa11100, 0x0100);
  m.write16(0xa11200, 0x0100);
  COUNTING_PROGRAM.forEach((b, i) => {
    m.write8(0xa00000 + i, b);
  });
  COUNTING_HANDLER.forEach((b, i) => {
    m.write8(0xa00038 + i, b);
  });
  m.write16(0xa11200, 0x0000);
  m.write16(0xa11100, 0x0000);
  m.write16(0xa11200, 0x0100);
  for (let f = 0; f < 20; f++) m.runFrame();
  assert.equal(m.zram[0x1000], 20);
  assert.equal(m.sound!.z80.interrupts, 20);
});

const regsOf = (m: Genesis) => [...m.cpu.r, m.cpu.pc, m.cpu.getSR(), m.cpu.cycles, m.cpu.instructions].join(",");

test("machine: with bus stealing off, the 68000 side is identical with sound on and off (our own cartridge)", () => {
  // The Z80 program writes the tone chip through the 68000's bus, which costs the 68000 time
  // unless that is switched off (the next test is about the cost).
  const rom = uploaderCart(TONE_PROGRAM);
  const off = new Genesis(rom);
  const on = new Genesis(rom, { sound: { busStealing: false } });
  for (let f = 0; f < 40; f++) {
    off.runFrame();
    on.runFrame();
    assert.deepEqual(on.ram, off.ram, `work RAM differs after frame ${f}`);
    assert.equal(regsOf(on), regsOf(off), `registers differ after frame ${f}`);
  }
  assert.deepEqual(on.vdp.vram, off.vdp.vram);
  // The comparison means something: the 68000 ran its loop, and only one side ran the Z80.
  assert.ok(((off.ram[0x8000] << 8) | off.ram[0x8001]) > 1000);
  assert.ok(on.sound!.z80.instructions > 50000);
  assert.ok(on.zram[0x1f10] !== off.zram[0x1f10] || on.zram[0x1f11] !== off.zram[0x1f11]);
});

test("machine: Z80 reads through the bank window take their time off the 68000", () => {
  // The Z80 does nothing but read the cartridge: LD A,($8000) ; JR to it.
  const rom = uploaderCart([0x3a, 0x00, 0x80, 0x18, 0xfb]);
  const silent = new Genesis(rom);
  const free = new Genesis(rom, { sound: { busStealing: false } });
  const real = new Genesis(rom, { sound: true });
  const start = real.cpu.cycles;
  for (let f = 0; f < 20; f++) for (const m of [silent, free, real]) m.runFrame();
  // Switched off, nothing changes for the 68000.
  assert.deepEqual(free.ram, silent.ram);
  assert.equal(regsOf(free), regsOf(silent));
  assert.equal(free.sound!.stats.busStolenMclk, 0);
  assert.ok(free.sound!.stats.busAccesses > 20000);
  // Switched on (the default), the same stretch of time holds fewer 68000 instructions, by the
  // share of it that the Z80's accesses took: 70 or 77 master clocks each.
  const stats = real.sound!.stats;
  assert.ok(stats.busAccesses > 20000);
  assert.ok(stats.busStolenMclk >= stats.busAccesses * 70 && stats.busStolenMclk <= stats.busAccesses * 77);
  assert.equal(stats.busStolenMclk % 7, 0);
  assert.equal(real.sound!.stolenMclk, 0); // all of it charged
  const share = stats.busStolenMclk / 7 / (real.cpu.cycles - start);
  assert.ok(share > 0.1, `share ${share}`);
  const ratio = real.cpu.instructions / silent.cpu.instructions;
  assert.ok(Math.abs(ratio - (1 - share)) < 0.01, `instructions ratio ${ratio}, time left ${1 - share}`);
  assert.ok(((real.ram[0x8000] << 8) | real.ram[0x8001]) < ((silent.ram[0x8000] << 8) | silent.ram[0x8001]));
});

test("machine: with bus stealing off, the 68000 side is identical with sound on and off (the real ROM, when present)", (t) => {
  const cfgPath = localPath("config.json");
  if (!existsSync(cfgPath)) {
    t.skip("no local configuration");
    return;
  }
  const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
  if (!cfg.romPath || !existsSync(cfg.romPath)) {
    t.skip("no local ROM");
    return;
  }
  const rom = new Uint8Array(readFileSync(cfg.romPath));
  const off = new Genesis(rom);
  // A game whose sound program reads the cartridge slows the 68000 by doing so; only with that
  // cost switched off does the 68000 side not depend on the Z80 running.
  const on = new Genesis(rom, { sound: { busStealing: false } });
  for (let f = 0; f < 700; f++) {
    // Press Start now and then, so more than the opening runs.
    const buttons = f % 150 >= 140 ? 0x80 : 0;
    off.setButtons(0, buttons);
    on.setButtons(0, buttons);
    off.runFrame();
    on.runFrame();
    // A game whose 68000 writes the FM chip itself waits on the chip's busy flag. Without sound
    // that flag is a stub that always answers "free", so the 68000 side differs for a reason
    // that has nothing to do with bus stealing, and this comparison says nothing for that game.
    if (off.counts.has("sound: FM chip status read (stub answers 0)")) {
      t.skip("this game's 68000 polls the FM chip's status, so its timing depends on the sound chips");
      return;
    }
    if (f % 20 === 19) {
      let differing = 0;
      for (let i = 0; i < 0x10000; i++) if (on.ram[i] !== off.ram[i]) differing++;
      assert.equal(differing, 0, `frame ${f}: ${differing} bytes of work RAM differ`);
      assert.equal(regsOf(on), regsOf(off), `registers differ after frame ${f}`);
    }
  }
  assert.deepEqual(on.vdp.vram, off.vdp.vram);
  // And the game's sound program really ran on one side.
  assert.ok(on.sound!.z80.instructions > 1000000);
  assert.equal(on.sound!.stats.pcOutsideRam, 0);
});

test("machine: a saved state carries the sound, and continues sample for sample", () => {
  const rom = uploaderCart(TONE_PROGRAM);
  const play = (m: Genesis, frames: number): number[] => {
    const left = new Float32Array(4096);
    const right = new Float32Array(4096);
    const out: number[] = [];
    for (let f = 0; f < frames; f++) {
      m.runFrame();
      const n = m.sound!.drain(left, right);
      for (let i = 0; i < n; i++) out.push(left[i], right[i]);
    }
    return out;
  };
  const m = new Genesis(rom, { sound: true });
  play(m, 10);
  const state = m.snapshot();
  const bytes = encodeState(state);
  const expected = play(m, 6);
  const z80After = JSON.stringify(m.sound!.z80.snapshot());
  assert.ok(peak(expected) > 0.1);

  m.restore(state);
  assert.equal(m.sound!.available, 0);
  assert.deepEqual(play(m, 6), expected);
  assert.equal(JSON.stringify(m.sound!.z80.snapshot()), z80After);

  const fresh = new Genesis(rom, { sound: true });
  fresh.restore(decodeState(bytes) as MachineState);
  assert.deepEqual(play(fresh, 6), expected);
  assert.equal(JSON.stringify(fresh.sound!.z80.snapshot()), z80After);
});

test("machine: states without sound load into a machine with it, and the other way round", () => {
  const rom = uploaderCart(TONE_PROGRAM);
  const silent = new Genesis(rom);
  for (let f = 0; f < 10; f++) silent.runFrame();
  const old = decodeState(encodeState(silent.snapshot())) as MachineState;
  assert.equal(old.sound, undefined);

  // Into a machine with sound: the Z80 restarts the program found in its RAM.
  const m = new Genesis(rom, { sound: true });
  for (let f = 0; f < 3; f++) m.runFrame();
  m.restore(old);
  const sound = m.sound!;
  assert.equal(sound.z80.pc, 0);
  const before = sound.ym.stats.keyOns;
  for (let f = 0; f < 5; f++) {
    m.runFrame();
    silent.runFrame();
  }
  assert.equal(sound.ym.stats.keyOns, before + 1);
  // The Z80's bus requests cost the machine with sound real time, so its loop counter at $8000
  // may lag by one at some frame ends; all else is the same.
  const counter = (g: Genesis) => (g.ram[0x8000] << 8) | g.ram[0x8001];
  assert.ok(Math.abs(counter(m) - counter(silent)) <= 1, `${counter(m)} vs ${counter(silent)}`);
  const rest = (g: Genesis) => [...g.ram.slice(0, 0x8000), ...g.ram.slice(0x8002)];
  assert.deepEqual(rest(m), rest(silent));
  assert.ok(sound.available > 3000);

  // A state with sound into a machine without: the sound part is ignored.
  const withSound = m.snapshot();
  assert.ok(withSound.sound);
  const plain = new Genesis(rom);
  plain.restore(decodeState(encodeState(withSound)) as MachineState);
  plain.runFrame();
  m.runFrame();
  assert.deepEqual(plain.ram, m.ram);
});

import { SampleRing } from "../../player/audio.ts";
import { localPath } from "../../games/shared/localdata.ts";

/**
 * Plays `seconds` of a 440 Hz tone through a ring: the game side pushes a frame's worth of
 * samples at a time, `speed` times faster than the sound card takes them in blocks of 128.
 */
function playThrough(ring: SampleRing, seconds: number, speed: number, pushWhile: (t: number) => boolean = () => true) {
  const rate = 48000;
  const frame = new Float32Array(1024);
  const outL = new Float32Array(128);
  const outR = new Float32Array(128);
  const heard: number[] = [];
  let produced = 0;
  let owed = 0;
  let minFill = Infinity;
  let maxFill = 0;
  for (let block = 0; block * 128 < seconds * rate; block++) {
    const t = (block * 128) / rate;
    // The game side: one frame every 1/59.92 s of its own time.
    owed += (128 / rate) * 59.92 * speed;
    while (owed >= 1) {
      owed -= 1;
      if (!pushWhile(t)) continue;
      const n = 801;
      for (let i = 0; i < n; i++) frame[i] = Math.sin((2 * Math.PI * 440 * (produced + i)) / rate);
      produced += n;
      ring.write(frame, frame, n);
    }
    ring.read(outL, outR, 128);
    for (let i = 0; i < 128; i++) heard.push(outL[i]);
    if (t > 1) {
      minFill = Math.min(minFill, ring.fill);
      maxFill = Math.max(maxFill, ring.fill);
    }
  }
  return { heard, minFill, maxFill };
}

test("audio ring: steady play keeps the buffer near its target and the tone clean", () => {
  const ring = new SampleRing(2400 * 8, 2400);
  const { heard, minFill, maxFill } = playThrough(ring, 10, 1);
  assert.equal(ring.underruns, 0);
  assert.equal(ring.dropped, 0);
  assert.ok(minFill > 1200 && maxFill < 3600, `fill ${minFill} to ${maxFill}`);
  // Nine seconds of 440 Hz after the first second (start-up silence included in that second).
  const tail = heard.slice(48000);
  assert.ok(Math.abs(crossings(tail) / 9 - 880) < 3, `${crossings(tail) / 9} crossings per second`);
  // No clicks: a 440 Hz sine never moves more than 0.06 between samples.
  for (let i = 1; i < tail.length; i++) assert.ok(Math.abs(tail[i] - tail[i - 1]) < 0.07, `jump at ${i}`);
});

test("audio ring: clocks that disagree are absorbed without dropping or running dry", () => {
  for (const speed of [1.003, 0.997]) {
    const ring = new SampleRing(2400 * 8, 2400);
    const { minFill, maxFill } = playThrough(ring, 60, speed);
    assert.equal(ring.underruns, 0, `speed ${speed}`);
    assert.equal(ring.dropped, 0, `speed ${speed}`);
    // Latency settles instead of growing: a 0.3% disagreement moves the level by about 30%.
    assert.ok(minFill > 900 && maxFill < 4200, `speed ${speed}: fill ${minFill} to ${maxFill}`);
  }
});

test("audio ring: a game running far ahead has samples dropped, never a growing delay", () => {
  const ring = new SampleRing(2400 * 8, 2400);
  const { maxFill } = playThrough(ring, 5, 8);
  assert.ok(ring.dropped > 5 * 48000 * 6);
  assert.ok(maxFill <= 2400 * 3, `fill reached ${maxFill}`);
});

test("audio ring: when the game stops there is silence, and play resumes once refilled", () => {
  const ring = new SampleRing(2400 * 8, 2400);
  // Pushes stop between 2 s and 3 s.
  const { heard } = playThrough(ring, 5, 1, (t) => t < 2 || t >= 3);
  assert.equal(ring.underruns, 1);
  assert.equal(peak(heard, 105600, 139200), 0); // 2.2 s to 2.9 s
  assert.ok(peak(heard, 48000, 91200) > 0.99);
  assert.ok(peak(heard, 168000, 240000) > 0.99);
  ring.clear();
  assert.equal(ring.fill, 0);
});

test("audio ring: its source text stands alone, as the audio thread needs", () => {
  // The worklet is built from this text; it must not lean on anything else in the module.
  const Standalone = new Function(`${SampleRing.toString()}; return SampleRing;`)() as typeof SampleRing;
  const ring = new Standalone(4096, 256);
  const data = new Float32Array(600).fill(0.5);
  ring.write(data, data, 600);
  const out = new Float32Array(128);
  ring.read(out, out, 128);
  assert.ok(Math.abs(out[100] - 0.5) < 1e-6);
  assert.ok(ring.fill > 400 && ring.fill < 480);
});

test("audio ring: a pile-up before play starts is trimmed to the target at once", () => {
  const ring = new SampleRing(2400 * 8, 2400);
  const burst = new Float32Array(801).fill(0.25);
  for (let i = 0; i < 8; i++) ring.write(burst, burst, 801); // 6408 waiting, under the hard limit
  const out = new Float32Array(128);
  ring.read(out, out, 128);
  assert.ok(Math.abs(out[0] - 0.25) < 1e-6);
  assert.ok(ring.fill <= 2400 + 512 && ring.fill > 2400, `fill ${ring.fill}`);
  assert.ok(ring.dropped > 3000);
});

test("board: the optional output low-pass dulls high tones and leaves low ones", () => {
  const level = (period: number, lowPassHz: number) => {
    const board = new SoundBoard(new Uint8Array(0x2000), patternRom(0x1000), { lowPassHz });
    board.psgWrite(0, 0x80 | (period & 15));
    board.psgWrite(0, period >> 4);
    board.psgWrite(0, 0x90);
    board.syncTo(MASTER_CLOCK / 2);
    const left = new Float32Array(24100);
    const n = board.drain(left, left);
    let sum = 0;
    for (let i = 12000; i < n; i++) sum += left[i] * left[i];
    return Math.sqrt(sum / (n - 12000));
  };
  // Period 16 is 6.99 kHz, period 508 is 220 Hz. Corner at 3.39 kHz.
  assert.ok(level(16, 3390) < level(16, 0) * 0.55, `high tone ${level(16, 3390) / level(16, 0)}`);
  assert.ok(level(508, 3390) > level(508, 0) * 0.85, `low tone ${level(508, 3390) / level(508, 0)}`);
});

test("board: the console's output low-pass is on unless switched off, so harsh upper partials are dulled", () => {
  // A 6.99 kHz square wave from the tone chip (period 16) and a 220 Hz one (period 508).
  const level = (period: number, options: SoundOptions) => {
    const board = new SoundBoard(new Uint8Array(0x2000), patternRom(0x1000), options);
    board.psgWrite(0, 0x80 | (period & 15));
    board.psgWrite(0, period >> 4);
    board.psgWrite(0, 0x90);
    board.syncTo(MASTER_CLOCK / 2);
    const left = new Float32Array(24100);
    const n = board.drain(left, left);
    let sum = 0;
    for (let i = 12000; i < n; i++) sum += left[i] * left[i];
    return Math.sqrt(sum / (n - 12000));
  };
  assert.equal(OUTPUT_LOW_PASS_HZ, 5000);
  assert.equal(level(16, {}), level(16, { lowPassHz: OUTPUT_LOW_PASS_HZ }));
  // 6 dB per octave from 5 kHz: the 6.99 kHz tone keeps well under two thirds of its level.
  const high = level(16, {}) / level(16, { lowPassHz: 0 });
  assert.ok(high > 0.4 && high < 0.65, `high tone ${high}`);
  const low = level(508, {}) / level(508, { lowPassHz: 0 });
  assert.ok(low > 0.9, `low tone ${low}`);
});
