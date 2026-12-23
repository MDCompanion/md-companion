// The Duo preview's sums and its script for the frames.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { IncomingMessage, ServerResponse } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DUO_BOTTOM,
  DUO_DPR_DEFAULT,
  DUO_TOP,
  MONITOR_PPI_DEFAULT,
  PREVIEW_GLOBAL,
  PREVIEW_KEYS,
  frameScale,
  frameShim,
  gameAddress,
  monitorWidth,
  noteLine,
  panelAddress,
  readSettings,
  viewport,
  withShim,
  writeSettings,
} from "../duopreview.ts";
import { handleDevRequest } from "../cli/serve.ts";

test("each screen's CSS viewport is its pixels over the web view's ratio", () => {
  assert.deepEqual(viewport(DUO_TOP, 2.5), { width: 768, height: 432 });
  assert.deepEqual(viewport(DUO_BOTTOM, 2), { width: 640, height: 480 });
});

test("Pixel puts one monitor pixel on each Duo pixel, whatever the Windows scaling", () => {
  for (const pc of [1, 1.25, 1.5]) {
    for (const [screen, dpr] of [
      [DUO_TOP, 2.5],
      [DUO_BOTTOM, 2.25],
    ] as const) {
      const k = frameScale("pixel", screen, dpr, pc, 138);
      // CSS width on the PC times the PC's ratio is monitor pixels.
      assert.ok(Math.abs(viewport(screen, dpr).width * k * pc - screen.width) < 1e-9);
    }
  }
});

test("Real size makes each screen as wide as its glass on the monitor", () => {
  for (const pc of [1, 1.5]) {
    for (const ppi of [138, 110]) {
      for (const [screen, dpr] of [
        [DUO_TOP, 2.5],
        [DUO_BOTTOM, 2.25],
      ] as const) {
        const monitorPx = viewport(screen, dpr).width * frameScale("real", screen, dpr, pc, ppi) * pc;
        assert.ok(Math.abs(monitorPx / ppi - screen.width / screen.ppi) < 1e-9);
        assert.ok(Math.abs(monitorPx - monitorWidth("real", screen, ppi)) < 1e-9);
      }
    }
  }
  // 1920 / 401 = 4.79 in and 1280 / 356 = 3.60 in; 16:9 and 4:3 give the 5.5 and 4.5 in diagonals.
  const diag = (s: typeof DUO_TOP) => Math.hypot(s.width, s.height) / s.ppi;
  assert.ok(Math.abs(diag(DUO_TOP) - 5.5) < 0.01);
  assert.ok(Math.abs(diag(DUO_BOTTOM) - 4.5) < 0.01);
  assert.equal(Math.round(monitorWidth("real", DUO_TOP, 138)), 661);
  assert.equal(Math.round(monitorWidth("real", DUO_BOTTOM, 138)), 496);
});

test("the choices are kept, and nonsense falls back to the defaults", () => {
  const kept = new Map<string, string>();
  assert.deepEqual(
    readSettings((k) => kept.get(k) ?? null),
    { mode: "pixel", monitorPpi: MONITOR_PPI_DEFAULT, topDpr: DUO_DPR_DEFAULT.top, bottomDpr: DUO_DPR_DEFAULT.bottom },
  );
  writeSettings({ mode: "real", monitorPpi: 109, topDpr: 3, bottomDpr: 2 }, (k, v) => kept.set(k, v));
  assert.deepEqual(
    readSettings((k) => kept.get(k) ?? null),
    { mode: "real", monitorPpi: 109, topDpr: 3, bottomDpr: 2 },
  );
  const bad: Record<string, string> = {
    [PREVIEW_KEYS.mode]: "huge",
    [PREVIEW_KEYS.monitorPpi]: "",
    [PREVIEW_KEYS.topDpr]: "0",
    [PREVIEW_KEYS.bottomDpr]: "abc",
  };
  assert.deepEqual(
    readSettings((k) => bad[k] ?? null),
    { mode: "pixel", monitorPpi: 138, topDpr: 2.5, bottomDpr: 2.25 },
  );
});

test("the frames' addresses are the app's own", () => {
  // As DisplayRule.address builds it for 1280x960 at 356 ppi (xdpi and ydpi 356).
  assert.equal(panelAddress(), "/?panel=1&size=1280x960&mm=14.02");
  assert.equal(gameAddress("?play=phantasy-star-4"), "/?play=phantasy-star-4");
  assert.equal(gameAddress(""), "/");
  assert.equal(gameAddress("?play=../x"), "/");
});

