// Dune's camera jump and the battlefield's picture in the
// game's art. On invented memory: the target is held to the limits as the game holds
// it, and a jump waits for the game's wait loop. With a ROM in the library and the saved state at the
// start of mission 1 (skipped without them): the jump the player applies writes only the eight
// words of work RAM it names; a frame later the game has sent the new scroll to the chip and works
// the cursor's square from the new camera; then 300 frames of the game's own scrolling in all four
// directions leave both planes equal to the grid on every frame (0 contradictions); a tap in a
// building's menu is refused with a note and writes nothing; and the picture the builder sends matches
// both planes, cell for cell, where it overlaps the console's picture.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { CameraJumper, JUMP_PATIENCE, cameraFor, cameraLimits, waitingForFrame } from "../jump.ts";
import { DunePanelObserver, UNITS_EVENT, watch as duneWatch } from "../artmap.ts";
import { base64ToBytes, composeCell, decodeArtMap } from "../../shared/artmap.ts";
import { CLEAR, decodeUnits, screenEntries, unitSprites } from "../sprites.ts";
import { encodeState } from "../../../machine/src/state.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { contradictions } from "../wideview.ts";
import { readMap } from "../panels.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 as w16 } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";
import { enterPassword, run } from "./password.ts";

const found = findGames().find((g) => g.known.game.id === "dune");
const STATE = join(process.env.DUNE_STATES ?? localPath("states/dune"), "mission1-start.state");
const skip = found && existsSync(STATE) ? false : "no Dune ROM or no saved state";

function fromState(rom: Uint8Array): Genesis {
  const m = new Genesis(rom, { render: drawWide });
  m.restore(decodeState(new Uint8Array(readFileSync(STATE))) as MachineState);
  return m;
}

test("the target is held to the limits, one short of the greatest", () => {
  const ram = new Uint8Array(0x10000);
  const put = (at: number, v: number) => ((ram[at] = v >> 8), (ram[at + 1] = v & 0xff));
  assert.equal(cameraLimits(ram), null);
  put(0xe3fc, 512);
  put(0xe3fe, 1312);
  put(0xe400, 512);
  put(0xe402, 1216);
  const limits = cameraLimits(ram)!;
  assert.deepEqual(limits, { minX: 512, maxX: 1216, minY: 512, maxY: 1312 });
  assert.deepEqual(cameraFor(limits, 0, 0), { x: 512, y: 512 });
  assert.deepEqual(cameraFor(limits, 5000, 5000), { x: 1215, y: 1311 });
  assert.deepEqual(cameraFor(limits, 1000, 900), { x: 840, y: 788 });
  put(0xe402, 4000);
  assert.equal(cameraLimits(ram), null, "limits past the grid are not a battlefield's");
});

