// Run with a Chromium browser path. Serve the page modules and an invented
// six-member view on loopback only. No game data or companion server is needed.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { ROOT, localPath } from "../../shared/localdata.ts";
import type { Journey } from "../journey.ts";
import { errands } from "../journey.ts";
const browser = process.argv[2];
if (!browser) throw Error("Supply a Chromium browser path");
const views: Journey = {
  on: true,
  party: { x: 117, y: 113 },
  status: { food: 1234, water: 1678, gold: 850, health: 20 },
  pin: { x: 120, y: 108 },
  bounds: { x0: 117, y0: 108, x1: 120, y1: 113 },
  cells: [117, 113, 120, 108],
  goal: "Take the tome back to Thalmus.",
  rings: 0,
  done: errands.map(() => false),
  members: Array.from({ length: 6 }, (_, i) => ({ slot: i + 1, xp: 1234 + i, health: 20, power: 765, maxHealth: 100, maxPower: 1000 })),
};
const route = "/" + randomUUID(),
  host = "127.0.0.1:8818";
const server = createServer((req, res) => {
  if (req.url !== route || req.headers.host !== host) return handleDevRequest(req, res, { source: true, root: ROOT, dir: ROOT, index: "" });
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(`<!doctype html><meta charset=utf-8><body style="margin:0"><div id="panels"></div><script type=module>
 import {measure} from "/packages/games/rings-of-power/tools/measure.ts";
 const rows=measure({kind:"views",game:"rings-of-power",title:"Rings of Power",frame:1,views:${JSON.stringify(views)}},document.querySelector("#panels"));
 document.body.replaceChildren(Object.assign(document.createElement("pre"),{textContent:JSON.stringify(rows)}));
 </script>`);
});
await new Promise<void>((resolve, reject) => server.once("error", reject).listen(8818, "127.0.0.1", resolve));
try {
  const { stdout } = await promisify(execFile)(
    browser,
    [
      "--headless",
      "--disable-background-networking",
      "--no-first-run",
      "--disable-sync",
      "--user-data-dir=" + localPath("cursor/preview", { root: ROOT, main: ROOT }),
      "--virtual-time-budget=4000",
      "--window-size=1280,960",
      "--dump-dom",
      "http://" + host + route,
    ],
    { timeout: 60000, windowsHide: true },
  );
  const result = stdout.match(/<pre>(.+)<\/pre>/)?.[1];
  assert.ok(result, "No layout measurements");
  const rows = JSON.parse(result);
  assert.equal(rows.length, 6);
  for (const row of rows) {
    console.log(JSON.stringify(row));
    assert.equal(row.overflow[0], 0);
    if (row.panel === "map") {
      assert.ok(row.canvas[0] > 0 && row.canvas[1] > 0);
      assert.equal(row.overflow[1], 0);
      assert.deepEqual(row.actions, ["pin", "clear"]);
      assert.ok(row.status);
    } else if (row.panel === "party") {
      assert.equal(row.members, 6);
      if (row.width === 1280) assert.equal(row.overflow[1], 0);
    } else assert.equal(row.rings, 11);
  }
} finally {
  server.close();
  server.closeAllConnections();
}
