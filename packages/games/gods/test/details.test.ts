import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { writePatch } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import { u32 } from "../../shared/bytes.ts";
import { decodePiece, word, wideView, matches } from "../wideview.ts";
import { opening, stretch } from "../bot/opening.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { cityLadders, price, status } from "../companion/pagepanels.ts";
import { readLook } from "../gamestyle.ts";
import { drawWide } from "../../../wideview/render.ts";
const found = findGames().find((g) => g.known.game.id === "gods");
function play(m: Genesis, steps: [number, string][], tick = () => {}) {
  for (const [n, b] of steps) {
    m.setButtons(0, b ? buttonMask(b) : 0);
    for (let i = 0; i < n; i++) {
      m.runFrame();
      tick();
    }
  }
}
test("All three builders agree with the plain sprite table and its live artwork", { skip: !found }, () => {
  const rom = new Uint8Array(readFileSync(found!.path)),
    m = new Genesis(rom),
    v = m.vdp.vram;
  const seen = new Set<number>();
  const pending = new Map<number, ReturnType<typeof decodePiece>[]>();
  for (const [pc, table] of [
    [0x18d8, 0x19d2],
    [0x1174, 0x11e6],
    [0x128c, 0],
  ]) {
    const pieces: ReturnType<typeof decodePiece>[] = [];
    pending.set(pc, pieces);
    m.onExec(pc, () => {
      if (!seen.has(pc) && m.frame >= 800) pieces.push(decodePiece(m, table));
    });
  }
  play(m, [...opening(1), ...stretch(1)], () => {
    for (const [pc, list] of pending) {
      for (const p of list) {
        let i = 0xd000;
        for (let j = 0; j < 80; j++) {
          if (j) {
            const link = v[i + 3] & 127;
            if (!link) break;
            i = 0xd000 + 8 * link;
          }
          const attr = word(v, i + 4);
          if (word(v, i + 6) !== p.x + 128 || word(v, i) !== p.y + 128 || v[i + 2] !== rom[p.frame + 12] || (attr & 0xf800) !== p.flags)
            continue;
          const addr = u32(rom, p.frame),
            length = word(rom, p.frame + 4),
            at = (attr & 2047) * 32;
          if (
            length &&
            rom.subarray(addr, addr + length).some((x) => x) &&
            Buffer.from(v.subarray(at, at + length)).equals(rom.subarray(addr, addr + length))
          )
            seen.add(pc);
        }
      }
      if (seen.has(pc) || list.length > 80) list.length = 0;
    }
  });
  assert.deepEqual([...seen].sort(), [0x1174, 0x128c, 0x18d8]);
  assert.equal(status(m.ram).score, 518);
});
for (let n = 1; n <= 4; n++)
  test("Energy and Lives on, level " + n + " opening and message style", { skip: !found }, () => {
    const rom = new Uint8Array(readFileSync(found!.path));
    for (const rule of HOUSE_RULES) writePatch(rom, rule.patch, true);
    const m = new Genesis(rom, { render: drawWide }),
      view = wideView(m);
    view.viewWidth = 640;
    const steps = opening(n);
    if (n > 1) {
      play(m, steps.splice(0, steps.length - 18));
      assert.equal(status(m.ram).gold, 80000);
      assert.equal(word(m.vdp.vram, 0xdc00), 0xe781);
      // Compare with the decimal amount printed in the shop window.
      const digits = Array.from({ length: 36 }, (_, i) => word(m.vdp.vram, 0xdc84 + i * 2) - 0xe7aa).filter((x) => x >= 0 && x <= 9);
      assert.ok(digits.length >= 3);
      assert.equal(price(m.ram), Number(digits.join("")));
      assert.equal(status(m.ram).carried, 0);
      assert.deepEqual(m.vdp.vram.slice(0x781 * 32, 0x7ce * 32), rom.slice(0xbed94, 0xbed94 + 77 * 32));
      const look = readLook(rom, m.vdp.cram, 3);
      assert.ok(look);
    }
    play(m, steps);
    assert.ok(matches(m));
    if (n === 1) assert.ok(cityLadders(m.ram).some((l) => l.x === 240 && l.top <= 914 && l.bottom >= 944));
    assert.ok(readLook(rom, m.vdp.cram, 1));
    let pieces = 0;
    play(m, stretch(n), () => {
      view.beforeFrame();
      pieces += view.extraCount;
    });
    assert.ok(pieces > 0);
    assert.equal(status(m.ram).lives, 2);
  });
