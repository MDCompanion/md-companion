// A game's watcher that gives play a tag of its own, through the player's own power-on, loading and Rewind;
// and a watcher that does not, for which nothing changes. On an invented cartridge.

import { test } from "node:test";
import assert from "node:assert/strict";
import { CompanionFeed } from "../../companion-kit/src/feed.ts";
import type { GameModule, GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { decodeState } from "../../machine/src/state.ts";
import { powerControl } from "../poweron.ts";
import { REWIND_EVERY, RewindHistory } from "../rewind.ts";
import { rewindControl } from "../rewindcontrol.ts";
import { saveStates } from "../saves.ts";
import { newPlayerState, newSaveRecords } from "../state.ts";

(globalThis as { document?: unknown }).document ??= { hidden: false, addEventListener() {} };

/** Reset vectors and an endless loop. Byte 0 of work RAM is 0 on its "title screen". */
function cart(): Uint8Array {
  const rom = new Uint8Array(0x10000);
  rom.set([0x00, 0xff, 0xff, 0x00, 0x00, 0x00, 0x02, 0x00], 0);
  rom.set([0x60, 0xfe], 0x200);
  return rom;
}

type Watch = (machine: Genesis, feed: WatchFeed) => GameWatch;

/** Gives play a new tag after every jump and at power-on, in the first frame that is seen; tells the one it came with. */
function ownTags(when: "afterFrame" | "reset" = "afterFrame"): Watch {
  let made = 0;
  return (_machine, feed) => {
    let due = true;
    const renew = () => {
      feed.push("came", { with: feed.tag ?? "none" });
      feed.adopt?.(`own${++made}`);
    };
    return {
      afterFrame() {
        if (due) renew();
        due = false;
      },
      reset() {
        if (when === "reset") renew();
        else due = true;
      },
    };
  };
}

const plain: Watch = (machine, feed) => ({
  afterFrame() {
    if (machine.frame % 5 === 0) feed.push("five", { at: String(machine.frame) });
  },
  reset() {},
});

/** The player's parts that make a machine, load states and rewind, with the page left out. */
async function player(watch: Watch | undefined, title = false) {
  const state = newPlayerState();
  const history = new RewindHistory(600);
  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  const none = () => {};
  const settings: Record<string, string> = { slot: "0", autosave: "0", console: "auto", skipOpening: "off" };
  const query = new URLSearchParams();
  const clock = { playMs: 0, frames: 0, touched: false };
  const fetchBytes = async (url: string) => (url === "/rom" ? (cart() as Uint8Array<ArrayBuffer>) : (files.get(url) ?? null));
  const game = {
    title: "Invented",
    cartridge: undefined,
    identify: () => ({ support: "supported", message: "" }),
    ...(title ? { atTitle: (m: Genesis) => m.ram[0] === 0 } : {}),
    ...(watch ? { watch } : {}),
  } as unknown as GameModule;
  const parts = {
    game,
    place: {},
    state,
    records: newSaveRecords(),
    clock,
    loop: {},
    history,
    settings,
    query,
    timed: true,
    debug: null,
    audio: { sampleRate: 44100, clear: none },
    display: { worldZoom: { reset: none }, wantView: none, syncCanvas: none },
    remembered: () => null,
    unexploredChosen: null,
    panelRightChosen: null,
    request: async () => new Response("{}"),
    fetchBytes,
    readSave: async () => null,
    report: { set: none, event: none },
  };
  const named = new Proxy(parts, { get: (o, k) => (k in o ? o[k as keyof typeof o] : async () => {}) });
  const powerOn = powerControl(named as never);
  await powerOn();
  // As the player does after a jump: the watcher first, then the feed.
  const afterJump = (tag: string) => {
    state.watch?.reset();
    state.feed!.loaded(tag);
  };
  const saves = saveStates({
    state,
    clock,
    settings,
    query,
    history,
    request: async () => new Response("[]"),
    send: async (url: string, init: RequestInit) => {
      files.set(url, init.body as Uint8Array<ArrayBuffer>);
      return new Response("ok");
    },
    fetchBytes,
    remember: none,
    say: none,
    log: none,
    warnSave: none,
    savedOk: none,
    saveFailedSaid: none,
    flushSaves: async () => {},
    present: null,
    chipFrame: () => false,
    atTitle: () => false,
    finishRewind: none,
    jumpingFrom: none,
    afterJump,
    menuOpen: () => false,
    menuPage: () => null,
    renderMenu: none,
  } as never);
  /** As the player's frame loop. */
  const run = (frames: number) => {
    const out: string[] = [];
    for (let i = 0; i < frames; i++) {
      state.machine!.runFrame();
      state.watch?.afterFrame();
      for (const e of state.feed!.afterFrame()) out.push(`${e.frame} ${e.kind} ${Object.values(e.fields).join()}`.trim());
      if (state.machine!.frame % REWIND_EVERY === 0) history.push(state.machine!.snapshot(), state.machine!.frame, state.feed!.tag);
    }
    return out;
  };
  const rewind = (frames: number) => {
    const to = state.machine!.frame - frames;
    const control = rewindControl({
      state,
      history,
      audio: { clear: none },
      audioL: new Float32Array(4096),
      audioR: new Float32Array(4096),
      frameMs: () => 1000 / 60,
      syncWorldZoom: () => false,
      layoutChanged: none,
      jumpingFrom: none,
      afterJump,
      releaseInput: none,
      showBadge: none,
      say: none,
      log: none,
    } as never);
    control.startRewind();
    while (history.frame! > to && history.size > 1) control.rewindStep(state.machine!, 1000 / 60);
    control.finishRewind();
    return history.frame!;
  };
  const save = async (slot: string) => {
    assert.ok(await saves.saveState(slot));
    return (decodeState(files.get(`/save/state${slot}`)!) as { tag: string }).tag;
  };
  const load = async (slot: string) => {
    settings.slot = slot;
    await saves.quickLoad();
  };
  return { state, run, save, load, rewind, powerOn };
}

test("play has a tag of its own from power-on, and states carry it", async () => {
  const p = await player(ownTags());
  assert.deepEqual(p.run(3), ["1 campaign own1", "1 came"]);
  assert.equal(await p.save("1"), "own1");
  await p.powerOn();
  const made = p.run(2);
  assert.deepEqual([made[0], await p.save("2")], ["1 campaign own2", "own2"], "a power cycle is another run");
});

test("a loaded state tells the tag it came with, once, and play goes on under a new one", async () => {
  const p = await player(ownTags());
  p.run(10);
  assert.equal(await p.save("1"), "own1");
  p.run(10);
  await p.load("1");
  assert.equal(await p.save("2"), "own1", "saved before a frame has run, it is still that run's");
  assert.deepEqual(p.run(4), ["11 jump", "11 campaign own2", "11 came own1"]);
  assert.equal(await p.save("3"), "own2");
  // The same state again: another run, not the one before.
  await p.load("1");
  assert.deepEqual(p.run(1), ["11 jump", "11 campaign own3", "11 came own1"]);
});

test("a rewind tells the tag of the moment gone back to, over a load and another rewind too", async () => {
  const p = await player(ownTags());
  p.run(100);
  const to = p.rewind(20);
  // The rewind has run one frame more than it went back to, and the next one is seen.
  assert.deepEqual(p.run(1), [`${to + 2} jump`, `${to + 2} campaign own2`, `${to + 2} came own1`]);
  p.run(30);
  p.rewind(10);
  assert.match(p.run(1)[2], /came own2$/);
  p.rewind(60);
  assert.match(p.run(1)[2], /came own1$/, "back over the first rewind");
});

test("a tag given in reset is lost to the one the state brings", async () => {
  const p = await player(ownTags("reset"));
  p.run(10);
  const tag = await p.save("1");
  p.run(5);
  await p.load("1");
  p.run(5);
  assert.equal(await p.save("2"), tag);
});

test("on a title screen the tag goes to the game that starts next", async () => {
  const p = await player(
    (machine, feed) => ({
      afterFrame() {
        if (machine.frame === 5) feed.adopt!("own1");
      },
      reset() {},
    }),
    true,
  );
  p.run(10);
  assert.equal(p.state.feed!.tag, "", "none on the title");
  p.state.machine!.ram[0] = 1;
  assert.deepEqual(p.run(3), ["11 campaign own1"]);
});

test("for a watcher that never asks, and for a game without one, the feed says just what it said", async () => {
  for (const [watch, title] of [
    [plain, false],
    [plain, true],
    [undefined, false],
  ] as const) {
    const p = await player(watch, title);
    const { machine } = p.state;
    // The same feed and watcher with only what a watcher was given before.
    const told = async () => {
      const out = p.run(12);
      if (title) p.state.machine!.ram[0] = 1;
      out.push(...p.run(120));
      const tag = await p.save("1");
      out.push(...p.run(20));
      await p.load("1");
      out.push(...p.run(20));
      p.rewind(8);
      out.push(...p.run(20));
      assert.equal(p.state.feed!.tag, tag);
      return out.map((line) => line.replaceAll(tag, "tag"));
    };
    const now = await told();
    await p.powerOn();
    assert.notEqual(p.state.machine, machine);
    const feed = new CompanionFeed(p.state.machine!, () => "before", title ? (m) => m.ram[0] === 0 : undefined);
    p.state.feed = feed;
    p.state.watch = watch
      ? watch(p.state.machine!, {
          push: (kind, fields, data) => feed.push(kind, fields, data),
          get holding() {
            return feed.holding;
          },
        })
      : null;
    assert.deepEqual(await told(), now);
    assert.ok(now.length > (watch ? 20 : 3));
  }
});
