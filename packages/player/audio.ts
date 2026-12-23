// Browser side of the sound: plays the samples the runtime makes. No packages.
//
//   const audio = createAudioOutput();
//   const machine = new Genesis(rom, { sound: { sampleRate: audio.sampleRate } });
//   ... after every machine.runFrame():
//   const n = machine.sound.drain(left, right);
//   audio.push(left, right, n);
//
// How it works. The page's frame loop makes about 800 samples per frame and hands them over;
// the sound card takes 128 at a time on its own clock. Between the two sits a small ring
// buffer, inside an AudioWorklet (code that the browser runs on its audio thread; it is created
// here from a string, so nothing extra has to be served). Where there is no AudioWorklet, a
// ScriptProcessorNode on the main thread does the same job.
//
// Staying in step. The buffer aims to hold `targetMs` of sound. The two clocks never agree
// exactly, so the reader plays up to one percent faster or slower to steer the fill level
// back to the target; latency therefore cannot creep up. If the buffer still gets far too full
// (the game ran ahead: fast forward, a burst after a stall) the oldest samples are dropped; if
// it runs empty there is silence until it has refilled to the target.
//
// Browsers start sound only after the user has clicked or pressed a key. Until then, and
// whenever the output is not running, pushed samples are thrown away rather than queued.

/**
 * A stereo ring buffer read at a slightly variable speed. It is used on the audio thread: its
 * source text is sent there, so it must not refer to anything outside itself.
 */
export class SampleRing {
  /** Samples waiting, and the counters the page shows. */
  fill = 0;
  underruns = 0;
  dropped = 0;

  private left: Float32Array;
  private right: Float32Array;
  private mask: number;
  private target: number;
  private readAt = 0;
  private fraction = 0;
  private priming = true;
  /** The fill level averaged over about a second: what the playing speed is steered by. */
  private average = 0;

  /** `capacity` (samples, rounded up to a power of two) must be several times `target`. */
  constructor(capacity: number, target: number) {
    let size = 1024;
    while (size < capacity) size *= 2;
    this.left = new Float32Array(size);
    this.right = new Float32Array(size);
    this.mask = size - 1;
    this.target = target;
  }

  clear(): void {
    this.fill = 0;
    this.fraction = 0;
    this.priming = true;
  }

  /** Adds `count` samples. More than three times the target waiting: the oldest are dropped. */
  write(left: Float32Array, right: Float32Array, count: number): void {
    const size = this.mask + 1;
    let at = (this.readAt + this.fill) & this.mask;
    // More than the buffer holds at once: keep the newest.
    const first = count > this.mask ? count - this.mask : 0;
    for (let i = first; i < count; i++) {
      this.left[at] = left[i];
      this.right[at] = right[i];
      at = (at + 1) & this.mask;
    }
    this.fill += count - first;
    const limit = Math.min(size - 1, this.target * 3);
    if (this.fill > limit) {
      const drop = this.fill - Math.min(this.target, limit);
      this.readAt = (this.readAt + drop) & this.mask;
      this.fill -= drop;
      this.dropped += drop;
    }
  }

  /** Fills `count` output samples, playing a little fast or slow to keep the fill near the target. */
  read(outL: Float32Array, outR: Float32Array, count: number): void {
    let i = 0;
    if (this.priming && this.fill >= this.target) {
      this.priming = false;
      // Start from the target, not from whatever piled up while nothing was playing.
      const extra = this.fill - (this.target + 512);
      if (extra > 0) {
        this.readAt = (this.readAt + extra) & this.mask;
        this.fill -= extra;
        this.dropped += extra;
      }
      this.average = this.fill;
    }
    if (!this.priming) {
      // Samples arrive a frame at a time, so the fill level saws up and down; steering by its
      // average keeps the pitch steady.
      this.average += (this.fill - this.average) * 0.002;
      let error = (this.average - this.target) / this.target;
      if (error > 1) error = 1;
      if (error < -1) error = -1;
      const step = 1 + 0.01 * error;
      const l = this.left;
      const r = this.right;
      const mask = this.mask;
      let at = this.readAt;
      let fraction = this.fraction;
      let fill = this.fill;
      for (; i < count && fill >= 2; i++) {
        const next = (at + 1) & mask;
        outL[i] = l[at] + (l[next] - l[at]) * fraction;
        outR[i] = r[at] + (r[next] - r[at]) * fraction;
        fraction += step;
        while (fraction >= 1 && fill > 0) {
          fraction -= 1;
          at = (at + 1) & mask;
          fill--;
        }
      }
      this.readAt = at;
      this.fraction = fraction;
      this.fill = fill;
      if (i < count) {
        // Ran dry: silence now, and wait for the buffer to refill before starting again.
        this.underruns++;
        this.priming = true;
        this.fraction = 0;
      }
    }
    for (; i < count; i++) {
      outL[i] = 0;
      outR[i] = 0;
    }
  }
}

