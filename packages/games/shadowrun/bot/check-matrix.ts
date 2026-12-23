// Spoilers. The opening route on a decker, through system search to the first
// access node. Run separately with node packages/games/shadowrun/bot/check-matrix.ts.
// The run takes around 32,000 game frames.
import assert from "node:assert/strict";
import { Genesis } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { Follower, TERMINAL } from "./follow.ts";
import { shadowrunRom } from "./run.ts";
import { earnBackRent, collectBelongings } from "./route.ts";
import { playerAt } from "./walk.ts";
import { fieldGuide } from "../fieldguide.ts";
import { readDisplay } from "../screen.ts";

function check(rom: Uint8Array): void {
  const fw = new Follower(new Genesis(rom, { render: drawWide, sound: false, battery: true }));
  const guide = () => fieldGuide(rom, fw.ram);
  fw.wait(1300);
  fw.tap("Start", 116);
  fw.tap("A", 116);
  fw.tap("Down");
  for (const k of ["A", "Start", "A", "A", "A", "B", "B", "A"]) fw.tap(k, 116);
  fw.wait(120);
  assert.equal(fw.area(), 2);
  assert.ok(guide().crew[0].hasJack);
  assert.ok(earnBackRent(fw), "earn the back rent");
  assert.ok(collectBelongings(fw), "collect the lockbox");
  assert.ok(guide().deck && guide().clearedRent);
  const at = playerAt(fw.ram);
  const nearest = fw
    .rects(TERMINAL)
    .map((t, i) => ({ i, gap: Math.abs(at.x - (t.left + t.right) / 2) + Math.abs(at.y - (t.top + t.bottom) / 2) }))
    .sort((a, b) => a.gap - b.gap)[0];
  assert.ok(nearest);
  fw.walk(TERMINAL, nearest.i);
  fw.wait(60);
  assert.equal(guide().screen, "terminal");
  fw.tap("Down");
  fw.tap("Down");
  fw.tap("A");
  assert.equal(guide().screen, "cyberspace");
  fw.tap("Down");
  fw.tap("A");
  fw.wait(870);
  assert.equal(guide().screen, "programs");
  const program = readDisplay(fw.machine);
  assert.ok(program?.image);
  assert.deepEqual(
    program.lines.slice(0, 4).map((s) => Number(s.match(/\d+/)?.[0])),
    [3, 18, 30, 2],
  );
  assert.ok(program.lines[6]);
  fw.tap("Start");
  fw.wait(420);
  assert.equal(guide().screen, "matrix");
  const node = readDisplay(fw.machine);
  assert.ok(node?.lines[0].startsWith("SAN"));
  assert.ok(node?.lines[1].includes("?"));
  assert.ok(node?.lines[2] && node.lines[3]);
  console.log("Decker, lockbox, terminal, system search, program figures and access node checked at frame", fw.machine.frame);
}
if (import.meta.main) {
  const rom = shadowrunRom();
  if (rom) check(rom);
  else console.log("Shadowrun cartridge unavailable.");
}
