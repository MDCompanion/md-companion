// The runner, with an invented machine and an invented pilot. No ROM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buttonMask } from "../../machine/src/genesis.ts";
import { masksPerFrame } from "../../machine/src/script.ts";
import { run, stamp, type Host, type Pilot } from "../src/runner.ts";

class Fake implements Host {
  frame = 0;
  ram = new Uint8Array(8);
  seen: number[] = [];
  move: boolean;
  constructor(move = true) {
    this.move = move;
  }
  setButtons(mask: number): void {
    this.ram[0] = mask;
  }
  runFrame(): void {
    this.frame++;
    this.seen.push(this.ram[0]);
    if (this.move) this.ram[1] = (this.ram[1] + 1) & 255;
  }
  take(): Uint8Array {
    return new Uint8Array([this.frame, this.ram[0], this.ram[1]]);
  }
  put(bytes: Uint8Array): void {
    this.frame = bytes[0];
    this.ram[0] = bytes[1];
    this.ram[1] = bytes[2];
  }
}

/** Holds one button for `hold` frames, then says the goal is done. Progress is the frame. */
function holdPilot(name: string, hold: number, goals = 1): Pilot & { advanced: number } {
  let left = hold;
  let goal = 0;
  const pilot = {
    advanced: 0,
    get goal() {
      return goal;
    },
    goals,
    buttons() {
      if (left <= 0) return "";
      left--;
      return name;
    },
    done: () => left <= 0,
    progress: () => left,
    advance() {
      goal++;
      pilot.advanced++;
      left = hold;
    },
    facts: () => `left=${left}`,
    wiped: () => false,
    reset() {
      left = hold;
    },
  };
  return pilot;
}

test("recording and replay: the buttons come back as the same masks", () => {
  const host = new Fake();
  const result = run(host, holdPilot("A", 4), { maxFrames: 20, stuckFrames: 50, hungFrames: 50, checkpointEvery: 0 });
  assert.equal(result.stop.reason, "done");
  assert.equal(result.script.events.length, 1);
  assert.equal(result.script.events[0].buttons, "A");
  assert.equal(result.script.events[0].hold, 4);
  const masks = masksPerFrame(result.script);
  const again = new Fake();
  const got: number[] = [];
  for (let t = 0; t < result.script.frames; t++) {
    again.setButtons(masks[t] ?? 0);
    again.runFrame();
    got.push(again.ram[0]);
  }
  assert.deepEqual(got, host.seen);
  assert.equal(masks[0], buttonMask("A"));
});

test("a checkpoint restores the frame and the ram", () => {
  const host = new Fake();
  const dir = mkdtempSync(join(tmpdir(), "bot-"));
  const result = run(host, holdPilot("B", 6), { maxFrames: 20, stuckFrames: 50, hungFrames: 50, checkpointEvery: 3, dir });
  assert.ok(result.checkpoints >= 2);
  assert.ok(result.lastCheckpoint);
  const file = existsSync(join(dir, "start-0.state"));
  assert.equal(file, true);
  const fromDisk = readFileSync(join(dir, "start-0.state"));
  host.ram[1] = 99;
  host.frame = 99;
  host.put(fromDisk);
  assert.equal(host.frame, 0);
  assert.equal(host.ram[1], 0);
});

test("stuck: progress sits still and the report names the goal and the frame", () => {
  const host = new Fake();
  const pilot: Pilot = {
    goal: 2,
    goals: 4,
    buttons: () => "",
    done: () => false,
    progress: () => 7,
    advance() {},
    facts: () => "x=1",
    wiped: () => false,
    reset() {},
  };
  const result = run(host, pilot, { maxFrames: 50, stuckFrames: 5, hungFrames: 50, checkpointEvery: 0 });
  assert.equal(result.stop.reason, "stuck");
  assert.equal(result.stop.goal, 2);
  assert.equal(result.stop.frame, 5);
  assert.equal(result.stop.facts, "x=1");
});

