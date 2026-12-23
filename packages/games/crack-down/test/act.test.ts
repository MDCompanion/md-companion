import { clearThird, second, thirdAct, walker } from "../tools/third.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide } from "../../../wideview/render.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { GAMES } from "../../index.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 } from "../../shared/bytes.ts";
import { artPictureFromEvent, cramPaletteRgb, recallArtPicture, decodeArtMap, renderArtMapRgba } from "../../shared/artmap.ts";
import { first, file, play } from "../bot/play.ts";
import { game } from "../module.ts";
import { observer, watch, readStatus } from "../artmap.ts";
import { goal, pagePanels } from "../companion/pagepanels.ts";
import { GAME_STYLE_EVENT } from "../../shared/gamestyle.ts";
import { guards } from "../guards.ts";
import { inPlay, chipOrigin, wideView } from "../wideview.ts";
import { itemPieces } from "../sites.ts";
import { INFINITE_AMMO, INFINITE_CREDITS, INFINITE_LIVES, INVINCIBLE } from "../houserules.ts";

const skip = !existsSync(file) || !existsSync(first);
const state = (path: string) => decodeState(readFileSync(path)) as MachineState;

test("The map is available from the standalone page and the quick key", () => {
  assert.equal(GAMES.find((k) => k.game === game)?.pagePanels, pagePanels);
  assert.equal(pagePanels.quick?.panel, "map");
  assert.equal(pagePanels.quick?.key, "n");
  assert.equal(pagePanels.displaySettings?.length, 1);
  assert.deepEqual(
    pagePanels.panels.map((p) => p.id),
    ["map", "status"],
  );
  assert.equal(readStatus(new Uint8Array(65536), new Uint8Array(0)), null);
});

test("All three marks by buttons with no Tweaks, the exit and next act", { skip, timeout: 120000 }, () => {
  const rom = new Uint8Array(readFileSync(file)),
    m = new Genesis(rom);
  m.restore(state(first));
  const start = readStatus(m.ram, rom)!;
  assert.deepEqual([start.time, start.lives, start.credits, start.ammo, start.reserve, start.special], ["2:33", 5, 4, 20, 0, 2]);
  assert.deepEqual(
    start.marks.filter((p) => !p.kind).map((p) => [p.x, p.y]),
    [
      [192, 136],
      [352, 120],
      [472, 120],
    ],
  );
  assert.deepEqual([start.x, start.y], [24, 16]);
  const sequence: number[][] = [];
  play(m, (name) => {
    const s = readStatus(m.ram, rom)!;
    sequence.push([s.act, s.remaining, s.lives, s.ammo, s.special]);
    assert.equal(s.marks.filter((p) => !p.kind).length, s.remaining);
    if (name === "exit") {
      assert.equal(goal(s), "Leave by a green exit");
      assert.deepEqual(
        s.exits.map((p) => [p.x, p.y]),
        [
          [488, 32],
          [488, 192],
        ],
      );
    } else {
      assert.equal(s.exits.length, 0);
      assert.match(goal(s), /marks left/);
    }
  });
  assert.deepEqual(sequence, [
    [1, 3, 5, 20, 0],
    [1, 2, 5, 20, 0],
    [1, 0, 4, 24, 0],
    [2, 3, 4, 22, 0],
  ]);
});

test("Status follows the existing ammunition Tweak and plain play", { skip }, () => {
  const rom = new Uint8Array(readFileSync(file));
  for (const on of [false, true]) {
    const m = new Genesis(rom);
    m.restore(state(first));
    if (on) assert.equal(m.applyPatch(INFINITE_AMMO), "done");
    m.setButtons(0, buttonMask("B"));
    for (let i = 0; i < 10; i++) m.runFrame();
    assert.equal(readStatus(m.ram, rom)!.ammo, on ? 20 : 19);
  }
});

