// Starflight's watchers (companion.ts). On a cartridge of our own: the three text hooks report, and the
// text planes are sent only when they change and never while the feed holds events back. With local
// game files (skipped without them): the game's own saves as game 1 and game 2 under two playthroughs,
// and after a power cycle, loading game 2 from the title menu finds game 2's playthrough, while a new
// game started from the same menu (which reads every slot to list them) gets a new one.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { CompanionFeed } from "../../../companion-kit/src/feed.ts";
import type { FeedEvent } from "../../../companion-kit/src/feed.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { SLOT_LAYOUT, watch } from "../companion.ts";
import { game } from "../module.ts";
import { ownRomFile } from "./ownfiles.ts";
import { localPath } from "../../shared/localdata.ts";

/**
 * A cartridge of our own whose three "text routines" start with the same instruction bytes the
 * watcher looks for, so the hooks can be exercised without any game data.
 */
function cart(): Uint8Array {
  const rom = new Uint8Array(0x10000);
  const put = (at: number, hex: string) => {
    for (let i = 0; i < hex.length; i += 2) rom[at + i / 2] = parseInt(hex.slice(i, i + 2), 16);
  };
  put(0, "00ffff00" + "00000200");
  // $200: lea $600.w,a0 ; move.w #$1234,d0 ; jsr $400.w (print) ; lea $5555.w,a0 ; jsr $500.w (layout)
  //       lea $700.w,a0 ; jsr $800.w (wrap) ; bra.s *
  put(0x200, "41f80600" + "303c1234" + "4eb80400" + "41f85555" + "4eb80500" + "41f80700" + "4eb80800" + "60fe");
  put(0x300, "4e75");
  // print: movem.l d0-d2/a0,-(a7) ; move #$2700,sr ; jsr $300.w ; movem.l (a7)+,d0-d2/a0 ; rts
  put(0x400, "48e7e080" + "46fc2700" + "4eb80300" + "4cdf0107" + "4e75");
  // layout: move sr,-(a7) ; move #$2700,sr ; move.b (a0)+,d0 ; cmp.b #$ff,d0 ; move (a7)+,sr ; rts
  put(0x500, "40e7" + "46fc2700" + "1018" + "b03c00ff" + "46df" + "4e75");
  put(0x600, "4849ff"); // the string "HI", ended by $FF
  // wrap: its entry bytes, filler, and its exit bytes $5E further on
  put(0x800, "48e7e060" + "2448" + "43f8899e" + "4241" + "4242");
  for (let a = 0x80e; a < 0x85e; a += 2) put(a, "4e71");
  put(0x85e, "4cdf0607" + "4e75");
  return rom;
}

const text = (e: FeedEvent) => String.fromCharCode(...e.data);
const atTitle = game.atTitle!;

test("the module offers the watchers", () => {
  assert.equal(game.watch, watch);
});

test("print, layout and wrap events are reported in the feed's format", () => {
  const m = new Genesis(cart());
  const feed = new CompanionFeed(m, () => "tag", atTitle);
  const w = watch(m, feed);
  assert.deepEqual(w.hooks, { wrap: 0x800, wrapExit: 0x85e, layout: 0x500, print: 0x400 });
  // The line the wrap routine "prepared": two characters in the line buffer, ended by $FF.
  m.ram.set([0x4f, 0x4b, 0xff], 0x899e);
  m.ram[0x82ec] = 0x05;
  m.runFrame();
  w.afterFrame();
  const events = feed.afterFrame().filter((e) => e.kind !== "vram" && e.kind !== "campaign");
  assert.deepEqual(
    events.map((e) => e.kind),
    ["print", "layout", "wrap"],
  );
  const [print, layout, wrap] = events;
  assert.equal(text(print), "HI");
  assert.deepEqual(print.fields, { pos: "1234", ptr: "600", caller: "20C" });
  assert.deepEqual(layout.fields, { script: "5555", caller: "214" });
  assert.equal(text(wrap), "OK");
  assert.equal(wrap.fields.start, "700");
  assert.equal(wrap.fields.flags, "5");
  assert.equal(wrap.fields.stack.split(",").length, 8);
  assert.equal(wrap.fields.stack.split(",")[0], "21C");
});