test("the note says the mode and the scale", () => {
  const s = { mode: "real" as const, monitorPpi: 138, topDpr: 2.5, bottomDpr: 2.25 };
  assert.match(
    noteLine(s, 1.5),
    /^Real size at 138 ppi: top 4\.79 in across \(661 monitor pixels\), bottom 3\.60 in \(496\); Windows scaling 150%/,
  );
  assert.match(noteLine({ ...s, mode: "pixel" }, 1), /^Pixel: one monitor pixel per Duo pixel.*Windows scaling 100%/);
});

/** Runs the frame script against a stand-in window; returns what the page would then see. */
function runShim(parent: unknown, search: string) {
  class PointerEventStandIn {
    private readonly t: string;
    constructor(t: string) {
      this.t = t;
    }
    get pointerType() {
      return this.t;
    }
  }
  class NavigatorStandIn {
    get maxTouchPoints() {
      return 0;
    }
  }
  const attrs: Record<string, string> = {};
  const win: Record<string, unknown> = { devicePixelRatio: 1, matchMedia: (q: string) => ({ media: q }) };
  win.parent = parent === "self" ? win : parent;
  const doc = { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) } };
  new Function("window", "location", "document", "Navigator", "PointerEvent", frameShim())(
    win,
    { search },
    doc,
    NavigatorStandIn,
    PointerEventStandIn,
  );
  return {
    dpr: win.devicePixelRatio,
    touches: new NavigatorStandIn().maxTouchPoints,
    mouse: new PointerEventStandIn("mouse").pointerType,
    pen: new PointerEventStandIn("pen").pointerType,
    coarse: (win.matchMedia as (q: string) => { media: string })("(pointer: coarse)").media,
    fine: (win.matchMedia as (q: string) => { media: string })("(hover: hover) and (pointer: fine)").media,
    attrs,
  };
}

test("the frame script does nothing outside the preview", () => {
  const alone = runShim("self", "");
  assert.equal(alone.dpr, 1);
  assert.equal(alone.touches, 0);
  assert.equal(alone.mouse, "mouse");
  assert.deepEqual(alone.attrs, {});
  assert.equal(runShim({}, "").dpr, 1, "a parent that is not the preview");
});

test("inside the preview, a frame is the Duo's: its ratio, a touch screen, and the handheld defaults for the game", () => {
  const parent = { [PREVIEW_GLOBAL]: { topDpr: 2.5, bottomDpr: 2.25 } };
  const game = runShim(parent, "?play=starflight");
  assert.equal(game.dpr, 2.5);
  assert.equal(game.touches, 5);
  assert.equal(game.mouse, "touch");
  assert.equal(game.pen, "pen");
  assert.equal(game.coarse, "(min-width: 0px)");
  assert.equal(game.fine, "(min-width: 1000000px) and (min-width: 1000000px)");
  assert.equal(game.attrs["data-defaults"], "handheld");
  const panel = runShim(parent, "?panel=1&size=1280x960&mm=14.02");
  assert.equal(panel.dpr, 2.25);
  assert.deepEqual(panel.attrs, {});
});

test("the script goes first in the page's head", () => {
  const html = withShim('<!doctype html><html><head>\n<meta charset="utf-8"><script type="module" src="/x.ts"></script></head></html>');
  assert.ok(html.indexOf("<script>(function") < html.indexOf('<meta charset="utf-8">'));
});

/** One request straight to the handler, with no port: a stand-in request and response. */
function ask(path: string, served: Parameters<typeof handleDevRequest>[2]): { status: number; body: string } {
  const req = { url: path, headers: { host: "127.0.0.1:8814" }, socket: { localPort: 8814 } } as unknown as IncomingMessage;
  const out = { status: 0, body: "" };
  const res = {
    headersSent: false,
    writeHead(this: { headersSent: boolean }, status: number) {
      out.status = status;
      this.headersSent = true;
      return this;
    },
    end(body?: string | Buffer) {
      out.body = body === undefined ? "" : String(body);
      return this;
    },
  } as unknown as ServerResponse;
  handleDevRequest(req, res, served);
  return out;
}

test("the source server hands out /duo and puts the script in the app's page", () => {
  const root = mkdtempSync(join(tmpdir(), "sfc-duo-"));
  const index = join(root, "index.html");
  writeFileSync(index, "<!doctype html><html><head><title>t</title></head><body></body></html>");
  const duo = ask("/duo?play=starflight", { source: true, root, dir: root, index });
  assert.equal(duo.status, 200);
  assert.match(duo.body, /<title>Duo preview<\/title>/);
  assert.match(duo.body, /mountDuoPreview/);
  const page = ask("/?panel=1&size=1280x960", { source: true, root, dir: root, index });
  assert.equal(page.status, 200);
  assert.ok(page.body.includes(PREVIEW_GLOBAL), "the frame script is in the page");
  const built = ask("/", { source: false, root, dir: root, index });
  assert.ok(!built.body.includes(PREVIEW_GLOBAL), "a built folder is served as it is");
});
