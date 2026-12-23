import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { fakeCanvas } from "../../shared/test/fakecanvas.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { observer, watch, type SeenMap } from "../map.ts";
import { wideView } from "../wideview.ts";
import { box } from "../bot/play.ts";

const file = findGames().find((g) => g.known.game.id === "x-men-2" && g.identity.support === "supported")?.path;
function count(map: SeenMap) {
  return map.rows.join("").replaceAll(" ", "").length;
}

test("Siberia: only the console window fills the map, and pieces enter with the predicted art", { skip: !file, timeout: 90000 }, (t) => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(file!)));
  const m = new Genesis(rom, { sound: true, render: drawWide });
  const view = wideView(m);
  view.viewWidth = 560;
  view.viewHeight = 280;
  const panels = observer();
  const tracker = watch(m, {
    push(kind, fields, data) {
      panels.take(m.frame, null, [{ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) }]);
    },
  });
  for (let i = 0; i < 200; i++) m.runFrame();
  function observe() {
    tracker.afterFrame();
    panels.take(m.frame, m.ram, []);
    return panels.views().map!;
  }
  const start = observe();
  assert.equal(start.stage, "Siberia");
  assert.equal(count(start), 40 * 28);
  assert.equal(start.x, (box(m.ram).left + box(m.ram).right) / 16);
  const predicted = new Map<string, Uint8Array>();
  const matched = new Set<string>();
  const { vram, reg } = m.vdp;
  function tiles(size: number, attr: number) {
    const from = (attr & 2047) * 32;
    return vram.slice(from, from + ((size & 3) + 1) * ((size >> 2) + 1) * 32);
  }
  // The opening stretch of route step 2, attacking for two frames in 32.
  for (let f = 0; f < 430; f++) {
    m.setButtons(0, buttonMask(f % 32 < 2 ? "Right+B" : "Right"));
    view.beforeFrame();
    m.runFrame();
    observe();
    if (!wideRenderer(m)!.mapDrawn) continue;
    const key = (x: number, y: number, size: number, attr: number) => [x + view.originX[1], y + view.originY[1], size, attr & 65535].join();
    for (let k = 0; k < view.extraCount * 4; k += 4) {
      const [x, y, size, attr] = view.extraEntry.subarray(k, k + 4);
      assert.ok(x >= 320 || x + ((size >> 2) + 1) * 8 <= 0);
      if (x >= 320 && x < 440) predicted.set(key(x, y, size, attr), tiles(size, attr));
    }
    const table = (reg[5] & 126) << 9;
    let index = 0;
    for (let i = 0; i < 80; i++) {
      const p = table + index * 8;
      const x = (u16(vram, p + 6) & 511) - 128;
      const y = (u16(vram, p) & 511) - 128;
      const size = vram[p + 2],
        attr = u16(vram, p + 4);
      const id = key(x, y, size, attr);
      const expected = predicted.get(id);
      if (x >= 0 && x < 320 && y >= 0 && y < 224 && expected) {
        assert.deepEqual(tiles(size, attr), expected, id);
        if (expected.some(Boolean)) matched.add(id);
      }
      index = vram[p + 3] & 127;
      if (!index) break;
    }
  }
  t.diagnostic(matched.size + " distinct pieces checked against the chip");
  assert.ok(matched.size > 0, "a piece in the right margin must enter the console picture");
  const end = panels.views().map!;
  assert.ok(end.left > start.left);
  assert.ok(count(end) > count(start));
  assert.equal(end.rows[start.top].slice(0, 10), start.rows[start.top].slice(0, 10));
  // Paint the same view the second screen receives, without opening a browser.
  const canvases = [fakeCanvas(), fakeCanvas()];
  let index = 0;
  const g = globalThis as { document?: unknown };
  const before = g.document;
  t.after(() => {
    g.document = before;
  });
  class Element {
    children: Element[] = [];
    className = "";
    textContent = "";
    dataset = {};
    append(...children: Element[]) {
      this.children.push(...children);
    }
    replaceChildren(...children: Element[]) {
      this.children = children;
    }
    contains(child: Element) {
      return this.children.includes(child);
    }
  }
  g.document = { createElement: (tag: string) => (tag === "canvas" ? canvases[index++].canvas : new Element()) };
  const surface = Object.assign(new Element(), {
    closest: () => null,
    querySelectorAll: () => [],
  });
  const root = surface as unknown as HTMLElement;
  const mapPanel = pagePanels.panels.find((p) => p.id === "map")!;
  mapPanel.draw(root, panels.views(), { width: 400, height: 300, mm: 4 });
  const [display, art] = canvases;
  assert.equal(display.canvas.width, 400);
  assert.equal(display.canvas.height, 228);
  assert.ok(art.calls.some((c) => c.name === "putImageData"));
  assert.ok(display.calls.some((c) => c.name === "drawImage"));
  assert.ok(display.calls.some((c) => c.name === "arc"));
  assert.ok(display.calls.some((c) => c.name === "strokeRect"));
  const viewNow = panels.views();
  const stats = surface.children[1];
  assert.equal(stats.children[0].children[0].textContent, `Health ${viewNow.status.health}/9`);
  assert.equal(stats.children[0].children[1].children.filter((cell) => cell.className === "on").length, viewNow.status.health);
  // A different character in the same map keeps its canvas and shows only its own current figures.
  const size = { width: 400, height: 300, mm: 4 };
  mapPanel.draw(root, { ...viewNow, status: { ...viewNow.status, character: "Cyclops", health: 2, meter: 16 } }, size);
  assert.equal(surface.children[1], stats);
  assert.equal(stats.children[0].children[0].textContent, "Health 2/9");
  assert.equal(stats.children[1].children[0].textContent, "Power 50%");
  assert.equal(stats.children[1].children[1].children.filter((cell) => cell.className === "on").length, 4);
  mapPanel.draw(root, { ...viewNow, status: { ...viewNow.status, character: "Wolverine", health: 7, meter: -1 } }, size);
  assert.equal(stats.children[0].children[0].textContent, "Health 7/9");
  assert.equal(stats.children.length, 1);
  assert.equal(surface.children[2], display.canvas);
  tracker.reset();
  assert.equal(panels.views().map, null);
  mapPanel.draw(root, panels.views(), size);
  assert.equal(surface.children.length, 1);
  assert.equal(surface.children[0].className, "xm-empty");
  assert.ok(count(observe()) < count(end));
});
