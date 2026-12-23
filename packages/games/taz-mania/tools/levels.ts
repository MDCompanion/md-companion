// Sample the openings via the two-controller code.
// Count only cells seen in the right margin and later wholly on screen.
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { u16 } from "../../shared/bytes.ts";
import { controls } from "../bot/play.ts";
import { wideView, playCamera, cameraRange, LEVEL } from "../wideview.ts";
import { status } from "../companion/pagepanels.ts";
const rom = readFileSync(findGames().find((g) => g.known.game.id === "taz-mania")!.path);
const boot = new Genesis(rom, { sound: true, render: false });
controls(boot).start(true);
if (!boot.ram[0xcffc]) throw Error("Level select was not enabled");
const first = boot.snapshot();
console.log("pick initial final limits camera range status wide corners extra matched changed");
for (let level = 1; level <= 18; level++) {
  if (process.argv[2] && !process.argv.slice(2).includes(String(level))) continue;
  boot.restore(first);
  if (level > 1) controls(boot).choose(level);
  const m = new Genesis(rom, { sound: true, render: drawWide });
  m.restore(boot.snapshot());
  const view = wideView(m),
    renderer = wideRenderer(m)!;
  view.viewWidth = 496;
  let active = 0,
    wide = 0,
    corners = 0,
    extra = 0,
    matched = 0,
    changed = 0;
  const initial = u16(m.ram, LEVEL);
  let low = Infinity,
    high = -Infinity;
  const pending = new Map<number, number>();
  let prevY = 0,
    y = 0;
  let prior = -1;
  for (let i = 0; i < 560; i++) {
    m.setButtons(0, buttonMask(i % 50 < 6 ? "Right+B" : "Right"));
    view.beforeFrame();
    m.runFrame();
    if (status(m.ram)?.level === u16(m.ram, LEVEL)) active++;
    const x = playCamera(m);
    if (x >= 0) {
      low = Math.min(low, x);
      high = Math.max(high, x);
    }
    if (renderer.outWidth !== 496 || x < 0) {
      pending.clear();
      continue;
    }
    wide++;
    if (view.spriteSet[0] === 2) corners++;
    if (view.extraCount) extra++;
    if (x < prior || x - prior > 16) pending.clear();
    prior = x;
    // Unwrap vertical scroll. A row revisited 256 pixels lower is
    // a different part of the level even when it uses the same video address.
    const raw = m.vdp.vsram[0] & 255;
    y += ((raw - prevY + 384) & 255) - 128;
    prevY = raw;

    const near = Math.floor((x + 320) / 8) - 1;
    const far = Math.floor((x + 408) / 8) - 1;
    for (let row = Math.ceil(y / 8); row < Math.floor((y + 224) / 8); row++) {
      const key = near * 65536 + row,
        ahead = far * 65536 + row;
      if (pending.has(key)) {
        if (pending.get(key) === view.tile(0, near, row)) matched++;
        else changed++;
        pending.delete(key);
      }
      if (!pending.has(ahead)) pending.set(ahead, view.tile(0, far, row));
    }
  }
  console.log(
    level,
    initial,
    u16(m.ram, LEVEL),
    cameraRange(m).join(".."),
    high < 0 ? "off" : low + ".." + high,
    active,
    wide,
    corners,
    extra,
    matched,
    changed,
  );
}
