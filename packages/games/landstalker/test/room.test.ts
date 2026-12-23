import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { GAMES } from "../../index.ts";
import { opening } from "../bot/opening.ts";
import { wideView } from "../wideview.ts";
import { figures, pagePanels } from "../companion/pagepanels.ts";
import { roomPlan, roomView } from "../status.ts";
const found = findGames().find((g) => g.known.game.id === "landstalker");
test("the room panels wait for a player and a height cell", async () => {
  assert.equal(GAMES.find((k) => k.game.id === "landstalker")?.pagePanels, pagePanels);
  const observer = await pagePanels.observe!({} as never);
  observer.take(0, new Uint8Array(65536), []);
  assert.equal(observer.views().room, null);
});
test("the room, player and three-row window through the cave door", { skip: !found, timeout: 180000 }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  opening(rom, (m, name) => {
    const view = roomView(m.ram);
    if (name === "ruins-chest" || name === "town") {
      assert.equal(view, null);
      return;
    }
    assert.ok(view);
    const cave = name === "cave",
      door = name === "cave-door";
    assert.deepEqual(figures(view), [
      ["Health", "4 / 4"],
      ["Gold", "0"],
      ["Room", cave ? "149" : "148"],
      ["Position", cave ? "56, 29" : door ? "30, 34" : "32, 38"],
    ]);
    const plan = roomPlan(view);
    assert.ok(plan.points.some((p) => p.u === plan.player.u && p.v === plan.player.v && p.level === (cave ? 0 : 8)));
    const wide = new Genesis(rom, { render: drawWide, sound: true });
    wide.restore(m.snapshot());
    const rules = wideView(wide);
    rules.viewWidth = 400;
    rules.viewHeight = 256;
    rules.panelsAtEdges = true;
    for (let i = 0; i < 65; i++) {
      m.setButtons(0, 0);
      wide.setButtons(0, 0);
      m.runFrame();
      rules.beforeFrame();
      wide.runFrame();
    }
    assert.deepEqual(wide.ram, m.ram);
    const renderer = wide.renderer!;
    assert.equal(renderer.outWidth, 400);
    assert.equal(rules.topPanel, door ? 0 : 24);
    if (door) return;
    const plain = new Genesis(rom, { render: drawWide, sound: true });
    plain.restore(m.snapshot());
    plain.runFrame();
    rules.beforeFrame();
    wide.runFrame();
    // The strip in the top-left corner floats: its 296 x 18 frame and everything the frame encloses
    // (the sword's black meter, the letters' black) exactly as the console drew it; the black round
    // the frame (2,352 pixels outside it and the 4 corner pixels its rounded rim leaves) shows the room.
    const strip = plain.renderer!.pixels.slice(0, 24 * 320);
    const outside = new Uint8Array(24 * 320);
    const work: number[] = [];
    const reach = (i: number) => {
      if (!outside[i] && strip[i] === strip[0]) {
        outside[i] = 1;
        work.push(i);
      }
    };
    for (let x = 0; x < 320; x++) reach(x), reach(23 * 320 + x);
    for (let y = 0; y < 24; y++) reach(y * 320), reach(y * 320 + 319);
    while (work.length) {
      const i = work.pop()!;
      if (i % 320 > 0) reach(i - 1);
      if (i % 320 < 319) reach(i + 1);
      if (i >= 320) reach(i - 320);
      if (i < 23 * 320) reach(i + 320);
    }
    assert.equal(
      outside.reduce((n, v) => n + v, 0),
      2356,
    );
    let room = 0;
    for (let y = 0; y < 24; y++)
      for (let x = 0; x < 320; x++) {
        const got = renderer.pixels[y * 400 + x];
        if (!outside[y * 320 + x]) assert.equal(got, strip[y * 320 + x], `strip pixel ${x},${y}`);
        else if (got !== strip[0]) room++;
      }
    assert.ok(room > 1000, `the room shows round the frame (${room} pixels)`);
    rules.panelsAtEdges = false;
    rules.beforeFrame();
    wide.runFrame();
    plain.runFrame();
    assert.equal(rules.topPanel, 0);
    // The console's middle, line for line, down to the band from line 186 where the game turns the
    // display off: there the room's map is drawn, continuing the room above and the margin below.
    for (let y = 0; y < 186; y++)
      assert.deepEqual(
        renderer.pixels.slice((16 + y) * 400 + 40, (16 + y) * 400 + 360),
        plain.renderer!.pixels.slice(y * 320, y * 320 + 320),
      );
    const black = plain.renderer!.pixels[186 * 320];
    let band = 0;
    for (let y = 186; y < 224; y++)
      for (let x = 0; x < 400; x++) {
        assert.equal(plain.renderer!.pixels[y * 320 + Math.min(x, 319)], black, "the console's band is blank");
        if (renderer.pixels[(16 + y) * 400 + x] !== black) band++;
      }
    // On the path the hillside fills it; in the cave the room ends just below, black past it.
    assert.ok(band > (cave ? 400 : 38 * 400 * 0.5), `the room shows in the band (${band} pixels)`);
    if (cave) {
      for (let i = 0; i < 40; i++) {
        wide.setButtons(0, buttonMask("Up+Left"));
        rules.beforeFrame();
        wide.runFrame();
      }
      assert.ok(roomView(wide.ram)!.x < view.x);
      assert.equal(renderer.outWidth, 400);
    }
  });
});
