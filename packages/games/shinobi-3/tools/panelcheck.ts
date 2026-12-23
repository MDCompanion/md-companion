// Supply a Chromium executable and a directory made by positions.ts.
import { execFile } from "node:child_process";
import { once } from "node:events";
import { readFileSync, mkdtempSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { promisify } from "node:util";
import assert from "node:assert/strict";
import { Genesis } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { findGames } from "../../library.ts";

import { open } from "../companion/pagepanels.ts";
import { game } from "../module.ts";

const [exe, states] = process.argv.slice(2);
const rom = readFileSync(findGames().find((g) => g.known.game.id === game.id)!.path);
const messages = ["forest", "watery-cave", "samurai", "round-four-demo"].map((name) => {
  const m = new Genesis(rom, { sound: true });
  m.restore(decodeState(readFileSync(join(states, name + ".state"))) as ReturnType<typeof m.snapshot>);
  const logic = open();
  const watch = game.watch!(m, {
    push(kind, fields, data) {
      logic.event!({ kind, fields, frame: m.frame, data: Uint8Array.from(data ?? []) });
    },
  });
  for (let i = 0; i < 60; i++) {
    m.runFrame();
    watch.afterFrame();
    logic.observe(m.ram, m.frame);
  }
  const views = logic.observe(m.ram, m.frame);
  assert.ok(views.stats && views.gameStyle && views.camera && views.trail.length, name);
  return { kind: "views", title: game.title, game: game.id, frame: m.frame, views };
});
const page = `<!doctype html><meta charset=utf-8><body><main></main><script type="module">
import {measure} from "/packages/games/shinobi-3/tools/measure.ts"
const rows=[]
for(const msg of ${JSON.stringify(messages)}) rows.push(...await measure(msg,document.querySelector("main")))
document.body.textContent="RESULT"+JSON.stringify(rows)+"END"
</script>`;
const dir = join(process.cwd(), "local", "panelcheck");
mkdirSync(dir, { recursive: true });
const server = createServer((req, res) => {
  if (req.headers.host !== "127.0.0.1:8817") {
    res.writeHead(403).end();
    return;
  }
  if (req.url === "/measure") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(page);
  } else
    handleDevRequest(req, res, {
      source: true,
      root: process.cwd(),
      dir: "",
      index: join(process.cwd(), "packages/standalone/index.html"),
    });
});
server.listen(8817, "127.0.0.1");
await once(server, "listening");
try {
  const { stdout } = await promisify(execFile)(
    exe,
    [
      "--headless",
      "--no-first-run",
      "--user-data-dir=" + mkdtempSync(join(dir, "shinobi-")),
      "--virtual-time-budget=10000",
      "--dump-dom",
      "http://127.0.0.1:8817/measure",
    ],
    { windowsHide: true, timeout: 90000, maxBuffer: 4000000 },
  );
  const rows = JSON.parse(stdout.match(/RESULT(\[.*\])END/)?.[1] ?? "[]");
  assert.equal(rows.length, 32);
  for (const row of rows) {
    if (row.width === 1280) assert.deepEqual(row.overflow, [], JSON.stringify(row));
    if (row.setting === "game") assert.equal(row.scale, "4,5", JSON.stringify(row));
    else assert.ok(!row.scale);
  }
  console.log(rows.length, "panel measurements, both themes, Sizes 4 and 5, no overflow at 1280 x 960");
} finally {
  server.close();
  server.closeAllConnections();
}
