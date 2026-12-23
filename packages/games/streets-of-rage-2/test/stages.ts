// Streets of Rage 2's wide view through Stages 1 and 2 and both bosses, played by buttons from power-on
// on one copy (skipped without its ROM): stages.test.ts plays the US copy, stages-je.test.ts the
// Japan/Europe one. Both planes must match the map in every area to its end. Then, a moment in each area where the view once dropped: the picture is wide,
// the margins hold scenery, and the console's memory is what the plain game's is.
// Spoilers: the button lists play the two stages through.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { game } from "../module.ts";
import { HUD_LINES, SCENE_ADDR, STAGE_ADDR, mapShown, romTables, wideView } from "../wideview.ts";

const WIDTH = 480;
const SIDE = (WIDTH - 320) / 2;
/** The height the counters are looked at in, with rows above and below the console's picture. */
const HEIGHT = 270;
/** Columns of the counters left of this go to the left edge. */
const SPLIT = 144;
/** Frames an area takes to put its first picture up, with the maps already changing. */
const LOADING = 20;
/** The wide picture waits 45 frames before it grows; then this many are looked at in each place. */
const GROWN = 50;
const LOOK = 30;

export interface Place {
  readonly what: string;
  /** The frame the wide machine starts at. */
  readonly from: number;
  /** Margins that hold scenery all the time: the level ends at the other one. */
  readonly sides: readonly ("left" | "right")[];
  /** Rain falls in front. The console leaves it out behind the counters; the wide picture does not. */
  readonly rain?: boolean;
}

export interface Run {
  readonly list: string;
  /** The last frame of each stage's play, before its bonus count covers the picture. */
  readonly stageEnds: readonly number[];
  readonly places: readonly Place[];
}