test("the jump: eight words written, the game in step a frame later, 300 frames of its own scrolling with 0 contradictions", {
  skip,
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = fromState(rom);
  run(m, 30);
  const jumper = new CameraJumper();
  // A tap near the battlefield's far corner.
  const want = cameraFor(cameraLimits(m.ram)!, 1300, 1250);
  jumper.ask(1300, 1250);
  let before: Uint8Array | null = null;
  let waited = 0;
  while (jumper.waiting) {
    before = m.ram.slice();
    jumper.between(m);
    if (!jumper.waiting) break;
    assert.ok(waited < JUMP_PATIENCE, `camera jump still waiting after ${waited} frames`);
    waited++;
    run(m, 1);
  }
  assert.equal(jumper.made, 1, jumper.note);
  assert.ok(waited <= JUMP_PATIENCE);
  assert.ok(waitingForFrame(m), "made only in the game's wait for the next frame");
  const changed: number[] = [];
  for (let i = 0; i < 0x10000; i++) if (before![i] !== m.ram[i]) changed.push(i);
  const allowed = new Set([0xe3ec, 0xe3ee, 0xe3be, 0xe3c0, 0xe3b6, 0xe3b8, 0xe3ba, 0xe3bc].flatMap((a) => [a, a + 1]));
  assert.ok(
    changed.length > 0 && changed.every((a) => allowed.has(a)),
    `work RAM written: ${changed.map((a) => a.toString(16)).join(" ")}`,
  );
  assert.equal(contradictions(m, want.x, want.y), 0, "the planes hold the new place at once");

  run(m, 1);
  const ram = m.ram;
  assert.deepEqual([w16(ram, 0xe3ec), w16(ram, 0xe3ee)], [want.x, want.y], "the master");
  assert.deepEqual([w16(ram, 0xe3be), w16(ram, 0xe3c0)], [want.x, want.y], "its copy, rewritten by the game from the master");
  const h = (0x400 - want.x) & 0x3ff;
  const table = (m.vdp.reg[13] & 0x3f) << 10;
  assert.deepEqual([w16(m.vdp.vram, table) & 0x3ff, w16(m.vdp.vram, table + 2) & 0x3ff], [h, h], "the game sent the horizontal scroll");
  assert.deepEqual([m.vdp.vsram[0] & 0x3ff, m.vdp.vsram[1] & 0x3ff], [want.y & 0x3ff, want.y & 0x3ff], "and the vertical");
  const cursorSquare = () => (((w16(m.ram, 0xe3ee) + w16(m.ram, 0xbf14)) >> 5) << 6) + ((w16(m.ram, 0xe3ec) + w16(m.ram, 0xbf12)) >> 5);
  assert.equal(w16(ram, 0xc240), cursorSquare(), "the cursor's square is worked out from the new camera");

  let frames = 0,
    worst = 0,
    waits = 0,
    squares = 0;
  const each = () => {
    frames++;
    worst = Math.max(worst, contradictions(m, w16(m.ram, 0xe3be), w16(m.ram, 0xe3c0)));
    if (waitingForFrame(m)) waits++;
    if (w16(m.ram, 0xc240) === cursorSquare()) squares++;
    assert.equal(w16(m.ram, 0xe3be), w16(m.ram, 0xe3ec));
    assert.equal(m.cpu.halted, false);
  };
  for (const [button, n] of [
    ["", 60],
    ["Left", 60],
    ["Up", 60],
    ["Right", 60],
    ["Down", 60],
  ] as const)
    run(m, n, button, each);
  assert.equal(frames, 300);
  assert.equal(worst, 0, "both planes equal to the grid on every frame");
  assert.equal(squares, 300, "the cursor's square in step on every frame");
  assert.ok(waits > 200, `the game reached its wait loop on ${waits} frames`);
  assert.notDeepEqual([w16(m.ram, 0xe3ec), w16(m.ram, 0xe3ee)], [want.x, want.y], "the game scrolled on from there");
});

test("a tap in a building's menu is refused with a note and writes nothing", { skip }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = fromState(rom);
  run(m, 30);
  // The cursor starts on the yard: A opens its menu.
  run(m, 8, "A");
  run(m, 200);
  assert.ok(
    m.ram.subarray(0xbf8e, 0xbfa0).some((b) => b !== 0),
    "the yard's menu is open",
  );
  const jumper = new CameraJumper();
  jumper.ask(1000, 1000);
  const ram = m.ram.slice();
  const vram = m.vdp.vram.slice();
  jumper.between(m);
  assert.equal(jumper.waiting, false);
  assert.equal(jumper.made, 0);
  assert.match(jumper.note, /^Not now: only on the battlefield/);
  assert.deepEqual(m.ram, ram);
  assert.deepEqual(m.vdp.vram, vram);
});

