import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import {
  MISSION_FRAME,
  MISSION_SHOT_EVENT,
  PAUSE_SHOTS_EVENT,
  packPicture,
  pauseShotsFromEvent,
  pauseShotsWanted,
  pauseShotsWatch,
  stepMission,
  unpackPicture,
  wantPauseShots,
} from "../pauseshots.ts";
import { GAME_STYLE_EVENT, contrast, gameStyleFromEvent, readGameStyle } from "../../shared/gamestyle.ts";
import { DESERT_STYLE } from "../gamestyle.ts";

test("a picture packs into colours and runs, and unpacks to the same pixels", () => {
  const w = 300;
  const h = 4;
  const px = new Uint32Array(w * h);
  for (let i = 0; i < px.length; i++) px[i] = (0xff000000 | (i < 700 ? 0x102030 : (i % 7) * 0x010101)) >>> 0;
  const bytes = packPicture(px, w, h)!;
  assert.ok(bytes.length < px.length, "smaller than a byte a pixel");
  const back = unpackPicture(bytes)!;
  assert.equal(back.width, w);
  assert.equal(back.height, h);
  const rgba = new Uint8Array(px.buffer);
  assert.deepEqual([...back.rgba], [...rgba]);
  assert.equal(unpackPicture(bytes.subarray(0, bytes.length - 2)), null, "a cut-short picture is refused");
});

const desert = findGames().find((g) => g.known.game.id === "desert-strike");

/** Into the first flight from the frigate (as the pause test). */
const FLIGHT: [number, string][] = [
  [400, ""],
  [10, "Start"],
  [290, ""],
  [10, "Start"],
  [290, ""],
  [10, "Start"],
  [600, ""],
  [20, "Up"],
  [880, ""],
  [24, "Right"],
  [176, ""],
  [1000, "Up"],
  [500, ""],
];