test("text planes are sent once and then only when they change, never while the feed holds events, and again after a load", () => {
  const m = new Genesis(cart());
  let made = 0;
  const feed = new CompanionFeed(m, () => `tag${++made}`, atTitle);
  const w = watch(m, feed);
  // A frame of the report as the player makes it (frame numbers step by one; planes every sixth).
  const step = () => {
    w.afterFrame();
    const out = feed
      .afterFrame()
      .map((e) => `${e.kind}:${e.fields.id ?? e.fields.plane ?? ""}`)
      .filter((k) => !/^(print|layout|wrap)/.test(k));
    m.frame++;
    return out;
  };
  m.frame = 0;
  assert.deepEqual(step(), ["campaign:", "vram:0", "vram:1"]); // title screen: no tag; both planes once
  for (let i = 0; i < 5; i++) assert.deepEqual(step(), []);
  m.ram[0xc4a1] = 1; // location class: title -> starport; a new game: nothing for 90 frames
  m.vdp.vram[0x0010] = 0x34; // a plane changes meanwhile
  for (let i = 0; i < 90; i++) assert.deepEqual(step(), [], `frame ${m.frame}`);
  // The frame the playthrough is known: its tag, and the plane (frame 96 is a sixth frame).
  assert.equal(m.frame, 96);
  assert.deepEqual(step(), ["campaign:tag1", "vram:0"]);
  m.vdp.vram[0x2010] = 0x12;
  const next: string[] = [];
  for (let i = 0; i < 6; i++) next.push(...step());
  assert.deepEqual(next, ["vram:1"]);
  w.reset();
  feed.loaded("from-a-saved-state");
  assert.deepEqual(step(), ["jump:", "campaign:from-a-saved-state"]);
  const after: string[] = [];
  for (let i = 0; i < 6; i++) after.push(...step());
  assert.deepEqual(after, ["vram:0", "vram:1"], "the screen again after a load");
});

test("the slot layout: two slots of 4,096 bytes, the block packed at $FFBC96, valid by the mark $1234 at $7B0", () => {
  const b = new Uint8Array(0x2000).fill(0xff);
  assert.equal(SLOT_LAYOUT.valid(b, 0), false);
  b[0x17b0] = 0x12;
  b[0x17b1] = 0x34;
  assert.equal(SLOT_LAYOUT.valid(b, 0), false);
  assert.equal(SLOT_LAYOUT.valid(b, 1), true);
  assert.deepEqual(SLOT_LAYOUT.pieces, [[0xbc96, 0, 0x800]]);
});

// ------------------------------------------------------------------ with local game files

const file = ownRomFile();
const rom = file ? cartridgeImage(file) : null;
/** The flight position with no save memory (module.test.ts; gitignored local/runtime/dev). */
const POSITION = localPath("runtime/dev/starflight_space_free.state");
const ready = rom && existsSync(POSITION) ? false : "needs the ROM and local/runtime/dev/starflight_space_free.state";

/** One machine as the player runs it: the kit's feed, the watchers, and the player's slot tags (player.ts `slotEvent`). */
class Rig {
  readonly m: Genesis;
  readonly feed: CompanionFeed;
  readonly w: ReturnType<typeof watch>;
  readonly slotEvents: string[] = [];
  readonly campaigns: string[] = [];
  readonly tags: (string | null)[];
  private awaiting = -1;
  constructor(tags: (string | null)[], battery: Uint8Array | undefined, newTag: () => string) {
    this.tags = tags;
    this.m = new Genesis(rom!, { cartridge: readCartridge(rom!, game.cartridge), battery });
    this.feed = new CompanionFeed(this.m, newTag, atTitle);
    const feed = this.feed;
    this.w = watch(this.m, {
      push: (kind, fields, data) => {
        if (kind === "save_slot") this.slotEvent(fields);
        feed.push(kind, fields, data);
      },
      get holding() {
        return feed.holding;
      },
    });
  }
  private slotEvent(fields: Record<string, string>): void {
    const slot = Number(fields.slot);
    this.slotEvents.push(`${this.m.frame} ${fields.op} ${slot}`);
    if (fields.op === "saved") {
      if (this.feed.tag && !this.feed.settling) this.tags[slot] = this.feed.tag;
      else this.awaiting = slot;
    } else if (fields.op === "loaded") {
      const tag = this.tags[slot];
      if (tag) this.feed.adopt(tag);
      else this.awaiting = slot;
    }
  }
  load(state: MachineState, tag: string): void {
    this.m.restore(state);
    this.w.reset();
    this.feed.loaded(tag);
  }
  run(frames: number, presses: [at: number, buttons: string, hold?: number][]): void {
    for (let i = 0; i < frames; i++) {
      let mask = 0;
      for (const [at, buttons, hold] of presses) if (i >= at && i < at + (hold ?? 4)) mask |= buttonMask(buttons);
      this.m.setButtons(0, game.mapButtons!(this.m, mask));
      this.m.runFrame();
      this.w.afterFrame();
      for (const e of this.feed.afterFrame()) if (e.kind === "campaign") this.campaigns.push(e.fields.id);
      if (this.awaiting >= 0 && this.feed.tag && !this.feed.settling) {
        this.tags[this.awaiting] = this.feed.tag;
        this.awaiting = -1;
      }
    }
  }
}

