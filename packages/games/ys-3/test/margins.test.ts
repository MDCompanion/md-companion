// Both margins, pixel by pixel, against what the console draws when it scrolls there.
//
// Reached by buttons from a fresh game, then each walk is played twice. The first time, every cell
// the console shows inside its own opening is filed by its distance along the video chip's scroll.
// That needs none of the game's camera words, so it cannot repeat a mistake made with them. The
// second time, every margin pixel whose place the console showed at any moment of the walk is
// compared, ground over background with the people in between.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, WideRenderer } from "../../../wideview/render.ts";
import { MAIN } from "../../shared/localdata.ts";
import { s16, u16 } from "../../shared/bytes.ts";
import { game } from "../module.ts";
import { objects } from "../wideview.ts";

const HIT = "4:Right+C 4:Right+B 4:Right 4:Right+B";
const JUMP = "12:Right+C 12:Right";
const BUY = "4:B 50 4:Down 10 4:B 90 4:Down 10 4:B 110 2(4:B 60)";
const OPENING = "6(95 5:Start) 245(3:B 17)";
const HOUSE = "87:Right 2 10:Up 230 59(3:B 17) 3:B 47 10:Up 310";
const SHOP =
  `596:Right 2 10:Up 230 24:Right 72 4:Down 10 ${BUY} 24:Right 72 2(4:Down 10) ${BUY} 24:Right 72 3(4:Down 10) ${BUY} ` +
  "4:Start 40 4:B 100 2(4:Right 17 4:Down 17) 4:Right 17 4:Start 60 13:Left 6 10:Up 200";
const TO_TUNNEL = "120:Right 60(3:B 17) 250:Right 55(3:B 17) 460:Right 180 50:Right 4:B 230 724:Right";
const TUNNEL =
  `${HIT} 32:Right ${HIT} 8:Right 24:Up+Right 3(4:Right+B 4:Right) 12:Right+C 36:Right ${JUMP} ${HIT} 32:Right ` +
  `${JUMP} ${HIT} 32:Right ${HIT} 8:Right ${JUMP} ${HIT} 8:Right ${JUMP} ${HIT} 8:Right 12:Right+C 36:Right ` +
  `3(24:Up+Right 24:Right) ${JUMP} 48:Up+Right 200:Right 70`;
// Defeat the first enemy, wait out its blink, then leave its place behind in the margin.
const FIGHT = "30:Right 11(4:B 4) 80 170:Right 60:Left";
const BACK = "90:Left 200 60:Left 6(6:Left+C 24:Left 4:Left+B 6:Left)";

/** "95 5:Start 3(4:B 60)" as frames and buttons. */
function steps(script: string): [number, string][] {
  const flat = script.replace(/(\d+)\(([^()]*)\)/g, (_, n: string, group: string) => (group + " ").repeat(+n));
  return flat
    .trim()
    .split(/\s+/)
    .map((step) => {
      const [frames, keys = ""] = step.split(":");
      return [+frames, keys];
    });
}

class Probe extends WideRenderer {
  static pen(r: Probe, entry: number, x: number, y: number) {
    return r.tilePixel(entry, x, y);
  }
  static colour(r: Probe, index: number) {
    return r.rgb[index] & 0xffffff;
  }
}

