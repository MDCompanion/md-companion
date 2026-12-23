// The exit pointer reads the same squares as the layout reader, moved by the camera, and does not
// change the game. Phantasy Star IV has no picture aid, so its Tweaks menu has no such row.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { game as ps4 } from "../../phantasy-star-4/module.ts";
import { aidPlacement, tweakRows } from "../../../player/player.ts";
import { game } from "../module.ts";
import { exits, keys } from "../targets.ts";
import { CAMERA_Y, mazeCamera } from "../wideview.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "gauntlet-4");

const OPENING: [number, string][] = [[1500, ""]];
for (let k = 0; k < 6; k++) OPENING.push([5, "Start"], [195, ""]);
OPENING.push([5, "C"], [100, ""], [5, "Start"], [300, ""], [5, "Start"], [100, ""]);

function differ(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) return Math.abs(a.length - b.length) + 1;
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
}

/** The nearest exit and key, in picture pixels, from the layout and the camera. */
function expected(machine: Genesis): { x: number; y: number; kind: "exit" | "key" }[] {
  const ram = machine.ram;
  const camera = mazeCamera(machine);
  const originX = camera - machine.renderer!.left;
  const originY = word(ram, CAMERA_Y) - machine.renderer!.top;
  const ptr = ((word(ram, 0x0b50) << 16) | word(ram, 0x0b52)) >>> 0;
  const at = ptr & 0xffff;
  const px = word(ram, at + 2);
  const py = word(ram, at + 4);
  const closest = (points: { x: number; y: number }[]) => {
    let best = points[0];
    let bestD = Number.POSITIVE_INFINITY;
    for (const point of points) {
      const d = (point.x - px) ** 2 + (point.y - py) ** 2;
      if (d < bestD) {
        bestD = d;
        best = point;
      }
    }
    return best;
  };
  const exitAt = closest(exits(ram).map((cell) => ({ x: cell.col * 16, y: cell.row * 16 })));
  const keyAt = closest(keys(ram));
  return [
    { x: exitAt.x - originX, y: exitAt.y - originY, kind: "exit" },
    { x: keyAt.x - originX, y: keyAt.y - originY, kind: "key" },
  ];
}

test("an arrow sits on the edge for a target outside the picture, and on the target when it is inside", () => {
  const marks = aidPlacement(320, 224, [
    { x: 100, y: 50, kind: "exit" },
    { x: 1000, y: 40, kind: "key" },
    { x: -20, y: 40, kind: "key" },
  ]);
  assert.equal(marks.length, 2);
  assert.deepEqual(marks[0], { x: 100, y: 50, kind: "exit", inside: true });
  assert.equal(marks[1].kind, "key");
  assert.equal(marks[1].inside, false);
  assert.ok(marks[1].x >= 300 && marks[1].x < 320, String(marks[1].x));
});

test("Phantasy Star IV's Tweaks rows hold no picture aid", () => {
  const rules = ps4.houseRules ?? [];
  const rows = tweakRows(rules);
  assert.ok(rules.length > 0);
  assert.deepEqual(
    rows.map((row) => row.id),
    rules.map((rule) => `house.${rule.id}`),
  );
  assert.equal(
    rows.some((row) => row.id === "house.exitpointer"),
    false,
  );
});

test("the pointer follows the layout and the camera, and the aid does not change the game", {
  skip: found ? false : "no Gauntlet IV ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const machine = new Genesis(rom, { render: drawWide });
  const rules = game.wideView!(machine);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  const press = (frames: number, button: string) => {
    const mask = button ? buttonMask(button) : 0;
    for (let i = 0; i < frames; i++) {
      rules.beforeFrame();
      machine.setButtons(0, mask);
      machine.runFrame();
    }
  };
  for (const [frames, button] of OPENING) press(frames, button);
  assert.ok(mazeCamera(machine) >= 0, "the opening reaches play");

  const shot = machine.snapshot();
  const run = (aidOn: boolean, callPointer: boolean) => {
    const copy = new Genesis(rom, { render: drawWide });
    copy.restore(shot);
    const view = game.wideView!(copy);
    view.viewWidth = 640;
    view.viewHeight = 360;
    view.aidOn = aidOn;
    if (callPointer) view.pointer!();
    view.beforeFrame();
    copy.setButtons(0, 0);
    copy.runFrame();
    if (callPointer) view.pointer!();
    return copy;
  };
  const plain = run(false, false);
  const off = run(false, true);
  const on = run(true, true);
  const offPixels = differ(plain.renderer!.pixels, off.renderer!.pixels);
  const offRam = differ(plain.ram, off.ram);
  const onRam = differ(plain.ram, on.ram);
  console.log("off pixels", offPixels, "ram", offRam, "on ram", onRam);
  assert.equal(offPixels, 0);
  assert.equal(offRam, 0);
  assert.equal(onRam, 0);

  const shots = [machine.snapshot()];
  for (const dir of ["Right", "Down", "Left"]) {
    press(240, dir);
    shots.push(machine.snapshot());
  }
  shots.forEach((held, n) => {
    machine.restore(held);
    rules.beforeFrame();
    const before = Uint8Array.from(machine.ram);
    const got = rules.pointer!();
    assert.deepEqual(machine.ram, before, "reading wrote work RAM");
    const width = machine.renderer!.outWidth;
    const height = machine.renderer!.outHeight;
    const where = got
      .map((target) => {
        const inside = target.x >= 0 && target.y >= 0 && target.x < width && target.y < height;
        return `${target.kind} ${target.x},${target.y} ${inside ? "inside" : "outside"}`;
      })
      .join(" ");
    console.log("point", n, `${width}x${height}`, where);
    assert.deepEqual(got, expected(machine));
  });
  const rows = tweakRows([], rules.aid);
  assert.deepEqual(
    rows.map((row) => row.id),
    ["house.exitpointer"],
  );
  assert.equal(rows[0].label, "Exit pointer");
  assert.equal(rows[0].normal, "Off");
});
