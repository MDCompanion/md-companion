// The PC program's page in a browser, for trying its screens without packing the program: the page
// is built as the program builds it and gets a stand-in for the program's bridge, answered by the
// program's own file code (apps/desktop/files.ts) over a ROM folder and a data folder you name.
// The ROM folder is only read. "Choose a ROM folder" has no system dialog here: it answers with
// the folder named by --roms2, or the same folder again.
// With --android the page gets the Android app's ROM folder bridge instead (MainActivity.Bridge and
// AssetClient's /__roms/ paths, answered by the same file code) and keeps its saves in the browser's
// IndexedDB, as the app's WebView does. No folder is granted until "Choose a ROM folder".
//   node tools/dev/desktop-page.ts --roms <folder> --data <folder> [--roms2 <folder>] [--port 8813] [--android]
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { FileStore, listRomFiles, readRomFile, safeBytes, safeKey, STORE_BYTES_MAX } from "../../apps/desktop/files.ts";
import { build } from "../../packages/standalone/cli/build.ts";

const arg = (name: string) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : undefined;
};
const data = arg("data");
let roms = arg("roms");
if (!data || !roms) {
  console.error("usage: node tools/dev/desktop-page.ts --roms <folder> --data <folder> [--roms2 <folder>] [--port 8813]");
  process.exit(1);
}
const other = arg("roms2") ?? roms;
const port = Number(arg("port") ?? "8813");
const www = resolve(data, "www");
mkdirSync(resolve(data, "Saves"), { recursive: true });
build(www);
const saves = new FileStore(resolve(data, "Saves"));

const android = process.argv.includes("--android");
let granted = false;

// The app keeps the granted folder across starts: so does this stand-in, by the server's word.
const androidBridge = () => `<script>(() => {
  let name = ${JSON.stringify(granted ? resolve(roms!).split(/[\\/]/).pop() : "")};
  window.megadriveApp = {
    romFolderName: () => name,
    pickRomFolder: () => setTimeout(async () => {
      const r = await fetch("/__bridge/choose", { method: "POST", body: "" });
      name = (await r.json()).folder.split(/[\\\\/]/).pop();
      window.megadriveRomFolder && window.megadriveRomFolder("ok");
    }, 0),
  };
})();</script>`;

const BRIDGE = `<script>(() => {
  const call = async (path, body) => {
    const r = await fetch("/__bridge/" + path, body === undefined ? {} : { method: "POST", body });
    return r.status === 204 ? null : r;
  };
  const q = (o) => new URLSearchParams(o).toString();
  let folder = ${JSON.stringify(resolve(roms))};
  window.desktop = {
    version: "dev",
    folders: () => ({ roms: folder }),
    listRoms: async () => (await call("list")).json(),
    readRom: async (name) => { const r = await call("read?" + q({ name })); return r ? new Uint8Array(await r.arrayBuffer()) : null; },
    chooseRomFolder: async () => { folder = (await (await call("choose", "")).json()).folder; return folder; },
    store: {
      get: async (key) => { const r = await call("get?" + q({ key })); return r ? { bytes: new Uint8Array(await r.arrayBuffer()), savedAt: Number(r.headers.get("x-saved-at")) } : null; },
      set: async (key, bytes, savedAt) => { const r = await call("set?" + q({ key, savedAt: savedAt ?? "" }), bytes); if (!r || !r.ok) throw new Error("could not save"); },
      delete: async (key) => { await call("delete?" + q({ key }), ""); },
      keys: async (prefix) => (await call("keys?" + q({ prefix }))).json(),
    },
  };
})();</script>`;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const send = (status: number, body: Uint8Array | string = "", headers: Record<string, string> = {}) => {
    res.writeHead(status, headers);
    res.end(body);
  };
  const json = (value: unknown) => send(200, JSON.stringify(value), { "Content-Type": "application/json" });
  if (url.pathname.startsWith("/__bridge/")) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = new Uint8Array(Buffer.concat(chunks));
    const what = url.pathname.slice("/__bridge/".length);
    const key = safeKey(url.searchParams.get("key"));
    if (what === "list") return json(listRomFiles(roms!));
    if (what === "choose") {
      if (android && !granted) granted = true;
      else roms = other;
      return json({ folder: resolve(roms!) });
    }
    if (what === "read") {
      // Each file the page opens is named here: the proof of what it reads, and when.
      console.log(`read ${url.searchParams.get("name")}`);
      const bytes = readRomFile(roms!, url.searchParams.get("name"));
      return bytes ? send(200, bytes) : send(204);
    }
    if (what === "keys") return json(saves.keys(url.searchParams.get("prefix") ?? ""));
    if (!key) return send(400);
    if (what === "get") {
      const entry = saves.get(key);
      return entry ? send(200, entry.bytes, { "x-saved-at": String(entry.savedAt) }) : send(204);
    }
    if (what === "set") {
      const bytes = safeBytes(body, STORE_BYTES_MAX);
      if (!bytes) return send(400);
      const savedAt = Number(url.searchParams.get("savedAt"));
      saves.set(key, bytes, savedAt > 0 ? savedAt : undefined);
      return send(200, "ok");
    }
    if (what === "delete") {
      saves.delete(key);
      return send(200, "ok");
    }
    return send(404);
  }
  // The Android app's ROM folder paths (AssetClient.java), only once a folder is granted.
  if (android && url.pathname === "/__roms/list") return granted ? json(listRomFiles(roms!)) : send(404);
  if (android && url.pathname === "/__roms/file") {
    console.log(`read ${url.searchParams.get("path")}`);
    const bytes = granted ? readRomFile(roms!, url.searchParams.get("path")) : null;
    return bytes ? send(200, bytes) : send(404);
  }
  const file = url.pathname === "/" ? join(www, "index.html") : resolve(www, `.${url.pathname}`);
  if (relative(www, file).startsWith("..") || !existsSync(file) || !statSync(file).isFile()) return send(404);
  if (file.endsWith("index.html"))
    return send(200, readFileSync(file, "utf8").replace("<head>", `<head>${android ? androidBridge() : BRIDGE}`), {
      "Content-Type": MIME[".html"],
    });
  send(200, readFileSync(file), { "Content-Type": MIME[extname(file)] ?? "application/octet-stream" });
}).listen(port, "127.0.0.1", () =>
  console.log(`the ${android ? "Android app" : "PC program"}'s page: http://127.0.0.1:${port}/  (ROM folder ${resolve(roms!)})`),
);
