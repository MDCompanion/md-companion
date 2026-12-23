// The sound hold (audio.ts hold): stops the sound thread while nothing plays, and starts it again
// only when it ran before or a key or click asked for it meanwhile.
import { test } from "node:test";
import assert from "node:assert/strict";

class FakeContext {
  state = "suspended";
  sampleRate = 48000;
  currentTime = 0;
  destination = {};
  calls: string[] = [];
  createGain() {
    return { connect() {}, gain: { setTargetAtTime() {} } };
  }
  createScriptProcessor() {
    return { connect() {}, disconnect() {}, onaudioprocess: null };
  }
  async resume() {
    this.calls.push("resume");
    this.state = "running";
  }
  async suspend() {
    this.calls.push("suspend");
    this.state = "suspended";
  }
  async close() {
    this.state = "closed";
  }
}

const listeners = new Map<string, () => void>();
let made: FakeContext | null = null;
(globalThis as Record<string, unknown>).window = {
  AudioContext: class extends FakeContext {
    constructor() {
      super();
      made = this;
    }
  },
  addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
  removeEventListener: () => {},
};

const { createAudioOutput } = await import("../audio.ts");
const settle = () => new Promise((done) => setTimeout(done, 0));

function fresh() {
  const audio = createAudioOutput();
  const ctx = made!;
  const key = async () => {
    listeners.get("keydown")!();
    await settle();
  };
  return { audio, ctx, key };
}

test("a hold stops running sound and letting go starts it again", async () => {
  const { audio, ctx, key } = fresh();
  await key();
  assert.equal(ctx.state, "running");
  audio.hold(true);
  await settle();
  assert.equal(ctx.state, "suspended");
  audio.hold(false);
  await settle();
  assert.equal(ctx.state, "running");
});

test("a key while held does not start sound; letting go does, with no further key", async () => {
  const { audio, ctx, key } = fresh();
  await key();
  audio.hold(true);
  await settle();
  await key();
  assert.equal(ctx.state, "suspended");
  audio.hold(false);
  await settle();
  assert.equal(ctx.state, "running");
});

test("sound never started stays off on letting go, unless a key asked for it while held", async () => {
  const a = fresh();
  a.audio.hold(true);
  a.audio.hold(false);
  await settle();
  assert.equal(a.ctx.state, "suspended");
  assert.deepEqual(a.ctx.calls, []);
  const b = fresh();
  b.audio.hold(true);
  await b.key(); // "Start playing" pressed while the welcome box holds the game
  assert.equal(b.ctx.state, "suspended");
  b.audio.hold(false);
  await settle();
  assert.equal(b.ctx.state, "running");
});

test("holding again while held (a menu over a pause) changes nothing; one letting go resumes", async () => {
  const { audio, ctx, key } = fresh();
  await key();
  audio.hold(true);
  audio.hold(true);
  await settle();
  assert.deepEqual(ctx.calls, ["resume", "suspend"]);
  audio.hold(false);
  audio.hold(false);
  await settle();
  assert.deepEqual(ctx.calls, ["resume", "suspend", "resume"]);
  assert.equal(ctx.state, "running");
});

/** A context whose suspend and resume take 30 ms, as a slow device's may. */
function slow() {
  const out = fresh();
  const ctx = out.ctx;
  const wait = () => new Promise((done) => setTimeout(done, 30));
  ctx.suspend = async () => {
    ctx.calls.push("suspend");
    await wait();
    ctx.state = "suspended";
  };
  ctx.resume = async () => {
    ctx.calls.push("resume");
    await wait();
    ctx.state = "running";
  };
  return out;
}
const later = () => new Promise((done) => setTimeout(done, 200));

test("play goes on before a slow suspend finishes: the sound ends up running", async () => {
  const { audio, ctx, key } = slow();
  await key();
  await later();
  audio.hold(true);
  audio.hold(false);
  await later();
  assert.equal(ctx.state, "running");
});

test("a menu opens again before a slow resume finishes: the sound ends up stopped", async () => {
  const { audio, ctx, key } = slow();
  await key();
  await later();
  audio.hold(true);
  await later();
  audio.hold(false);
  audio.hold(true);
  await later();
  assert.equal(ctx.state, "suspended");
});

test("a resume that fails is not tried again by itself", async () => {
  const { audio, ctx, key } = fresh();
  await key();
  audio.hold(true);
  await settle();
  let tries = 0;
  ctx.resume = async () => {
    tries++;
    throw new Error("not allowed");
  };
  audio.hold(false);
  await later();
  assert.equal(tries, 1);
});