for (const name of ["crackdown_act1", "first-mark", "exit", "act-two"]) {
  const path = localPath("states/crack-down/" + name + ".state");
  test(name + " — whole map, the radar strip, object graphics and unchanged play", {
    skip: skip || !existsSync(path),
    timeout: 60000,
  }, async () => {
    const rom = new Uint8Array(readFileSync(file));
    const m = new Genesis(rom, { render: drawWide }),
      plain = new Genesis(rom, { render: drawWide });
    const saved = state(path);
    m.restore(saved);
    plain.restore(saved);
    const events: HookEvent[] = [];
    const hook = watch(m, {
      push: (kind, fields, data) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }),
    });
    const store = new Map<string, Uint8Array>();
    const panel = observer(rom, {
      get: async (key) => store.get(key) ?? null,
      set: async (k, b) => {
        store.set(k, b);
      },
      keys: async () => [...store.keys()],
    });
    const rules = wideView(m);
    rules.viewWidth = 640;
    rules.viewHeight = 360;
    for (let f = 0; f < 72; f++) {
      rules.beforeFrame();
      m.runFrame();
      plain.runFrame();
      hook.afterFrame();
      panel.take(f, m.ram, events.splice(0));
    }
    await Promise.resolve();
    const v = panel.views();
    assert.equal(v.gameStyle?.text, "#cccccc");
    assert.equal(v.gameStyle?.back, "#000000");
    assert.ok(v.status && v.stored && v.key);
    const pic = decodeArtMap(recallArtPicture(v.key)!)!;
    assert.deepEqual([pic.width, pic.height], [512, 256]);
    const art = new Uint32Array(renderArtMapRgba(pic).buffer);
    const wide = m.renderer!,
      native = plain.renderer!;
    assert.equal(wide.outWidth, 640);
    assert.deepEqual(m.ram, plain.ram);
    for (let y = 0; y < 88; y++)
      assert.deepEqual(wide.pixels.subarray(y * 640, y * 640 + 320), native.pixels.subarray(y * 320, y * 320 + 320));
    const [x0, y0] = chipOrigin(m);
    let same = 0;
    for (let y = 88; y < 224; y++) {
      for (let x = 0; x < 320; x++) {
        const color = native.pixels[y * 320 + x];
        assert.equal(wide.pixels[(wide.top + y) * 640 + wide.left + x], color);
        if (x < 150 && art[(y0 + y) * 512 + x0 + x] === color) same++;
      }
    }
    console.log(name, same, "matching playfield pixels of", 150 * 136, "extra sprites", rules.extraCount);
    assert.ok(same > 150 * 136 * 0.9);
    const entries = itemPieces(m.ram, m.rom, x0, y0 + 88);
    const vram = m.vdp.vram,
      b = (m.vdp.reg[5] & 126) << 9;
    let matches = 0;
    for (let i = 0; i < 80; i++) {
      const p = b + 8 * i;
      if (
        entries.some(
          (e) =>
            e.x === (u16(vram, p + 6) & 511) - 128 &&
            e.y === (u16(vram, p) & 511) - 128 &&
            e.attr === u16(vram, p + 4) &&
            vram[p + 2] === 5,
        )
      )
        matches++;
      if (!vram[p + 3]) break;
    }
    assert.ok(matches >= 1);
    const actors = guards(m.ram, rom);
    assert.ok(
      actors.some(
        (a) =>
          !a.dormant &&
          Array.from({ length: 8 }, (_, i) => b + 8 * (40 + i)).some(
            (p) => u16(vram, p + 4) === a.attr && (u16(vram, p + 6) & 511) === a.x - x0 + 128 && (u16(vram, p) & 511) === a.y - y0 + 128,
          ),
      ),
    );
    let guardInk = 0,
      itemInk = 0;
    let visible = 0,
      drawn = 0;
    for (let i = 0; i < rules.extraCount; i++) {
      const x = rules.extraEntry[i * 4] + wide.left,
        y = rules.extraEntry[i * 4 + 1] + wide.top;
      if (
        x >= 0 &&
        y >= 88 &&
        x + 16 <= 640 &&
        y + 16 <= 360 &&
        (x + 16 <= wide.left || x >= wide.left + 320 || y >= wide.top + 224 || y + 16 <= wide.top + 88)
      ) {
        visible++;
        const attr = rules.extraEntry[i * 4 + 3],
          palette = cramPaletteRgb(m.vdp.cram);
        let ink = 0;
        for (let dy = 0; dy < 16; dy++)
          for (let dx = 0; dx < 16; dx++) {
            const tx = attr & 0x800 ? 15 - dx : dx,
              ty = attr & 0x1000 ? 15 - dy : dy;
            const tile = (attr & 2047) + 2 * (tx >> 3) + (ty >> 3);
            const nibble = (vram[tile * 32 + (ty & 7) * 4 + ((tx & 7) >> 1)] >> (tx % 2 ? 0 : 4)) & 15;
            if (!nibble) continue;
            const p = 3 * (((attr >> 9) & 48) + nibble);
            const z = 4 * ((y + dy) * 640 + x + dx);
            const rgb = new Uint8Array(wide.pixels.buffer, wide.pixels.byteOffset + z, 3);
            if (rgb[0] === palette[p] && rgb[1] === palette[p + 1] && rgb[2] === palette[p + 2]) ink++;
          }
        if (ink >= 24) {
          drawn++;
          if (actors.some((a) => a.attr === attr && a.x === x - wide.left + x0 && a.y === y - wide.top + y0)) guardInk++;
          else itemInk++;
        }
      }
    }
    assert.ok(visible > 0);
    console.log(name, "extra pieces visible with matching ink", drawn, "of", visible);
    assert.ok(drawn > 0);
    assert.equal(drawn, visible);
    assert.ok(guardInk > 0 && itemInk > 0);
    rules.panelsAtEdges = false;
    rules.beforeFrame();
    m.runFrame();
    plain.runFrame();
    // In the middle the strip is where the console has it (moved down only by a zoom that cuts the top).
    assert.equal(rules.topPanelInMiddle, true);
    for (let y = 0; y < 224; y++) {
      const p = (wide.top + y) * 640 + wide.left;
      assert.deepEqual(wide.pixels.subarray(p, p + 320), native.pixels.subarray(y * 320, y * 320 + 320));
    }
  });
}

