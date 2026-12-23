// Doors, beams, food, switches and creatures beside the console's picture, against the game's own drawing
// of them, while the Vikings walk, climb and ride. By buttons from power-on.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { type Buttons, firstLevels, liftRide } from "../bot/firstlevels.ts";
import { enterRoom } from "../bot/opening.ts";
import { game } from "../module.ts";
import { MarginCheck, listOnly } from "./margins.ts";
import { enterPassword, reachPasswordScreen } from "./passwords.ts";

const copies = findGames().find((g) => g.known.game.id === game.id)?.copies;
for (const version of ["US (dump)", "Europe (dump)"]) {
  const copy = copies?.find((c) => c.identity.version === version && c.identity.support === "supported");
  const start = (corners: boolean) => {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy!.path)));
    const options = { sound: true, sixButton: true, version: versionRegister(game.region?.(rom)) };
    const plain = new Genesis(rom, options);
    const wide = new Genesis(rom, { ...options, render: drawWide });
    listOnly(wide);
    const view = game.wideView!(wide);
    view.viewWidth = 480;
    view.viewHeight = 320;
    view.panelsAtEdges = corners;
    const check = new MarginCheck(wide);
    const play = (list: Buttons) => {
      for (const [frames, buttons] of list) {
        plain.setButtons(0, buttonMask(buttons));
        wide.setButtons(0, buttonMask(buttons));
        for (let i = 0; i < frames; i++) {
          plain.runFrame();
          check.runFrame(view);
          assert.ok(Buffer.compare(plain.ram, wide.ram) === 0, `work RAM at frame ${plain.frame}`);
        }
      }
    };
    return { plain, wide, check, view, play };
  };

  test(`The Lost Vikings, ${version}: nothing missing or twice in the margins, walking and climbing`, { skip: !copy }, () => {
    const { plain, wide, check, play } = start(true);
    enterRoom(plain);
    wide.restore(plain.snapshot());
    play(firstLevels(version !== "US (dump)"));
    assert.ok(check.allWays, "the camera moves left, right, up and down");
    assert.deepEqual(check.faults, []);
    assert.equal(check.doubled.size, 0);
    assert.ok(check.pieces > 5000, `${check.pieces} pieces compared`);
    // The striped doors, the two beams over the ladder of level 2, food, the hint button and the switch.
    for (const [type, name] of [
      [0x4f, "striped door"],
      [0x47, "electric beam"],
      [0x1d, "food"],
      [0x1f, "hint button"],
      [0x17, "switch"],
    ] as const) {
      assert.ok(check.woken.get(type), `${name} compared`);
    }
    assert.ok(check.removed.size, "food already eaten looked for");
  });

  test(`The Lost Vikings, ${version}: nothing missing or twice in the margins, riding a lift`, { skip: !copy }, () => {
    const { plain, wide, check, play } = start(false);
    enterPassword(plain, reachPasswordScreen(plain), "TLPT");
    wide.restore(plain.snapshot());
    const top = u16(plain.ram, 0x9246);
    play(liftRide.slice(0, 4));
    assert.ok(u16(plain.ram, 0x9246) > top + 200, "the lift took him down");
    play(liftRide.slice(4));
    assert.equal(u16(plain.ram, 0x9246), top, "and up again");
    assert.ok(check.allWays, "the camera moves left, right, up and down");
    assert.deepEqual(check.faults, []);
    assert.equal(check.doubled.size, 0);
    assert.ok(check.woken.size >= 3, `${check.woken.size} kinds of object compared`);
  });

  test(`The Lost Vikings, ${version}: a loaded state shows the margins as the running game does`, { skip: !copy }, () => {
    const { plain, wide, check, view } = start(true);
    enterRoom(plain);
    wide.restore(plain.snapshot());
    // Place, size, colours and the picture itself: the module numbers its own tiles in the order it meets them.
    const margins = (m: Genesis) => {
      const map = wideRenderer(m)!.map!;
      const extra = map.extraEntry!;
      let all = "";
      for (let e = 0; e < map.extraCount! * 4; e += 4) {
        const own = (extra[e + 2] & 0x100) !== 0;
        const tile = extra[e + 3] & 0x7ff;
        const cells = (((extra[e + 2] >> 2) & 3) + 1) * ((extra[e + 2] & 3) + 1);
        const picture = own ? Buffer.from(map.mapTiles!.subarray(tile * 32, (tile + cells) * 32)).toString("base64") : tile;
        all += `${extra[e]},${extra[e + 1]},${extra[e + 2]},${(extra[e + 3] & 0xffff) >> 11},${picture} `;
      }
      return all;
    };
    // Loads every 150 frames, among them just after the alien is killed, food is eaten and the camera moves on.
    const loaded: { m: Genesis; view: typeof view; age: number }[] = [];
    let compared = 0;
    let frame = 0;
    for (const [frames, buttons] of firstLevels(version !== "US (dump)")) {
      wide.setButtons(0, buttonMask(buttons));
      for (let i = 0; i < frames; i++, frame++) {
        if (frame % 150 === 0) {
          const other = start(true);
          other.wide.restore(wide.snapshot());
          loaded.push({ m: other.wide, view: other.view, age: 0 });
        }
        check.runFrame(view);
        for (const one of loaded) {
          one.m.setButtons(0, buttonMask(buttons));
          one.view.beforeFrame();
          one.m.runFrame();
          // The first step after a load settles which sprite list is on the screen.
          if (one.age++ < 4) continue;
          assert.equal(margins(one.m), margins(wide), `frame ${frame}, ${one.age} frames after a load`);
          compared++;
        }
        if (loaded[0]?.age === 60) loaded.shift();
      }
    }
    assert.ok(compared > 1000, `${compared} frames compared`);
    assert.deepEqual(check.faults, []);
    assert.ok(check.removed.size, "something killed or eaten looked for");
  });
}