export function playStages(name: string, run: Run): void {
  test(`${name}: the picture stays wide through Stages 1 and 2`, async (t) => {
    const copy = findGames()
      .filter((g) => g.known.game.id === game.id)
      .flatMap((g) => g.copies ?? [])
      .find((c) => c.identity.support === "supported" && c.identity.version?.startsWith(name));
    if (!copy) return t.skip("no verified ROM of this copy found");
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const version = versionRegister(game.region?.(rom));
    const tables = romTables(rom);
    const log = JSON.parse(readFileSync(new URL(run.list, import.meta.url), "utf8")).log as [number, string][];
    const buttons = log.flatMap(([n, b]) => Array<number>(n).fill(buttonMask(b)));

    // The whole list on the plain console: every frame of play must be one the wide view accepts.
    const lead = new Genesis(rom, { sound: true, version });
    const states = new Map<number, MachineState>();
    const refused = new Map<string, number>();
    const seen = new Set<string>();
    let area = "";
    let since = 0;
    for (let f = 0; f <= run.stageEnds[1]; f++) {
      if (run.places.some((p) => p.from === f)) states.set(f, lead.snapshot());
      lead.setButtons(0, buttons[f]);
      lead.runFrame();
      const now = `${u16(lead.ram, STAGE_ADDR) / 2 + 1}.${u16(lead.ram, SCENE_ADDR) / 2}`;
      since = now === area ? since + 1 : 0;
      area = now;
      const counting = area.startsWith("1") && f > run.stageEnds[0];
      if (f < 1000 || since < LOADING || counting || f % 4) continue;
      seen.add(area);
      if (!mapShown(lead, tables)) refused.set(area, (refused.get(area) ?? 0) + 1);
    }

    await t.test("the list plays both stages to the end of their bosses", () => {
      assert.deepEqual([...seen], ["1.0", "1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "2.0", "2.1", "2.2", "2.3", "2.4", "2.5", "2.6"]);
    });
    await t.test("no area is refused", () => assert.deepEqual([...refused], []));

    for (const place of run.places)
      await t.test(place.what, () => {
        const plain = new Genesis(rom, { sound: true, version });
        const wide = new Genesis(rom, { sound: true, version, render: drawWide });
        const view = wideView(wide);
        view.viewWidth = WIDTH;
        view.viewHeight = 224;
        const r = wideRenderer(wide)!;
        plain.restore(states.get(place.from)!);
        wide.restore(states.get(place.from)!);
        for (let f = place.from; f < place.from + GROWN + LOOK; f++) {
          plain.setButtons(0, buttons[f]);
          wide.setButtons(0, buttons[f]);
          plain.runFrame();
          view.beforeFrame();
          wide.runFrame();
          assert.equal(Buffer.compare(plain.ram, wide.ram), 0, `frame ${f}: the memory is the plain game's`);
          if (f < place.from + GROWN) continue;
          assert.equal(r.outWidth, WIDTH, `frame ${f}: wide`);
          assert.ok(r.mapDrawn, `frame ${f}: margins drawn`);
          for (const side of place.sides) {
            const from = side === "left" ? 0 : WIDTH - SIDE;
            const colours = new Map<number, number>();
            for (let y = HUD_LINES; y < 224; y++)
              for (let x = from; x < from + SIDE; x++) {
                const c = r.pixels[y * WIDTH + x] & 0xffffff;
                colours.set(c, (colours.get(c) ?? 0) + 1);
              }
            const most = Math.max(...colours.values()) / ((224 - HUD_LINES) * SIDE);
            assert.ok(colours.size >= 6 && most < 0.8, `frame ${f}: the ${side} margin is scenery (${colours.size} colours, most ${most})`);
          }
        }
      });

    for (const place of run.places)
      await t.test(`${place.what}: only the counters go to the edges`, () => {
        const plain = new Genesis(rom, { sound: true, version, render: true });
        const machines = [true, false].map((edges) => {
          const wide = new Genesis(rom, { sound: true, version, render: drawWide });
          const view = wideView(wide);
          view.viewWidth = WIDTH;
          view.viewHeight = HEIGHT;
          view.panelsAtEdges = edges;
          return { wide, view, r: wideRenderer(wide)! };
        });
        const ink = counterInk(plain);
        for (const g of [plain, ...machines.map((m) => m.wide)]) g.restore(states.get(place.from)!);
        for (let f = place.from; f < place.from + GROWN + LOOK; f++) {
          plain.setButtons(0, buttons[f]);
          plain.runFrame();
          for (const { wide, view } of machines) {
            wide.setButtons(0, buttons[f]);
            view.beforeFrame();
            wide.runFrame();
          }
          if (f < place.from + GROWN) continue;
          const [edges, middle] = machines.map((m) => m.r);
          assert.ok(edges.mapDrawn && edges.outWidth === WIDTH && edges.outHeight === HEIGHT, `frame ${f}: wide`);
          let torn = 0;
          let moved = 0;
          for (let y = 0; y < edges.top + HUD_LINES; y++)
            for (let x = 0; x < WIDTH; x++) {
              const at = y * WIDTH + x;
              const column = x < SPLIT ? x : x >= WIDTH - 320 + SPLIT ? x - (WIDTH - 320) : -1;
              const shown = edges.pixels[at] & 0xffffff;
              if (y < HUD_LINES && column >= 0 && ink[y * 320 + column]) {
                if (shown !== (plain.renderer!.pixels[y * 320 + column] & 0xffffff)) torn++;
                continue;
              }
              // What the counters hid in the middle is not known from the other picture.
              const line = y - middle.top;
              const across = x - middle.left;
              if (line >= 0 && across >= 0 && across < 320 && (place.rain || ink[line * 320 + across])) continue;
              if (shown !== (middle.pixels[at] & 0xffffff)) moved++;
            }
          assert.equal(torn, 0, `frame ${f}: the counters are whole`);
          assert.equal(moved, 0, `frame ${f}: everything else is where it is with the counters in the middle`);
        }
      });
  });
}

/** 1 for each pixel of the console's top lines that the counters' own tiles (the window) fill, as each line is drawn. */
function counterInk({ vdp, renderer }: Genesis): Uint8Array {
  const ink = new Uint8Array(320 * HUD_LINES);
  const draw = renderer!.renderLine.bind(renderer);
  renderer!.renderLine = (y) => {
    draw(y);
    const names = (vdp.reg[3] & 0x3c) << 10;
    for (let x = 0; y < HUD_LINES && x < 320; x++) {
      const entry = u16(vdp.vram, names + (y >> 3) * 128 + (x >> 3) * 2);
      const row = entry & 0x1000 ? 7 - (y & 7) : y & 7;
      const column = entry & 0x0800 ? 7 - (x & 7) : x & 7;
      const pair = vdp.vram[(entry & 0x7ff) * 32 + row * 4 + (column >> 1)];
      ink[y * 320 + x] = (column & 1 ? pair & 15 : pair >> 4) ? 1 : 0;
    }
  };
  return ink;
}