for (const file of ["Ys III - Wanderers from Ys (U) [!].gen", "Ys III (USA) [T-En by Plombo v1.1] [Retranslated].md"]) {
  const path = resolve(MAIN, "genesis-roms", file);
  test("Margins after doors and returns: " + file, { skip: !existsSync(path) }, () => {
    const rom = new Uint8Array(readFileSync(path));
    const g = new Genesis(rom, { sound: true });
    const wide = new Genesis(rom, { sound: true, render: drawWide });
    const plain = new Genesis(rom, { sound: true, render: true });
    const view = game.wideView!(wide);
    view.viewWidth = 480;
    const out = wide.renderer as Probe;

    // Video memory as it stands while the picture is drawn.
    const shown = new Uint8Array(65536);
    const drawLine = out.renderLine;
    out.renderLine = (y) => {
      drawLine(y);
      if (y === 100) shown.set(wide.vdp.vram);
    };
    const play = (script: string, frame?: () => void) => {
      for (const [frames, keys] of steps(script)) {
        const mask = keys ? buttonMask(keys) : 0;
        for (const m of frame ? [wide, plain] : [g]) m.setButtons(0, mask);
        for (let i = 0; i < frames; i++) frame ? frame() : g.runFrame();
      }
    };
    const spriteList = () => {
      const list = new Set<string>();
      for (let i = 0; i < 80; i++) {
        const a = 0xb800 + i * 8;
        list.add([u16(shown, a + 6) - 160, u16(shown, a) - 160, u16(shown, a + 4)].join());
        if (!(shown[a + 3] & 127)) break;
      }
      return list;
    };

    /** Play a walk from here and compare both margins on every wide frame of one scene. */
    function walk(script: string, scene: string) {
      const start = g.snapshot();
      const ground = new Map<number, number>();
      const distance = new Map<number, number>();
      const key = (row: number, column: number) => row * 65536 + column + 32768;
      const top = scene === "town" ? 5 : 0;
      const seen = { frames: 0, left: 0, right: 0, people: 0 };
      wide.restore(start);
      play(script, () => {
        view.beforeFrame();
        wide.runFrame();
        if (view.scene !== scene) return;
        for (let row = 0; row < 16; row++)
          for (const [plane, map, word] of [
            [0xc000, ground, 0],
            [0xe000, distance, 2],
          ] as const) {
            if (word && row < top) continue;
            const from = 32 - s16(shown, 0xbc80 + row * 32 + word);
            for (let c = Math.ceil(from / 8); c * 8 + 8 <= from + 256; c++)
              map.set(key(row, c), u16(shown, plane + row * 128 + (c & 63) * 2));
          }
      });
      wide.restore(start);
      plain.restore(start);
      play(script, () => {
        view.beforeFrame();
        const people = view.scene === scene ? objects(wide) : [];
        const camera = 8 * u16(wide.ram, 0xe23a) + (u16(wide.ram, 0xd8c4) & 7);
        wide.runFrame();
        plain.runFrame();
        assert.equal(Buffer.compare(wide.ram, plain.ram), 0);
        if (view.scene !== scene) return;
        seen.frames++;
        const list = spriteList();
        for (const p of people) {
          p.x -= camera;
          if (p.x > 8 && p.x < 216 && p.y > 0 && p.y < 96) assert.ok(list.has([p.x, p.y, p.tile].join()));
        }
        for (let y = 32; y < 160; y += 3) {
          const src = plain.renderer!.pixels;
          let same = true;
          for (let x = 32; x < 288; x++) if (out.pixels[y * 480 + 80 + x] !== src[y * 320 + x]) same = false;
          assert.ok(same, "the original picture changed");
          const row = (y - 32) >> 3;
          if (row < top) continue;
          const a0 = 32 - s16(shown, 0xbc80 + row * 32);
          const b0 = 32 - s16(shown, 0xbc82 + row * 32);
          for (let x = -80; x < 336; x++) {
            if (x === 0) x = 256;
            const a = ground.get(key(row, (x + a0) >> 3));
            const b = distance.get(key(row, (x + b0) >> 3));
            if (a === undefined || b === undefined) continue;
            const pa = Probe.pen(out, a, (x + a0) & 7, y & 7);
            const pb = Probe.pen(out, b, (x + b0) & 7, y & 7);
            let sprite = 0;
            let high = 0;
            for (const p of people) {
              let dx = x - p.x;
              let dy = y - 32 - p.y;
              if (dx < 0 || dx >= p.width || dy < 0 || dy >= p.height) continue;
              if (p.tile & 0x800) dx = p.width - 1 - dx;
              if (p.tile & 0x1000) dy = p.height - 1 - dy;
              const pen = Probe.pen(out, (p.tile & 0x7ff) + (dx >> 3) * (p.height >> 3) + (dy >> 3), dx & 7, dy & 7);
              if (!pen) continue;
              sprite = pen | ((p.tile >> 9) & 48);
              high = p.tile & 0x8000;
              seen.people++;
              break;
            }
            const near = pa && pa | ((a >> 9) & 48);
            const far = pb && pb | ((b >> 9) & 48);
            const front = (high && sprite) || (a & 0x8000 && near) || (b & 0x8000 && far) || sprite || near || far || wide.vdp.reg[7] & 63;
            const got = out.pixels[y * 480 + 112 + x] & 0xffffff;
            if (got !== Probe.colour(out, front)) assert.fail(`${scene} frame ${seen.frames}: wrong margin pixel at ${x},${y}`);
            if (x < 0) seen.left++;
            else seen.right++;
          }
        }
      });
      assert.ok(seen.left > 100000 && seen.right > 100000 && seen.people > 100, JSON.stringify({ scene, ...seen }));
      return seen.frames;
    }

    // Report every fault, not only the first.
    const problems: string[] = [];
    const attempt = (name: string, check: () => void) => {
      try {
        check();
      } catch (error) {
        problems.push(name + ": " + (error as Error).message.split("\n")[0]);
      }
    };

    play(OPENING);
    const free = g.snapshot();
    attempt("first walk through town", () => walk("400:Right 150:Left", "town"));
    play(HOUSE);
    attempt("out of the house", () => walk("20 180:Left 300:Right", "town"));
    g.restore(free);
    play(SHOP);
    attempt("out of the shop", () => walk("160:Left 150:Right", "town"));
    // Closing the Start menu clears most of the scroll in the middle of the street.
    const outside = g.snapshot();
    play("100:Left 5:Start 40 5:Start 90");
    attempt("after the Start menu", () => walk("150:Left 200:Right", "town"));
    g.restore(outside);

    play(TO_TUNNEL);
    assert.equal(u16(g.ram, 0xe236), 3);
    // A defeated enemy is listed exactly when the console draws it: it blinks, then is gone.
    attempt("defeated enemies", () => {
      const blink = { drawn: 0, hidden: 0 };
      wide.restore(g.snapshot());
      plain.restore(g.snapshot());
      play(FIGHT, () => {
        view.beforeFrame();
        const down: { want: string; listed: boolean }[] = [];
        for (let a = 0xe300; view.scene === "mine" && a <= 0xe768; a += 94) {
          if ((wide.ram[a] & 0xc4) !== 0xc0) continue;
          const ram = wide.ram.slice();
          for (let b = 0xe300; b <= 0xe768; b += 94) if (b !== a) ram[b] = 0;
          const listed = objects({ ram, rom } as unknown as Genesis).length > 0;
          if (u16(ram, a + 46) > 60) assert.ok(!listed);
          ram[a] &= ~64;
          const [p] = objects({ ram, rom } as unknown as Genesis);
          if (!p) continue;
          const x = p.x - 8 * u16(ram, 0xe23a) - (u16(ram, 0xd8c4) & 7);
          if (x > 8 && x < 216 && p.y > 0 && p.y < 96) down.push({ want: [x, p.y, p.tile].join(), listed });
        }
        wide.runFrame();
        const list = spriteList();
        for (const d of down) {
          assert.equal(d.listed, list.has(d.want));
          if (d.listed) blink.drawn++;
          else blink.hidden++;
        }
      });
      assert.ok(blink.drawn > 10 && blink.hidden > 10, JSON.stringify(blink));
      walk(FIGHT, "mine");
    });
    play(TUNNEL);
    assert.equal(u16(g.ram, 0xe236), 4);
    attempt("back into the first tunnel", () => assert.ok(walk(BACK, "mine") >= 216));
    assert.deepEqual(problems, []);
  });
}