// Remember each resting guard's preview and tick it off when the game draws that guard there.
function guardWatch(m: Genesis, act: number) {
  const saved = new Map<number, string>(),
    matched = new Set<number>(),
    types = new Set<number>();
  function frame() {
    if (!inPlay(m) || u16(m.ram, 0xe012) !== act) return;
    const [cx, cy] = chipOrigin(m),
      v = m.vdp.vram,
      b = (m.vdp.reg[5] & 126) << 9;
    for (const a of guards(m.ram, m.rom)) {
      if (a.dormant) {
        saved.set(a.i, [a.x, a.y, a.attr].join());
        types.add(a.type);
        continue;
      }
      if (!saved.has(a.i) || matched.has(a.i)) continue;
      for (let j = 40; j < 48; j++) {
        const p = b + 8 * j;
        const actual = [(u16(v, p + 6) & 511) - 128 + cx, (u16(v, p) & 511) - 128 + cy, u16(v, p + 4)].join();
        if (saved.get(a.i) === actual && v[p + 2] === 5) matched.add(a.i);
      }
    }
  }
  return { frame, saved, matched, types };
}

test("A resting guard reappears in the game at the preview's exact spot and frame", { skip, timeout: 120000 }, () => {
  const rom = new Uint8Array(readFileSync(file)),
    m = new Genesis(rom, { render: false });
  m.restore(state(first));
  const watch = guardWatch(m, 0);
  play(m, () => {}, watch.frame);
  assert.deepEqual(
    [...watch.matched].sort((a, b) => a - b),
    [5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17, 24, 25],
  );
});

