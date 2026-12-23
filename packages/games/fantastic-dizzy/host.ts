// The receiving end of Fantastic Dizzy's companion feed on the PC (Node only): work-RAM snapshots go
// through the same companion as the standalone page (companion.ts, openCompanion), so the status
// card and the map beside the game are the panels of companion/pagepanels.ts. The page reads the
// views at /companion/panels and sends the panels' buttons to /companion/act (a POST of the action
// as JSON). What the companion keeps ("visited.json", "settings.json", the area pictures
// "area-N.json") goes in the game's companion folder, and is served at /companion/kept?name=... so
// the page's map reads a picture as the standalone page reads it from its store.

import { existsSync, readdirSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { SETTINGS_NAME, VISITS_NAME, openCompanion } from "./companion.ts";
import type { DizzyViews } from "./companion.ts";
import { keepFile, readKept, sendJson } from "../../companion-kit/src/keep.ts";

/** The names the companion keeps records under (as the page host's store allows). */
const KEPT_NAME = /^[a-z0-9-]{1,40}\.json$/;

export function createCompanionHost(options: { rom: Uint8Array; dataDir: string }): {
  sink: NativeSource;
  status(): unknown;
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  close(): void;
} {
  const sink = new NativeSource();
  const kept: Record<string, unknown> = {};
  const names = new Set([VISITS_NAME, SETTINGS_NAME]);
  try {
    if (options.dataDir && existsSync(options.dataDir)) for (const f of readdirSync(options.dataDir)) if (KEPT_NAME.test(f)) names.add(f);
  } catch {
    // No folder to read: nothing kept yet.
  }
  // An unreadable record starts empty and is not written over this session.
  const unreadable = new Set<string>();
  for (const name of names) {
    if (!options.dataDir) continue;
    const r = readKept(join(options.dataDir, name));
    if (r.value !== null) kept[name] = r.value;
    if (!r.writable) unreadable.add(name);
  }
  /** What the companion keeps now, by name, as JSON text (served at /companion/kept). */
  const keptText = new Map<string, string>(Object.entries(kept).map(([k, v]) => [k, JSON.stringify(v)]));
  const companion = openCompanion({
    rom: options.rom,
    kept,
    keep(name, value) {
      if (!KEPT_NAME.test(name)) return;
      const text = JSON.stringify(value);
      keptText.set(name, text);
      if (!options.dataDir || unreadable.has(name)) return;
      keepFile(join(options.dataDir, name), text);
    },
  });
  let ram: Uint8Array = new Uint8Array(0x10000);
  let views: DizzyViews = companion.observe(ram);
  sink.onHook(companion.event);
  sink.onSnapshot((_frame, snapshot) => {
    ram = snapshot;
    views = companion.observe(snapshot);
  });
  const json = (res: ServerResponse, value: unknown) => {
    sendJson(res, value);
  };
  return {
    sink,
    status: () => ({ ...sink.status(), dizzy: { ...views, areas: views.areas.length } }),
    async routes(req, res, url) {
      if (url.pathname === "/companion/panels") json(res, views);
      else if (url.pathname === "/companion/kept") {
        const text = keptText.get(url.searchParams.get("name") ?? "");
        if (text === undefined) {
          res.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
          res.end("not kept");
        } else {
          res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
          res.end(text);
        }
      } else if (url.pathname === "/companion/act" && req.method === "POST") {
        let body = "";
        for await (const chunk of req) if ((body += chunk).length > 4096) break;
        try {
          companion.act(JSON.parse(body));
        } catch {
          // Not an action: nothing changes.
        }
        views = companion.observe(ram);
        json(res, views);
      } else return false;
      return true;
    },
    close() {},
  };
}

export const COMPANION_PAGE = "packages/games/fantastic-dizzy/companion/index.html";
