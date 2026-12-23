// The title demo's two-player split screen, drawn in interlace mode 2 (cells 16 lines tall).
// Skips without the cartridge. The pinned picture has two clean halves. Then the SEGA logo and
// title in the ordinary mode, and a one-player act with the wide view's margins.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { Renderer } from "../../../machine/src/render.ts";
import { drawWide } from "../../../wideview/render.ts";
import { wideView } from "../wideview.ts";
import { findGames } from "../../library.ts";

const found = findGames().find((g) => g.known.game.id === "sonic-2");

test("the title demo's split screen is drawn, then the wide view returns in a one-player act", { skip: !found, timeout: 600000 }, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)), { render: drawWide });
  const rules = wideView(m);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  rules.panelsAtEdges = true;
  const r = m.renderer as Renderer;
  const picture = () => createHash("sha256").update(r.pixels).digest("hex").slice(0, 16);
  const run = (to: number, start = -1) => {
    for (let f = frame; f <= to; f++) {
      m.setButtons(0, f >= start && f < start + 4 ? buttonMask("Start") : 0);
      rules.beforeFrame();
      m.runFrame();
    }
    frame = to + 1;
  };
  let frame = 0;
  run(2100);
  assert.equal(m.vdp.reg[12] & 6, 6, "interlace mode 2 in the demo");
  assert.equal([r.outWidth, r.outHeight].join("x"), "320x224", "no margins in two-player");
  assert.equal(picture(), "145f711422d74bd3");
  run(3700);
  assert.equal(m.vdp.reg[12] & 6, 0, "the ordinary picture on the title");
  run(4800, 4000);
  assert.equal(rules.scene, "act");
  assert.equal([r.outWidth, r.outHeight].join("x"), "640x360", "the margins are back");
});
