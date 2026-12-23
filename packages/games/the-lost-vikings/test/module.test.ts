import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { RightStick } from "../../../player/pad.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { decodeArtMap } from "../../shared/artmap.ts";
import { u16, u32 } from "../../shared/bytes.ts";
import { cell } from "../level.ts";
import { checkLevels } from "./levels.ts";
import { observer } from "../panels.ts";
import { keyLabel } from "../pagepanels.ts";
import { enterRoom, crossLaser } from "../bot/opening.ts";
import {
  enterPassword,
  giveSlotToBaleog,
  reachBlueLock,
  reachPasswordScreen,
  reachRedLock,
  reachYellowLock,
  restartLevel,
  returnToParty,
  takeBlueKey,
  takeRedKey,
  takeYellowKey,
  trashSelectedSlot,
  useKey,
} from "../bot/keys.ts";
import { game } from "../module.ts";

const copies = findGames().find((g) => g.known.game.id === game.id)?.copies;
for (const version of ["US (dump)", "Europe (dump)"]) {
  const copy = copies?.find((c) => c.identity.version === version && c.identity.support === "supported");
  test(`The Lost Vikings, ${version}: right-stick flicks cycle the active portrait in both directions`, { skip: !copy }, () => {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy!.path)));
    const machine = new Genesis(rom, { sound: true, sixButton: game.sixButton, version: versionRegister(game.region?.(rom)) });
    enterRoom(machine);
    const stick = new RightStick();
    const active = () => machine.ram[0x839f];
    assert.equal(active(), 0);
    for (const [x, expected] of [
      [1, 2],
      [1, 4],
      [1, 0],
      [-1, 4],
    ]) {
      const pad = { index: 0, axes: [0, 0, x, 0] };
      const mask = stick.flick(pad, game.rightStick);
      assert.equal(mask, buttonMask(x > 0 ? "Z" : "X"));
      machine.setButtons(0, mask);
      machine.runFrame();
      machine.runFrame();
      pad.axes[2] = 0;
      machine.setButtons(0, stick.flick(pad, game.rightStick));
      // Allow the camera to finish panning between Vikings before the next press.
      for (let i = 0; i < 118; i++) machine.runFrame();
      assert.equal(active(), expected);
    }
  });
  test(`The Lost Vikings, ${version}: map art, card presses, health and inventory`, { skip: !copy }, async () => {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy!.path)));
    const m = new Genesis(rom, { sound: true, sixButton: game.sixButton, version: versionRegister(game.region?.(rom)) });
    enterRoom(m);
    const start = m.snapshot();
    checkLevels(rom, version === "Europe (dump)", m.ram);
    let picture: Uint8Array = new Uint8Array();
    const reader = observer({
      get: async () => picture,
      set: async (_key, data) => {
        picture = data;
      },
      keys: async () => [],
    });
    const watch = game.watch!(m, {
      push(kind, fields, data = []) {
        reader.take(m.frame, null, [{ frame: m.frame, kind, fields, data: Uint8Array.from(data) }]);
      },
    });
    const step = (frames: number, buttons = "") => {
      const mask = buttonMask(buttons);
      for (let i = 0; i < frames; i++) {
        m.setButtons(0, mask | reader.pad!(m.ram, { buttons: mask, any: !!mask }));
        m.runFrame();
        watch.afterFrame();
      }
      reader.take(m.frame, m.ram, []);
    };
    step(40);
    await Promise.resolve();
    const v = reader.views();
    assert.equal(v.stored, true);
    assert.deepEqual(
      v.party.map((p) => [p.x, p.y, p.health]),
      [
        [32, 418, 6],
        [432, 162, 6],
        [32, 98, 6],
      ],
    );
    assert.deepEqual(v.markers, [{ kind: "Exit", x: 368, y: 248 }]);
    const art = decodeArtMap(picture)!;
    assert.equal(art.key, v.key);
    assert.deepEqual([art.width, art.height], [480, 480]);
    // The bottom of the starting room wraps in the 32-row Plane A name table.
    for (let y = 44; y < 60; y++)
      for (let x = 0; x < 40; x++) {
        assert.equal(cell(rom, m.ram, 0, x, y), u16(m.vdp.vram, 0xc000 + (y % 32) * 128 + x * 2));
      }
    reader.act!(1);
    step(120);
    assert.equal(reader.views().party[1].active, true);
    reader.act!(0);
    step(120);
    assert.equal(reader.views().party[0].active, true);
    m.restore(start);
    watch.reset();
    crossLaser(step);
    const picked = reader.views();
    assert.deepEqual(picked.party[0].items, [2, 0, 0, 0]);
    assert.ok(picked.icons[0]);
    // The game's inventory routine uploads 128 bytes from its item table per slot.
    const itemArt = u32(m.ram, 0x8114) + 128 * picked.party[0].items[0];
    const slot = (u16(m.vdp.vram, 0xd114) & 2047) * 32;
    assert.deepEqual(m.vdp.vram.slice(slot, slot + 128), rom.slice(itemArt, itemArt + 128));
    assert.equal(picked.icons.filter(Boolean).length, 1);
    assert.equal(picked.party[0].health, 6);
    assert.ok(picked.party[0].x > 144);
    m.restore(start);
    watch.reset();
    step(60, "Right");
    assert.deepEqual(
      reader.views().party.map((p) => p.health),
      [0, 6, 6],
    );
  });
  test(`The Lost Vikings, ${version}: carried key labels follow pickup, give, lock use, trash, loss, restart and state load`, {
    skip: !copy,
  }, () => {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy!.path)));
    const m = new Genesis(rom, { sound: true, sixButton: game.sixButton, version: versionRegister(game.region?.(rom)) });
    const pwScreen = reachPasswordScreen(m);
    const reader = observer({ get: async () => null, set: async () => {}, keys: async () => [] });
    const watch = game.watch!(m, {
      push(kind, fields, data = []) {
        reader.take(m.frame, null, [{ frame: m.frame, kind, fields, data: Uint8Array.from(data) }]);
      },
    });
    const step = (frames: number, buttons = "") => {
      const mask = buttonMask(buttons);
      for (let i = 0; i < frames; i++) {
        m.setButtons(0, mask);
        m.runFrame();
        watch.afterFrame();
      }
      reader.take(m.frame, m.ram, []);
    };
    const labels = (viking: number) => reader.views().party[viking].items.map(keyLabel);

    // Non-key items and empty slots receive no label.
    assert.equal(keyLabel(0), null);
    assert.equal(keyLabel(2), null);
    assert.equal(keyLabel(5), null);

    // LLM0: Red key (6) and Yellow key (8) pickup, lock unlocks, give, trash, loss, restart and state load.
    const settle = version === "Europe (dump)" ? 3 : 1;
    enterPassword(m, pwScreen, "LLM0");
    watch.reset();
    step(settle);
    const startLlm0 = m.snapshot();
    assert.deepEqual(labels(0), [null, null, null, null]);

    takeRedKey(step);
    const withRed = m.snapshot();
    assert.deepEqual(reader.views().party[0].items, [6, 0, 0, 0]);
    assert.deepEqual(labels(0), ["Red key", null, null, null]);
    const redArt = u32(m.ram, 0x8114) + 128 * 6;
    const erikSlot0 = (u16(m.vdp.vram, 0xd114) & 2047) * 32;
    assert.deepEqual(m.vdp.vram.slice(erikSlot0, erikSlot0 + 128), rom.slice(redArt, redArt + 128));

    takeYellowKey(step);
    assert.deepEqual(reader.views().party[0].items, [6, 8, 0, 0]);
    assert.deepEqual(labels(0), ["Red key", "Yellow key", null, null]);

    reachRedLock(step);
    useKey(step);
    assert.deepEqual(reader.views().party[0].items, [0, 8, 0, 0]);
    assert.deepEqual(labels(0), [null, "Yellow key", null, null]);

    reachYellowLock(step);
    useKey(step);
    assert.deepEqual(reader.views().party[0].items, [0, 0, 0, 0]);
    assert.deepEqual(labels(0), [null, null, null, null]);

    // Give red key from Erik to Baleog.
    m.restore(withRed);
    watch.reset();
    step(10);
    returnToParty(step);
    giveSlotToBaleog(step);
    assert.deepEqual(labels(0), [null, null, null, null]);
    assert.deepEqual(labels(1), ["Red key", null, null, null]);

    // Throw red key in the trash can.
    m.restore(withRed);
    watch.reset();
    step(10);
    trashSelectedSlot(step);
    assert.deepEqual(labels(0), [null, null, null, null]);

    // Lose the carrying Viking in the water pool.
    m.restore(withRed);
    watch.reset();
    step(10);
    step(40, "Left");
    step(20);
    assert.equal(reader.views().party[0].health, 0);
    assert.deepEqual(labels(0), [null, null, null, null]);

    // Restart the level through Give Up.
    m.restore(withRed);
    watch.reset();
    step(10);
    restartLevel(m, step);
    assert.deepEqual(labels(0), [null, null, null, null]);

    // Load saved states without and with the red key.
    m.restore(startLlm0);
    watch.reset();
    step(10);
    assert.deepEqual(labels(0), [null, null, null, null]);
    m.restore(withRed);
    watch.reset();
    step(10);
    assert.deepEqual(labels(0), ["Red key", null, null, null]);

    // FL0T: Blue key (7) pickup and blue lock unlock.
    enterPassword(m, pwScreen, "FL0T");
    watch.reset();
    step(settle);
    takeBlueKey(step);
    assert.deepEqual(reader.views().party[2].items, [7, 0, 0, 0]);
    assert.deepEqual(labels(2), ["Blue key", null, null, null]);
    const blueArt = u32(m.ram, 0x8114) + 128 * 7;
    const olafSlot0 = (u16(m.vdp.vram, 0xd114 + 2 * 18) & 2047) * 32;
    assert.deepEqual(m.vdp.vram.slice(olafSlot0, olafSlot0 + 128), rom.slice(blueArt, blueArt + 128));

    reachBlueLock(step);
    useKey(step);
    assert.deepEqual(reader.views().party[2].items, [0, 0, 0, 0]);
    assert.deepEqual(labels(2), [null, null, null, null]);
  });
}