test("Desert Strike: the hidden console gives the game's look with no panel asking, then the map and Status pages and the Mission page's frame live, stepped by the panel; the live game's work RAM is a plain machine's", {
  skip: desert ? false : "no desert-strike ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(desert!.path));
  const live = new Genesis(rom, { render: false });
  const plain = new Genesis(rom, { render: false });
  let clock = 0;
  const events: { kind: string; fields: Record<string, string>; data: Uint8Array }[] = [];
  const watch = pauseShotsWatch(() => clock)(live, {
    push: (kind, fields, data) => events.push({ kind, fields, data: Uint8Array.from(data ?? []) }),
  });
  let asking = false;
  const frame = (button: string) => {
    for (const m of [live, plain]) {
      m.setButtons(0, button ? buttonMask(button as never) : 0);
      m.runFrame();
    }
    clock += 1000 / 60;
    if (asking) wantPauseShots(undefined, clock); // the pause panels on show, or none
    watch.afterFrame();
  };
  for (const [n, b] of FLIGHT) for (let i = 0; i < n; i++) frame(b);
  // No pause panel was on show and the player never paused: the look was read once all the same.
  assert.deepEqual(
    events.map((e) => e.kind),
    [GAME_STYLE_EVENT],
  );
  const look = gameStyleFromEvent({ kind: events[0]!.kind, fields: events[0]!.fields } as never)!;
  assert.match(look.back, /^#[0-9a-f]{6}$/);
  assert.notEqual(look.text, look.back);
  // The panels wear and keep a look only at 4.5 to 1 or more (shared/panelstyle.ts).
  assert.ok(contrast(look.back, look.text) >= 4.5, `${look.text} on ${look.back}`);
  asking = true;
  for (let i = 0; i < 400; i++) frame(i % 50 < 10 ? "Right" : "");
  const stills = () => events.filter((e) => e.kind === PAUSE_SHOTS_EVENT);
  const sets = stills().length;
  assert.ok(sets >= 4, `${sets} sets of pictures in 400 frames: one about every second`);
  assert.equal(events.filter((e) => e.kind === GAME_STYLE_EVENT).length, 1, "the look is sent once while it stays the same");
  assert.ok(
    Buffer.from(live.ram.buffer, live.ram.byteOffset, live.ram.byteLength).equals(
      Buffer.from(plain.ram.buffer, plain.ram.byteOffset, plain.ram.byteLength),
    ),
    "work RAM equals a plain machine's",
  );
  assert.equal(readGameStyle(DESERT_STYLE, live.vdp), null, "the live game never paused");
  const shots = pauseShotsFromEvent(stills().at(-1)!)!;
  assert.deepEqual(Object.keys(shots).sort(), ["map", "status"]);
  for (const [id, bytes] of Object.entries(shots)) {
    const pic = unpackPicture(bytes)!;
    assert.equal(`${pic.width}x${pic.height}`, "320x224", id);
  }
  // The two pages differ (C opened its own page).
  assert.notDeepEqual(shots.map, shots.status);

  // The Mission page's frame, live: a new picture each time the target turns or the arrows pulse
  // (81 in 600 frames, measured), each the frame alone.
  const turning = () => events.filter((e) => e.kind === MISSION_SHOT_EVENT);
  const sofar = turning().length;
  assert.ok(sofar >= 30, `${sofar} pictures of the Mission frame in 400 frames`);
  /** The latest picture's words (right of the target's picture, above the arrows): they stay still. */
  const words = () => {
    const pic = unpackPicture(turning().at(-1)!.data)!;
    assert.equal(`${pic.width}x${pic.height}`, `${MISSION_FRAME.width}x${MISSION_FRAME.height}`);
    const rows: Buffer[] = [];
    for (let y = 0; y < 144; y++) rows.push(Buffer.from(pic.rgba.subarray((y * pic.width + 88) * 4, (y + 1) * pic.width * 4)));
    return Buffer.concat(rows);
  };
  const first = words();
  stepMission(1);
  for (let i = 0; i < 30; i++) frame("");
  const second = words();
  assert.ok(!second.equals(first), "the next target's words");
  // Its panel off show, then on again: the console rests, then opens the page afresh from the game
  // (whose own chosen target is still the first) and comes back to the panel's target.
  asking = false;
  for (let i = 0; i < 260; i++) frame("");
  const rested = turning().length;
  for (let i = 0; i < 30; i++) frame("");
  assert.equal(turning().length, rested, "no Mission pictures while its panel is not on show");
  asking = true;
  for (let i = 0; i < 120; i++) frame("");
  assert.ok(turning().length > rested, "pictures again");
  assert.ok(words().equals(second), "opened again on the panel's target");
  stepMission(-1);
  for (let i = 0; i < 30; i++) frame("");
  assert.ok(words().equals(first), "back on the first target");
  assert.ok(
    Buffer.from(live.ram.buffer, live.ram.byteOffset, live.ram.byteLength).equals(
      Buffer.from(plain.ram.buffer, plain.ram.byteOffset, plain.ram.byteLength),
    ),
    "work RAM still equals a plain machine's after the panel's steps",
  );

  // One panel on show asks for its own page: only that page is opened and sent.
  asking = false;
  pauseShotsWanted.pages = { status: Infinity };
  for (let i = 0; i < 130; i++) frame("");
  pauseShotsWanted.pages = {};
  assert.deepEqual(Object.keys(pauseShotsFromEvent(stills().at(-1)!)!), ["status"]);

  // Where the frame is: with the Mission page open, the cells of plane A it clears to the font's
  // blank at high priority are columns 10 to 33 and rows 4 to 22, for every target; the cells
  // around them are not.
  const probe = new Genesis(rom, { render: false });
  probe.restore(live.snapshot());
  const hold = (button: string, frames: number) => {
    for (let i = 0; i < frames; i++) {
      probe.setButtons(0, button ? buttonMask(button as never) : 0);
      probe.runFrame();
    }
  };
  hold("Start", 6);
  hold("", 140);
  hold("B", 6);
  hold("", 70);
  const v = probe.vdp;
  const base = (v.reg[2]! & 0x38) << 10;
  const across = [32, 64, 0, 128][v.reg[16]! & 3]!;
  const word = (at: number) => (probe.ram[at]! << 8) | probe.ram[at + 1]!;
  const targets = word(0x102a) + 1;
  assert.ok(targets > 1, "several targets");
  for (let target = 0; target < targets; target++) {
    assert.equal(word(0x103a), target, "Right steps to the next target");
    for (let y = 3; y <= 23; y++)
      for (let x = 9; x <= 34; x++) {
        const at = base + 2 * (y * across + x);
        const entry = (v.vram[at]! << 8) | v.vram[at + 1]!;
        const tile = entry & 0x7ff;
        const cleared = (entry & 0x8000) !== 0 && tile >= DESERT_STYLE.fontTile && tile <= DESERT_STYLE.fontTile + DESERT_STYLE.lastCode;
        const inside =
          x * 8 >= MISSION_FRAME.x &&
          x * 8 < MISSION_FRAME.x + MISSION_FRAME.width &&
          y * 8 >= MISSION_FRAME.y &&
          y * 8 < MISSION_FRAME.y + MISSION_FRAME.height;
        assert.equal(cleared, inside, `target ${target}, cell ${x},${y}`);
      }
    hold("Right", 2);
    hold("", 6);
  }
  assert.equal(word(0x103a), 0, "and round to the first");
});