const marks = (b: Uint8Array) => [0, 0x800, 0x1000, 0x1800].map((o) => (b[o + 0x7b0] << 8) | b[o + 0x7b1]);

test("saves as game 1 and game 2 take their playthroughs' tags; after a power cycle, loading game 2 finds its own tag", {
  skip: ready,
}, () => {
  const state = decodeState(new Uint8Array(readFileSync(POSITION))) as MachineState;
  assert.equal(state.battery, null);
  const tags: (string | null)[] = [];
  let made = 0;
  const first = new Rig(tags, undefined, () => `new${++made}`);
  // Playthrough "alpha": the pause menu (Start), its second row saves as game 1.
  first.load(state, "alpha");
  first.run(300, [
    [30, "Start"],
    [120, "Down"],
    [160, "A"],
  ]);
  assert.deepEqual(marks(first.m.battery!), [0x1234, 0x1234, 0xffff, 0xffff]);
  // Playthrough "bravo", from the same position: fly a while (so the two saves differ), then the
  // third row saves as game 2.
  first.load(state, "bravo");
  first.run(700, [
    [0, "Right", 300],
    [330, "Start"],
    [420, "Down"],
    [460, "Down"],
    [500, "A"],
  ]);
  assert.deepEqual(marks(first.m.battery!), [0x1234, 0x1234, 0x1234, 0x1234]);
  assert.deepEqual(
    first.slotEvents.map((e) => e.split(" ").slice(1).join(" ")),
    ["saved 0", "saved 1"],
  );
  assert.deepEqual(tags, ["alpha", "bravo"]);
  const battery = first.m.battery!.slice();
  let differ = 0;
  for (let i = 0; i < 0x800; i++) if (battery[i] !== battery[0x1000 + i]) differ++;
  assert.ok(differ > SLOT_LAYOUT.near, `the two saves differ in ${differ} bytes`);

  // Power cycle. The title menu lists both games (it reads every slot: no load), the third row loads game 2.
  const second = new Rig(tags, battery, () => `new${++made}`);
  second.run(1400, [
    [900, "Start"],
    [960, "Down"],
    [990, "Down"],
    [1020, "A"],
  ]);
  assert.equal(second.m.ram[0xc4a1], 2, "in flight");
  // The title menu set the location class's high byte when it listed the games, and the load kept
  // it: the class is its low byte (module.ts atTitle, wideview.ts, core decode.ts).
  assert.equal(second.m.ram[0xc4a0], 0xff);
  assert.equal(game.atTitle!(second.m), false);
  assert.deepEqual(
    second.slotEvents.map((e) => e.split(" ").slice(1).join(" ")),
    ["loaded 1"],
  );
  assert.equal(second.feed.tag, "bravo");
  assert.deepEqual(second.campaigns, ["", "bravo"]);
  assert.equal(made, 0, "no new playthrough was made");

  // Power cycle again; the second row loads game 1, and finds "alpha".
  const third = new Rig(tags, battery, () => `new${++made}`);
  third.run(1400, [
    [900, "Start"],
    [960, "Down"],
    [990, "A"],
  ]);
  assert.deepEqual(
    third.slotEvents.map((e) => e.split(" ").slice(1).join(" ")),
    ["loaded 0"],
  );
  assert.equal(third.feed.tag, "alpha");
  assert.equal(made, 0);
});