export interface AudioOutputOptions {
  /** Samples per second to ask the browser for. Default 48000. */
  sampleRate?: number;
  /** Sound held in the buffer, in milliseconds: the added delay. Default 50. */
  targetMs?: number;
  /** Start (and restart) the output on the user's first click or key press. Default true. */
  autoResume?: boolean;
}

export interface AudioOutput {
  /** The rate the browser granted: make the machine's samples at this rate. */
  readonly sampleRate: number;
  /** Hands over `count` samples (-1 to 1) from each array. Dropped while the output is not running. */
  push(left: Float32Array, right: Float32Array, count: number): void;
  /** 0 (silent) to 1 (full). */
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  /** Starts the output. Must be called from a click or key handler the first time. */
  resume(): Promise<void>;
  suspend(): Promise<void>;
  /**
   * Holds the sound off while nothing plays (paused, a menu, panels, a hidden page): the sound
   * thread stops. A key or click meanwhile does not start it; letting go starts it again if it was
   * running or was asked for meanwhile.
   */
  hold(on: boolean): void;
  /** Throws away what is waiting (after loading a state, for instance). */
  clear(): void;
  /** What the page can show: whether sound is flowing, the buffer's fill, and trouble counters. */
  status(): { running: boolean; bufferedMs: number; underruns: number; dropped: number; worklet: boolean };
  close(): void;
}

const PROCESSOR = "sf-sample-player";

/** The audio thread's program: the ring above plus a processor that reads from it. */
function workletSource(): string {
  return `${SampleRing.toString()}
class Player extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options.processorOptions;
    this.ring = new SampleRing(o.capacity, o.target);
    this.blocks = 0;
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.clear) this.ring.clear();
      else this.ring.write(d.left, d.right, d.count);
    };
  }
  process(inputs, outputs) {
    const out = outputs[0];
    this.ring.read(out[0], out.length > 1 ? out[1] : out[0], out[0].length);
    if (++this.blocks % 32 === 0) this.port.postMessage({ fill: this.ring.fill, underruns: this.ring.underruns, dropped: this.ring.dropped });
    return true;
  }
}
registerProcessor("${PROCESSOR}", Player);
`;
}