test("The radar reaches the corner at smaller Fill sizes too", { skip }, () => {
  for (const [width, height] of [
    [400, 240],
    [480, 270],
  ]) {
    const rom = new Uint8Array(readFileSync(file));
    const m = new Genesis(rom, { render: drawWide }),
      plain = new Genesis(rom, { render: drawWide });
    const saved = state(first);
    m.restore(saved);
    plain.restore(saved);
    const rules = wideView(m);
    rules.viewWidth = width;
    rules.viewHeight = height;
    for (let f = 0; f < 72; f++) {
      rules.beforeFrame();
      m.runFrame();
      plain.runFrame();
    }
    const wide = m.renderer!,
      native = plain.renderer!;
    assert.equal(wide.outWidth, width);
    assert.equal(wide.outHeight, height);
    assert.equal(rules.topPanel, 88);
    for (let y = 0; y < 224; y++) {
      const p = y < 88 ? y * width : (wide.top + y) * width + wide.left;
      assert.deepEqual(wide.pixels.subarray(p, p + 320), native.pixels.subarray(y * 320, y * 320 + 320));
    }
    rules.forceConsole = true;
    rules.beforeFrame();
    m.runFrame();
    plain.runFrame();
    assert.equal(wide.outWidth, 320);
    assert.deepEqual(wide.pixels, native.pixels);
    assert.deepEqual(m.ram, plain.ram);
  }
});

test("Loading another act drops the previous map while the new colours settle", {
  skip: skip || !existsSync(localPath("states/crack-down/act-two.state")),
}, async () => {
  const rom = new Uint8Array(readFileSync(file)),
    m = new Genesis(rom, { render: false });
  const pending: HookEvent[] = [];
  let looks = 0;
  const hook = watch(m, {
    push: (kind, fields, data) => {
      if (kind === GAME_STYLE_EVENT) looks++;
      pending.push({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) });
    },
  });
  const panel = observer(rom, { get: async () => null, set: async () => {}, keys: async () => [] });
  let previous = "";
  for (const [i, name] of ["crackdown_act1", "act-two", "crackdown_act1"].entries()) {
    m.restore(state(localPath("states/crack-down/" + name + ".state")));
    hook.reset();
    for (let f = 0; f < 120; f++) {
      m.runFrame();
      hook.afterFrame();
      panel.take(f, m.ram, pending.splice(0));
      if (f === 0) assert.equal(panel.views().key, "");
    }
    await Promise.resolve();
    const v = panel.views();
    assert.ok(v.key && v.stored && v.gameStyle);
    assert.equal(v.status?.act, i === 1 ? 2 : 1);
    assert.notEqual(v.key, previous);
    previous = v.key;
    assert.equal(looks, i + 1);
  }
});

test("Act three from the second radar: counters, off-screen supplies and terrain", { skip: skip || !existsSync(second) }, () => {
  const replay = thirdAct();
  const m = new Genesis(replay.rom, { render: drawWide });
  m.restore(replay.snapshot());
  const rules = wideView(m);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const events: HookEvent[] = [];
  const hook = watch(m, { push: (kind, fields, data) => events.push({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }) });
  for (let f = 0; f < 72; f++) {
    rules.beforeFrame();
    m.runFrame();
    hook.afterFrame();
    // Check the original colours on delivery, before palette cycling.
    if (events.some(artPictureFromEvent)) break;
  }
  const s = readStatus(m.ram, m.rom)!;
  assert.equal(goal(s), "3 marks left");
  assert.deepEqual(
    s.marks.filter((p) => p.kind === 0).map((p) => [p.x, p.y]),
    [
      [192, 224],
      [288, 224],
      [472, 128],
    ],
  );
  const pic = events.map(artPictureFromEvent).find(Boolean);
  assert.ok(pic);
  const map = decodeArtMap(pic.bytes)!;
  assert.deepEqual([map.width, map.height], [512, 256]);
  const art = new Uint32Array(renderArtMapRgba(map).buffer);
  const wide = m.renderer!;
  const [x0, y0] = chipOrigin(m);
  let same = 0;
  for (let y = 88; y < 224; y++)
    for (let x = 0; x < 150; x++) if (art[(y0 + y) * 512 + x0 + x] === wide.pixels[(wide.top + y) * wide.outWidth + wide.left + x]) same++;
  assert.ok(same > 150 * 136 * 0.9);
  for (let f = 0; f < 60; f++) {
    rules.beforeFrame();
    m.runFrame();
  }
  assert.equal(wide.outWidth, 640);
  assert.deepEqual(chipOrigin(m), [x0, y0]);
  const extras = new Set(
    Array.from({ length: rules.extraCount }, (_, i) =>
      [rules.extraEntry[i * 4], rules.extraEntry[i * 4 + 1], rules.extraEntry[i * 4 + 3]].join(),
    ),
  );
  for (const { x, y, attr } of itemPieces(m.ram, m.rom, x0, y0 + 88)) assert.ok(extras.has([x, y, attr].join()));
  console.log("Act 3", same, "matching pixels,", extras.size, "extras,", s.marks.length, "sites");
  assert.equal(s.marks.length, 6);
});