test("the battlefield's picture matches both planes where it overlaps the console's picture; the observer gives it, the units' pictures and the jump", {
  skip,
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = fromState(rom);
  const events: HookEvent[] = [];
  const watch = duneWatch(m, {
    push: (kind, fields, data) => events.push({ kind, fields, data: data ? Uint8Array.from(data) : new Uint8Array(0) } as HookEvent),
    holding: false,
  });
  for (let i = 0; i < 120 && !(events.some((e) => e.kind === "art_map") && events.some((e) => e.kind === UNITS_EVENT)); i++) {
    m.setButtons(0, 0);
    m.runFrame();
    watch.afterFrame();
  }
  const event = events.find((e) => e.kind === "art_map");
  assert.ok(event, "a picture was built");
  const pic = decodeArtMap(event!.data)!;
  const map = readMap(m.ram);
  assert.equal(pic.width, map.width * 32);
  assert.equal(pic.height, map.height * 32);
  // Each cell of the console's picture: the picture's tile is the two planes' cells composed.
  const vdp = m.vdp;
  const baseA = (vdp.reg[2] & 0x38) << 10;
  const baseB = (vdp.reg[4] & 7) << 13;
  const camX = w16(m.ram, 0xe3be),
    camY = w16(m.ram, 0xe3c0);
  const ox = map.left * 32,
    oy = map.top * 32;
  const tile = new Uint8Array(64);
  let cells = 0,
    differ = 0;
  for (let cy = (camY + 7) >> 3; cy < (camY + 224) >> 3; cy++) {
    for (let cx = (camX + 7) >> 3; cx < (camX + 320) >> 3; cx++) {
      const at = ((cy & 31) * 64 + (cx & 63)) << 1;
      composeCell(vdp.vram, w16(vdp.vram, baseA + at), w16(vdp.vram, baseB + at), vdp.reg[7] & 0x3f, false, tile, 0);
      const i = pic.grid[(cy - (oy >> 3)) * pic.cellsX + cx - (ox >> 3)];
      cells++;
      for (let p = 0; p < 64; p++)
        if (pic.tiles[i * 64 + p] !== tile[p]) {
          differ++;
          break;
        }
    }
  }
  assert.equal(cells, 39 * 27);
  assert.equal(differ, 0, "the picture's cells are the planes' cells");
  // Some of it is the game's black shroud, some is ground.
  const unseen = map.seen.split("").filter((c) => c === "0").length;
  assert.ok(unseen > 500 && unseen < map.width * map.height, `${unseen} squares not uncovered`);

  // The observer: the picture, the box, the units' pictures, and a jump asked by a tap.
  const observer = new DunePanelObserver(null);
  observer.take(m.frame, m.ram.slice(), events);
  let v = observer.views();
  assert.equal(v.art.on, true);
  assert.equal(v.art.key, event!.fields.key);
  assert.deepEqual(v.screen, { x: camX - ox, y: camY - oy, width: 320, height: 224 });
  assert.ok(v.units, "the units' pictures");
  const units = decodeUnits(base64ToBytes(v.units!.b64)!)!;
  const sprites = unitSprites(rom, m.ram);
  assert.equal(v.units!.missing, 0, "every unit's picture was in video memory");
  assert.equal(units.places.length, sprites.length, "one picture a unit");
  assert.ok(
    sprites.some((s) => s.own) && sprites.length < unitSprites(rom, m.ram, false).length,
    "the player's units, and not others' under the shroud",
  );
  for (const s of sprites)
    if (!s.own) assert.equal(map.seen[((s.y >> 5) - map.top) * map.width + (s.x >> 5) - map.left], "1", "others' only where uncovered");
  assert.ok(units.images.length >= 2 && units.images.every((img) => img.pixels.some((p) => p !== CLEAR)), "pictures, not empty boxes");
  observer.act({ jump: { x: 900, y: 860 } });
  for (let i = 0; i <= JUMP_PATIENCE && observer.jumper.waiting; i++) {
    observer.between(m);
    if (observer.jumper.waiting) run(m, 1);
  }
  run(m, 1);
  observer.take(m.frame, m.ram.slice(), []);
  v = observer.views();
  assert.equal(v.jump.made, 1, v.jump.note);
  const want = cameraFor(cameraLimits(m.ram)!, ox + 900, oy + 860);
  assert.deepEqual([v.screen!.x + ox, v.screen!.y + oy], [want.x, want.y]);
});

