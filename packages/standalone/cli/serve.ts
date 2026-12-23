// Shows a folder made by build.ts in a desktop browser, for checking the player with no server
// before it goes into an app. Node only. It hands out files and nothing else: no ROM, no saves
// (those stay in the browser's own storage, as they will in the app).
//
//   node packages/standalone/cli/serve.ts [--dir dist/standalone] [--port 8813]
//   node packages/standalone/cli/serve.ts --source [--port 8813]
//
// --source  serves the page straight from the repository instead of a built folder: the
//           TypeScript under packages/ with its types removed on each request (as the PC server
//           does), so a change shows on reload with no build (and no folder emptied by one).
//
// Ports 8813 to 8829 are allowed, except 8820. It listens on
// 127.0.0.1 only. Every address without a file ("/", "/?play=...") gets index.html, as the app's
// web view will.
//
// `/duo` (with --source) is the Duo preview (duopreview.ts): the device's two screens
// stacked. With --source every index.html handed out carries its small script, which does nothing
// outside the preview. A built folder is served as it is.

import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { extname, resolve, sep } from "node:path";
import { duoPage, withShim } from "../duopreview.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
};
const ROOT = resolve(import.meta.dirname, "../../..");

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const source = args.includes("--source");
const dir = source ? ROOT : resolve(process.cwd(), option("--dir") ?? resolve(import.meta.dirname, "../../../dist/standalone"));
const port = Number(option("--port") ?? 8813);
const INDEX = source ? resolve(ROOT, "packages/standalone/index.html") : resolve(dir, "index.html");
/** With --source, only the page's own scripts: TypeScript under packages/, never tests or command-line tools. */
const SOURCE_SCRIPT = /^\/packages\/(?:[a-z0-9-]+\/)+[a-z0-9-]+\.ts$/;

function loopbackHost(req: IncomingMessage): boolean {
  const listenPort = req.socket?.localPort;
  const host = String(req.headers.host ?? "")
    .trim()
    .toLowerCase();
  return listenPort !== undefined && (host === `127.0.0.1:${listenPort}` || host === `localhost:${listenPort}`);
}

/** Hands out the page's files. Importing this module does not listen. */
export function handleDevRequest(
  req: IncomingMessage,
  res: ServerResponse,
  served: { source: boolean; root: string; dir: string; index: string } = { source, root: ROOT, dir, index: INDEX },
): void {
  if (!loopbackHost(req)) {
    res.writeHead(403, { "content-type": "text/plain" });
    res.end("forbidden");
    return;
  }
  let path = "";
  try {
    path = decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname);
  } catch {
    res.writeHead(400, { "content-type": "text/plain" });
    res.end("bad path");
    return;
  }
  try {
    if (served.source) {
      const file = resolve(served.root, "." + path);
      if (path === "/duo") {
        res.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-store" });
        res.end(duoPage());
      } else if (path === "/" || !extname(path)) {
        res.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-store" });
        res.end(withShim(readFileSync(served.index, "utf8")));
      } else if (SOURCE_SCRIPT.test(path) && !/\/(test|cli)\//.test(path) && file.startsWith(served.root + sep) && existsSync(file)) {
        res.writeHead(200, { "content-type": TYPES[".js"], "cache-control": "no-store" });
        res.end(stripTypeScriptTypes(readFileSync(file, "utf8")));
      } else {
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("not found");
      }
      return;
    }
    const file = resolve(served.dir, "." + (path === "/" ? "/index.html" : path));
    if (!file.startsWith(served.dir + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
    res.end(readFileSync(file));
  } catch (e) {
    console.error(e);
    if (!res.headersSent) {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end("server error");
    }
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename);
if (isMain) {
  if (port < 8813 || port > 8829 || port === 8820) throw new Error("use a port from 8813 to 8829, but not 8820");
  if (!source && !existsSync(INDEX))
    throw new Error(`no index.html in ${dir}: run node packages/standalone/cli/build.ts first, or use --source`);
  createServer((req, res) => handleDevRequest(req, res)).listen(port, "127.0.0.1", () =>
    console.log(
      `The player with no server, from ${source ? "the repository (types removed on each request)" : dir}: http://127.0.0.1:${port}/`,
    ),
  );
}