test("Act three by buttons: each mark, both exits, resting guards and the way out", {
  skip: skip || !existsSync(second),
  timeout: 120000,
}, () => {
  const m = thirdAct();
  const watch = guardWatch(m, 2),
    counts: number[] = [];
  clearThird(m, (n) => counts.push(n), watch.frame);
  assert.deepEqual(counts, [2, 1, 0]);
  const s = readStatus(m.ram, m.rom)!;
  assert.equal(goal(s), "Leave by a green exit");
  assert.deepEqual(
    s.exits.map((e) => [e.x, e.y, e.w, e.h]),
    [
      [480, 64, 32, 48],
      [480, 160, 32, 48],
    ],
  );
  // Both supplies on the way were taken: only the one by the last mark is left.
  assert.deepEqual(
    s.marks.map((p) => [p.kind, p.x, p.y]),
    [[1, 472, 144]],
  );
  // The third act's guards are of other types than the first two acts'.
  assert.deepEqual([...watch.types].sort(), [4, 5, 6, 7]);
  assert.ok(watch.matched.size >= 20, watch.matched.size + " of " + watch.saved.size + " guards matched");
  const { go, hold } = walker(m);
  go("Up", 88);
  go("Right", 500);
  hold("", 600);
  assert.deepEqual([readStatus(m.ram, m.rom)?.act, readStatus(m.ram, m.rom)?.remaining], [4, 4]);
});

test("Lives, credits and hits Tweaks in the third act", { skip: skip || !existsSync(second), timeout: 120000 }, () => {
  const start = thirdAct().snapshot();
  const run = (patches: (typeof INVINCIBLE)[]) => {
    const m = new Genesis(new Uint8Array(readFileSync(file)), { render: false });
    m.restore(start);
    for (const p of patches) assert.equal(m.applyPatch(p), "done");
    const seen: string[] = [];
    // Stand still among the guards; after the last life, press Start to continue.
    for (let f = 0; f < 6000; f++) {
      m.setButtons(0, f > 2500 && f % 60 < 5 ? buttonMask("Start") : 0);
      m.runFrame();
      const s = readStatus(m.ram, m.rom);
      if (s) seen.push(s.lives + "/" + s.credits);
    }
    return new Set(seen);
  };
  const plain = run([]);
  assert.ok(plain.has("0/4") && plain.has("5/3"));
  assert.deepEqual([...run([INVINCIBLE])], ["4/4"]);
  const lives = run([INFINITE_LIVES]);
  assert.ok(![...lives].some((v) => !v.startsWith("4/")));
  const credits = run([INFINITE_CREDITS]);
  assert.ok(credits.has("0/4") && credits.has("5/4") && ![...credits].some((v) => !v.endsWith("/4")));
});