/** Frames on which the units' sprites worked out from memory equal the game's own sprite buffer. */
function unitsAgree(
  rom: Uint8Array,
  m: Genesis,
  moves: readonly (readonly [string, number])[],
): { same: number; frames: number; pieces: number } {
  // The game fills its buffer ($FFE428, followed by its links) from the units' records before it
  // moves them in the same frame: so the records of the frame before, with this frame's camera.
  let prev = m.ram.slice(),
    same = 0,
    frames = 0,
    pieces = 0;
  for (const [button, n] of moves) {
    run(m, n, button, () => {
      const ours = screenEntries(rom, prev, w16(m.ram, 0xe3be), w16(m.ram, 0xe3c0)).sort();
      prev = m.ram.slice();
      const game: string[] = [];
      for (let k = 0, guard = 0; guard < 80; guard++) {
        const at = 0xe428 + k * 8;
        const attr = w16(m.ram, at + 4);
        // Units are drawn behind the planes' front cells; the side panel and the cursor in front.
        if (!(attr & 0x8000) && (w16(m.ram, at) || w16(m.ram, at + 6)))
          game.push(`${w16(m.ram, at)},${m.ram[at + 2] & 15},${attr.toString(16)},${w16(m.ram, at + 6)}`);
        k = m.ram[at + 3] & 0x7f;
        if (!k) break;
      }
      frames++;
      pieces += game.length;
      if (ours.join(" ") === game.sort().join(" ")) same++;
    });
  }
  return { same, frames, pieces };
}

test("the units' sprites: the game's own arithmetic gives its sprite buffer on 360 frames of scrolling", { skip }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const { same, frames, pieces } = unitsAgree(rom, fromState(rom), [
    ["", 60],
    ["Down", 90],
    ["Right", 90],
    ["Up", 60],
    ["Left", 60],
  ]);
  assert.ok(pieces > 1000, `${pieces} pieces`);
  assert.equal(same, frames);
});

test("a later mission by password, buttons only: the units' sprites equal the game's on 700 frames", { skip }, () => {
  // Harkonnen mission 2 has a harvester whose record reads not live while the game still draws it.
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = fromState(rom);
  assert.ok(enterPassword(m, "DEMOLITION"), "the mentat's question");
  assert.equal(w16(m.ram, 0xc050), 1, "the campaign's second mission");
  assert.equal(w16(m.ram, 0xc274), 0, "Harkonnen");
  const { same, frames, pieces } = unitsAgree(rom, m, [
    ["", 60],
    ["Down", 300],
    ["Right", 340],
  ]);
  assert.ok(pieces > 1000, `${pieces} pieces`);
  assert.equal(same, frames);
});

test("a saved state made after a camera jump loads and the game runs on in step", { skip }, () => {
  // The cartridge keeps no battlefield save (missions are passwords), so the player's saved state.
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = fromState(rom);
  run(m, 30);
  const jumper = new CameraJumper();
  jumper.ask(1300, 1250);
  for (let i = 0; i <= JUMP_PATIENCE && jumper.waiting; i++) {
    jumper.between(m);
    if (jumper.waiting) run(m, 1);
  }
  assert.equal(jumper.made, 1, jumper.note);
  const bytes = encodeState(m.snapshot());
  const n = new Genesis(rom, { render: drawWide });
  n.restore(decodeState(bytes) as MachineState);
  assert.deepEqual([w16(n.ram, 0xe3ec), w16(n.ram, 0xe3ee)], [w16(m.ram, 0xe3ec), w16(m.ram, 0xe3ee)], "the jump is in the state");
  let worst = 0;
  for (const [button, frames] of [
    ["", 60],
    ["Left", 60],
    ["Up", 60],
  ] as const)
    run(n, frames, button, () => {
      worst = Math.max(worst, contradictions(n, w16(n.ram, 0xe3be), w16(n.ram, 0xe3c0)));
      assert.equal(n.cpu.halted, false);
    });
  assert.equal(worst, 0, "both planes equal to the grid on every frame after loading");
});
