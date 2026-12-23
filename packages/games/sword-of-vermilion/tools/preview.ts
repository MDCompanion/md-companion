// node packages/games/sword-of-vermilion/tools/preview.ts [path to Chromium]
// Writes this game's style guide and, given a path to Chromium, measures real panel draws at two
// widths. The loopback preview carries panel views only, never a ROM or a saved state.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { dirname } from "node:path";
import { captureLook, guidePage } from "../../../../tools/dev/styleguide.ts";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath, ROOT } from "../../shared/localdata.ts";
import { game } from "../module.ts";
import { STYLE_GUIDE } from "../companion/styleguide.ts";
import { openCompanion } from "../companion.ts";

const found = findGames().find((f) => f.known.game === game);
if (!found) throw Error("Missing cartridge");
const rom = cartridgeImage(new Uint8Array(readFileSync(found.path)));
const gameStyle = captureLook(game, rom, STYLE_GUIDE.presses);
const out = localPath("style-guide/sword-of-vermilion.html", { root: ROOT, main: ROOT });
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, guidePage(game.id, STYLE_GUIDE, gameStyle));
console.log("Wrote the local style guide.");

async function measure(browser: string) {
  const m = new Genesis(rom, { render: false, sound: false, battery: true, cartridge: readCartridge(rom, game.cartridge) });
  const logic = openCompanion({ rom, kept: {}, keep() {} });
  const examples = ["wyclif-start", "outside-wyclif", "cave-room-0", "fight-last-blow"].map((name) => {
    m.restore(decodeState(new Uint8Array(readFileSync(localPath(`states/${game.id}/${name}.state`)))) as never);
    return { ...logic.observe(m.ram), gameStyle };
  });
  const route = "/" + randomUUID();
  const host = "127.0.0.1:8818";
  const server = createServer((req, res) => {
    if (req.url === route && req.headers.host === host) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(`<!doctype html><meta charset=utf-8><body style="background:black;margin:0;overflow:hidden"><script type=module>
        import {measure} from "/packages/games/sword-of-vermilion/tools/layout.ts";
        const rows=await measure(${JSON.stringify(examples).replaceAll("<", "\\u003c")});
        document.body.append(Object.assign(document.createElement("pre"),{textContent:JSON.stringify(rows)}));
      </script>`);
    } else handleDevRequest(req, res, { source: true, root: ROOT, dir: ROOT, index: "" });
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(8818, "127.0.0.1", resolve));
  try {
    const { stdout } = await promisify(execFile)(
      browser,
      [
        "--headless",
        "--hide-scrollbars",
        "--disable-background-networking",
        "--no-first-run",
        "--disable-sync",
        "--user-data-dir=" + localPath("style-guide/browser", { root: ROOT, main: ROOT }),
        "--virtual-time-budget=4000",
        "--window-size=640,240",
        "--screenshot=" + localPath("style-guide/panels.png", { root: ROOT, main: ROOT }),
        "--dump-dom",
        "http://" + host + route,
      ],
      { timeout: 60000, windowsHide: true },
    );
    const result = stdout.match(/<pre>(.+)<\/pre>/)?.[1];
    if (!result) throw Error("No layout measurements");
    const rows = JSON.parse(result);
    for (const row of rows) console.log(JSON.stringify(row));
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
if (process.argv[2]) await measure(process.argv[2]);