test("a wipe reloads the last checkpoint and the count is kept", () => {
  const host = new Fake();
  let reloads = 0;
  const pilot: Pilot & { goal: number } = {
    goal: 0,
    goals: 1,
    buttons: () => "A",
    done: () => reloads > 0 && host.frame > 6,
    progress: () => host.frame + reloads * 100,
    facts: () => `reloads=${reloads}`,
    wiped: () => host.frame >= 4 && reloads === 0,
    reset() {
      reloads++;
    },
    advance() {
      pilot.goal = 1;
    },
  };
  const result = run(host, pilot, { maxFrames: 40, stuckFrames: 50, hungFrames: 50, checkpointEvery: 0, wipeWait: 2, wipeTries: 3 });
  assert.equal(reloads, 1);
  assert.equal(result.stop.wipes, 1);
  assert.equal(result.stop.reason, "done");
  assert.ok(host.frame < 30);
});

test("a resumed run keeps the buttons from the checkpoint", () => {
  const host = new Fake();
  const result = run(host, holdPilot("A", 2), {
    maxFrames: 20,
    stuckFrames: 50,
    hungFrames: 50,
    checkpointEvery: 0,
    initialEvents: [{ at: 0, hold: 3, buttons: "B" }],
  });
  assert.equal(result.stop.reason, "done");
  assert.equal(result.script.events[0].buttons, "B");
  assert.equal(result.script.events[0].hold, 3);
  assert.equal(result.script.events[1].buttons, "A");
});

test("the pilot's own limit stops the run on that goal", () => {
  const host = new Fake();
  const pilot: Pilot = {
    goal: 4,
    goals: 6,
    buttons: () => "Up",
    done: () => false,
    progress: () => host.frame,
    advance() {},
    facts: () => "blocked",
    wiped: () => false,
    reset() {},
    stuckNow: () => host.frame >= 3,
  };
  const result = run(host, pilot, { maxFrames: 40, stuckFrames: 50, hungFrames: 50, checkpointEvery: 0 });
  assert.equal(result.stop.reason, "stuck");
  assert.equal(result.stop.goal, 4);
  assert.equal(result.stop.frame, 3);
});

test("hung: work RAM sits still", () => {
  const host = new Fake(false);
  const pilot: Pilot = {
    goal: 0,
    goals: 1,
    buttons: () => "",
    done: () => false,
    progress: () => host.frame,
    advance() {},
    facts: () => "",
    wiped: () => false,
    reset() {},
  };
  const result = run(host, pilot, { maxFrames: 50, stuckFrames: 50, hungFrames: 4, checkpointEvery: 0 });
  assert.equal(result.stop.reason, "hung");
  assert.equal(result.stop.frame, 4);
  assert.equal(stamp(new Uint8Array(8)), stamp(host.ram));
});

test("a periodic checkpoint waits until the pilot says a reload there is of use", () => {
  // Frames 10 to 19 are a battle that is lost at frame 17. Checkpoints are due every 5 frames.
  const host = new Fake();
  let reloadedTo = -1;
  const pilot: Pilot & { goal: number } = {
    goal: 0,
    goals: 1,
    buttons: () => "A",
    done: () => reloadedTo >= 0 && host.frame > 25,
    progress: () => host.frame,
    facts: () => "",
    wiped: () => host.frame === 17 && reloadedTo < 0,
    reset() {
      reloadedTo = host.frame;
    },
    advance() {
      pilot.goal = 1;
    },
    safe: () => host.frame < 10 || host.frame >= 20,
  };
  const result = run(host, pilot, { maxFrames: 60, stuckFrames: 80, hungFrames: 80, checkpointEvery: 5, wipeWait: 0, wipeTries: 1 });
  // The checkpoints due at 10 and 15 fell in the battle, so the reload goes back to frame 5.
  assert.equal(reloadedTo, 5);
  assert.equal(result.stop.reason, "done");
});