export function createAudioOutput(options: AudioOutputOptions = {}): AudioOutput {
  const Context: typeof AudioContext =
    (window as unknown as { AudioContext: typeof AudioContext; webkitAudioContext: typeof AudioContext }).AudioContext ??
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  let ctx: AudioContext;
  try {
    ctx = new Context({ sampleRate: options.sampleRate ?? 48000, latencyHint: "interactive" });
  } catch {
    ctx = new Context(); // a browser that will not take a rate: use its own
  }
  const rate = ctx.sampleRate;
  const target = Math.round(((options.targetMs ?? 50) * rate) / 1000);
  const capacity = target * 8;
  const gain = ctx.createGain();
  gain.connect(ctx.destination);

  let volume = 1;
  let muted = false;
  let closed = false;
  // Exactly one of these carries the samples once set up.
  let port: MessagePort | null = null;
  let ring: SampleRing | null = null;
  let node: AudioNode | null = null;
  const seen = { fill: 0, underruns: 0, dropped: 0 };

  const useScriptProcessor = () => {
    const local = new SampleRing(capacity, Math.max(target, 2048));
    const sp = ctx.createScriptProcessor(1024, 0, 2);
    sp.onaudioprocess = (e) => {
      const out = e.outputBuffer;
      local.read(out.getChannelData(0), out.getChannelData(1), out.length);
    };
    sp.connect(gain);
    ring = local;
    node = sp;
  };

  if (ctx.audioWorklet && typeof AudioWorkletNode !== "undefined") {
    const url = URL.createObjectURL(new Blob([workletSource()], { type: "text/javascript" }));
    ctx.audioWorklet
      .addModule(url)
      .then(() => {
        if (closed) return;
        const worklet = new AudioWorkletNode(ctx, PROCESSOR, {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          processorOptions: { capacity, target },
        });
        worklet.port.onmessage = (e) => {
          seen.fill = e.data.fill;
          seen.underruns = e.data.underruns;
          seen.dropped = e.data.dropped;
        };
        worklet.connect(gain);
        port = worklet.port;
        node = worklet;
      })
      .catch(() => {
        if (!closed) useScriptProcessor();
      })
      .finally(() => URL.revokeObjectURL(url));
  } else {
    useScriptProcessor();
  }

  const resume = async () => {
    if (!closed && ctx.state !== "running") await ctx.resume();
  };
  let held = false;
  /** Set when the hold stopped running sound, or a key or click asked for sound while held. */
  let wanted = false;
  /** The suspend or resume on its way, if any; `gen` counts hold changes, so one that came meanwhile is acted on once it settles. */
  let busy: "" | "suspend" | "resume" = "";
  let gen = 0;
  /** Brings the context to what the hold asks for, one step at a time; never repeats a step that failed. */
  const sync = () => {
    if (busy || closed) return;
    const started = gen;
    const done = () => {
      busy = "";
      if (started !== gen) sync();
    };
    if (held) {
      if (ctx.state !== "running") return;
      busy = "suspend";
      ctx
        .suspend()
        .catch(() => {})
        .then(done);
    } else if (ctx.state === "running") wanted = false;
    else if (wanted) {
      wanted = false;
      busy = "resume";
      ctx
        .resume()
        .catch(() => {})
        .then(done);
    }
  };
  // The browser's rule: sound may start only from a user's own action. Any click or key will do.
  // While held it is only remembered; otherwise it starts the sound at once, inside the key or click.
  const onGesture = () => {
    wanted = true;
    if (held) return;
    gen++;
    sync();
  };
  if (options.autoResume ?? true) {
    window.addEventListener("pointerdown", onGesture, true);
    window.addEventListener("keydown", onGesture, true);
  }

  const applyGain = () => {
    const level = muted ? 0 : volume;
    // A short glide instead of a jump, which would click.
    gain.gain.setTargetAtTime(level, ctx.currentTime, 0.015);
  };

  return {
    sampleRate: rate,
    push(left, right, count) {
      if (closed || count <= 0 || ctx.state !== "running") return;
      if (port) {
        const l = left.slice(0, count);
        const r = right.slice(0, count);
        port.postMessage({ left: l, right: r, count }, [l.buffer, r.buffer]);
      } else if (ring) {
        ring.write(left, right, count);
      }
    },
    setVolume(v) {
      volume = Math.min(1, Math.max(0, v));
      applyGain();
    },
    setMuted(m) {
      muted = m;
      applyGain();
    },
    resume,
    hold(on) {
      if (on === held || closed) return;
      held = on;
      gen++;
      if (on && (ctx.state === "running" || busy === "resume")) wanted = true;
      sync();
    },
    async suspend() {
      if (!closed && ctx.state === "running") await ctx.suspend();
    },
    clear() {
      if (port) port.postMessage({ clear: true });
      else if (ring) ring.clear();
    },
    status() {
      const from = ring ?? seen;
      return {
        running: !closed && ctx.state === "running" && node !== null,
        bufferedMs: (from.fill * 1000) / rate,
        underruns: from.underruns,
        dropped: from.dropped,
        worklet: port !== null,
      };
    },
    close() {
      closed = true;
      window.removeEventListener("pointerdown", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
      if (node) node.disconnect();
      void ctx.close();
    },
  };
}
