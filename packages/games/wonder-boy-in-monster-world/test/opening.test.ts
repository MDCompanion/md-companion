// Wonder Boy in Monster World's opening and attract demo by buttons, on both builds: the playfield
// matches, the wide view grows, the middle of its picture is the console's and work RAM stays equal
// to a plain machine's. Skipped without the local game files.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { gameFor } from "../../index.ts";
import { movedBy } from "../builds.ts";
import { game } from "../module.ts";
import { HUD_LINES, HUD_SPLIT, type MonsterWorldWideView, farPieces, inPlay, planeMismatches, playfieldMismatches } from "../wideview.ts";
import { BOTH, missingRom } from "./roms.ts";

/** The button held on this frame, or none. Two Starts leave the title; A closes the opening text. */
function held(frame: number): number {
  if (frame >= 600 && frame < 640) return buttonMask("Start");
  if (frame >= 900 && frame < 940) return buttonMask("Start");
  if (frame >= 2000 && frame < 3600 && (frame - 2000) % 80 < 6) return buttonMask("A");
  return 0;
}

for (const [version, file] of BOTH) {
  test(`${version}: buttons reach the opening; the wide view grows there, keeps the console's middle and work RAM`, {
    skip: missingRom(version, file),
  }, () => {
    const rom = file!;
    assert.equal(game.identify(rom).support, "supported");
    const plain = new Genesis(rom, { render: drawWide, cartridge: readCartridge(rom, game.cartridge) });
    const wide = new Genesis(rom, { render: drawWide, cartridge: readCartridge(rom, game.cartridge) });
    plain.renderer!.spriteLimit = false;
    wide.renderer!.spriteLimit = false;
    const rules = game.wideView!(wide);
    rules.viewWidth = 512;
    rules.viewHeight = 360;
    let grown = 0;
    let sawTitle = false;
    for (let frame = 0; frame < 4000; frame++) {
      const mask = held(frame);
      rules.beforeFrame();
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      plain.runFrame();
      wide.runFrame();
      assert.ok(
        plain.ram.every((v, a) => v === wide.ram[a]),
        `work RAM differs at frame ${plain.frame}`,
      );
      if (frame === 399) {
        sawTitle = true;
        assert.equal(inPlay(wide), false);
        assert.equal(wide.renderer!.left, 0);
        assert.equal(wide.renderer!.right, 0);
      }
      if (frame === 999 || frame === 3999) {
        assert.equal(playfieldMismatches(wide), 0, `frame ${frame + 1}`);
        assert.equal(inPlay(wide), true, `frame ${frame + 1}`);
      }
      const r = wide.renderer!;
      if (r.left + r.right + r.top + r.bottom > 0) {
        // The text box is drawn onto plane A during a frame the view was already showing. The
        // next frame's guard turns the view off; this frame's middle is still the console's.
        if (inPlay(wide)) grown++;
        const p = plain.renderer!;
        // Below the status bar, which goes to the top corners.
        for (let y = HUD_LINES; y < 224; y += 8) {
          for (let x = 0; x < 256; x++) {
            assert.equal(
              r.pixels[(r.top + y) * r.outWidth + r.left + x],
              p.pixels[y * p.width + x],
              `middle differs at frame ${plain.frame}`,
            );
          }
        }
      }
    }
    assert.equal(sawTitle, true);
    assert.ok(grown > 50, `the wide view was on for ${grown} frames`);
    assert.equal(wide.batteryWrites, 0, "the opening stores no save byte");
    assert.equal(gameFor(rom).known.game, game);
  });

  test(`${version}: the attract demo in the first village: wide in the street and around the shop, both layers agree, middle, status bar in the corners, far sprites and work RAM`, {
    skip: missingRom(version, file),
  }, () => {
    const rom = file!;
    const moved = movedBy(rom);
    const plain = new Genesis(rom, { render: drawWide, cartridge: readCartridge(rom, game.cartridge) });
    const wide = new Genesis(rom, { render: drawWide, cartridge: readCartridge(rom, game.cartridge) });
    plain.renderer!.spriteLimit = false;
    wide.renderer!.spriteLimit = false;
    const rules = game.wideView!(wide) as MonsterWorldWideView;
    rules.viewWidth = 424;
    rules.viewHeight = 224;
    let grown = 0;
    let inShop = 0;
    let withFar = 0;
    const far = new Int16Array(96 * 4);
    // The demo pauses once (frame 2929, 3928 in the Japanese build): the window slides one row of cells a frame from 8 to 16. A message strip
    // (gold found) jumps from 8 to 11 instead. Followed here from the register before each frame.
    let rows = 8;
    let paused = false;
    let pausedFrames = 0;
    for (let frame = 0; frame < (moved ? 4300 : 3460); frame++) {
      const now = wide.vdp.reg[18] & 0x1f;
      if (now <= 8) paused = false;
      else if (now === rows + 1 && now !== 11) paused = true;
      rows = now;
      rules.beforeFrame();
      plain.runFrame();
      wide.runFrame();
      const r = wide.renderer!;
      if (r.left + r.right === 0) continue;
      grown++;
      if (wide.ram[0x9659 + moved] & 0x10) inShop++;
      // The second machine's list is the game's plus the pieces it dropped, every frame.
      const pieces = rules.built ? farPieces(rules.scratch!.ram, wide.ram, far, moved) : 0;
      assert.ok(pieces >= 0, `the lists disagree at frame ${plain.frame}`);
      if (pieces > 0) withFar++;
      if (frame % 10 === 0) {
        assert.equal(planeMismatches(wide, 1), 0, `far layer at frame ${plain.frame}`);
        assert.ok(
          plain.ram.every((v, a) => v === wide.ram[a]),
          `work RAM differs at frame ${plain.frame}`,
        );
        const p = plain.renderer!;
        for (let y = HUD_LINES; y < 224; y += 4) {
          for (let x = 0; x < 256; x++) {
            assert.equal(r.pixels[y * r.outWidth + r.left + x], p.pixels[y * p.width + x], `middle differs at frame ${plain.frame}`);
          }
        }
        // Paused, the whole window in the middle; otherwise (a message strip too) the bar in the corners.
        if (paused) {
          pausedFrames++;
          assert.ok(rules.topPanelInMiddle && rules.topPanel === rows << 3, `the pause window in the middle at frame ${plain.frame}`);
        } else assert.ok(!rules.topPanelInMiddle && rules.topPanel === HUD_LINES, `the bar in the corners at frame ${plain.frame}`);
        for (let y = 0; y < HUD_LINES; y += 4) {
          for (let x = 0; x < 256; x++) {
            const to: number = paused ? r.left + x : x < HUD_SPLIT ? x : r.outWidth - 256 + x;
            assert.equal(r.pixels[y * r.outWidth + to], p.pixels[y * p.width + x], `status bar differs at frame ${plain.frame}`);
          }
        }
      }
    }
    assert.equal(wide.ram[0x9668 + moved], 2, "area 2, the first village");
    assert.ok(grown > 1000, `the wide view was on for ${grown} frames`);
    assert.ok(inShop > 100, `inside the shop for ${inShop} of them`);
    assert.ok(withFar > 100, `far sprites in ${withFar} frames`);
    assert.ok(pausedFrames > 0, "the demo's pause was checked");
  });
}
