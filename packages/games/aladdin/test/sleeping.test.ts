// Aladdin's things not yet woken (sleeping.ts), with a local game file (skipped without): buttons
// from power-on through the Market and, two level skips on, the Desert. Every thing the game wakes
// starts where it was placed, in the frame and facing drawn for it while it waited; the wide view
// draws waiting things in its margins in both levels; and a thing the game has made is not also
// drawn as waiting. The spawner is only watched (an exec hook that reads registers).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { LEVEL_SKIP, TO_PLAY, frames, walkRight } from "../buttons.ts";
import { CAMERA_X, CAMERA_Y, FREE_CAMERA, GAME_STATE, layoutOf, wideView } from "../wideview.ts";
import { WAITING, kindArt, placeSleeping } from "../sleeping.ts";
import { drawWide } from "../../../wideview/render.ts";

/** The spawner's last instruction, with the new object in a5, its block number in d2 and its kind in d3. */
const SPAWNED = 0x1b529c;

const word = (mem: Uint8Array, at: number) => (mem[at & 0xffff] << 8) | mem[(at + 1) & 0xffff];

const found = findGames().find((g) => g.known.game.id === "aladdin");

test("woken things start where they waited, as drawn; waiting things fill the margins of the Market and the Desert, never twice", {
  skip: found ? false : "no Aladdin ROM found",
}, (t) => {
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(found!.path))), { render: drawWide });
  const ram = m.ram;
  const rules = wideView(m);
  rules.viewWidth = 640;
  rules.viewHeight = 256;
  // The Desert starts paused after the level skip: Start resumes it.
  const script = [
    ...frames(TO_PLAY),
    ...walkRight(1500),
    ...frames([...LEVEL_SKIP, ...LEVEL_SKIP, [6, "Start"], [30, ""]]),
    ...walkRight(1500),
  ];

  const woken: { slot: number; kind: number; block: number; x: number; y: number; aladdin: number }[] = [];
  m.onExec(SPAWNED, (mm) => {
    const slot = mm.cpu.r[13] & 0xffff;
    woken.push({
      slot,
      kind: mm.cpu.r[3] & 0xff,
      block: mm.cpu.r[2] & 0xffff,
      x: word(ram, slot + 2),
      y: word(ram, slot + 4),
      aladdin: word(ram, 0x7e02),
    });
  });
  const pending: typeof woken = [];
  const fails: string[] = [];
  const matched: Record<string, number> = {};
  const drawn: Record<string, number> = {};
  let liveChecked = 0;
  let kept = 0;
  const undrawn = new Set<number>();

  for (let f = 0; f < script.length; f++) {
    rules.beforeFrame();
    const level = FREE_CAMERA[word(ram, GAME_STATE)] ?? "other";
    if (rules.extraCount > 0) drawn[level] = Math.max(drawn[level] ?? 0, rules.extraCount);
    m.setButtons(0, script[f]);
    m.runFrame();
    pending.push(...woken.splice(0));
    // The first frame the game draws a woken thing: its frame, place and facing against the waiting picture.
    for (let i = pending.length - 1; i >= 0; i--) {
      const o = pending[i];
      const frame = ((word(ram, o.slot + 0x14) << 16) | word(ram, o.slot + 0x16)) >>> 0;
      if (!frame) continue;
      pending.splice(i, 1);
      // The game clears a woken thing's waiting byte, so the waiting picture goes as it wakes.
      if (ram[WAITING + o.block]) kept++;
      const art = kindArt(m.rom, o.kind);
      if (!art) {
        undrawn.add(o.kind);
        continue;
      }
      const mirrored = art.mirrored || (art.facesAladdin && o.aladdin < o.x + art.dx);
      const ok =
        art.frame === frame &&
        word(ram, o.slot + 2) === o.x + art.dx &&
        word(ram, o.slot + 4) === o.y + art.dy &&
        (ram[o.slot + 9] !== 0) === mirrored;
      if (ok) matched[level] = (matched[level] ?? 0) + 1;
      else fails.push(`kind ${o.kind.toString(16)} at frame ${f}`);
    }
    // A live thing whose waiting byte is still set (the game keeps it for some kinds) is not drawn as waiting too.
    const layout = layoutOf(ram, m.rom.length);
    if (f % 20 === 0 && layout && rules.extraCount > 0) {
      for (let s = 1; s < 32; s++) {
        const at = 0x7e40 + s * 0x42;
        if (!ram[at] || !ram[at + 0x34] || !ram[WAITING + word(ram, at + 0x32)]) continue;
        const place = (r: Uint8Array): number =>
          placeSleeping(
            m.rom,
            r,
            layout.stride,
            layout.rows >> 1,
            word(r, CAMERA_X),
            word(r, CAMERA_Y),
            new Int16Array(2048),
            0,
            () => 0,
            [-160, 0, 480, 224],
          );
        const asleep = ram.slice();
        asleep[at] = 0;
        assert.ok(place(ram) < place(asleep) || !kindArt(m.rom, ram[at + 0x34]), `slot ${s} drawn twice at frame ${f}`);
        liveChecked++;
      }
    }
  }
  t.diagnostic(
    `matched: Market ${matched.market}, Desert ${matched.desert}; failed ${fails.length}; most pieces drawn: Market ${drawn.market}, Desert ${drawn.desert}; woken with the waiting byte kept ${kept}, those checked live ${liveChecked}; kinds not drawn: ${[...undrawn].map((k) => k.toString(16)).join(" ") || "none"}`,
  );
  assert.deepEqual(fails, []);
  assert.ok((matched.market ?? 0) >= 30, `Market woke ${matched.market}`);
  assert.ok((matched.desert ?? 0) >= 30, `Desert woke ${matched.desert}`);
  assert.ok((drawn.market ?? 0) > 0 && (drawn.desert ?? 0) > 0, "waiting things drawn in both levels");
  assert.equal(drawn.other, undefined, "nothing drawn outside the two wide levels");
});
