// The receiving end of Shining in the Darkness's companion feed (Node only): work-RAM snapshots
// become the automap and party views (companion.ts, the same logic as the page host's). The page
// beside the game reads them at /companion/panels and updates the Unexplored setting with
// POST /companion/settings.

import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { SETTINGS_FILE, openCompanion } from "./companion.ts";
import { OFF } from "./panels.ts";
import type { SitdViews } from "./panels.ts";
import { keepFile, readKept, sendJson } from "../../companion-kit/src/keep.ts";

async function body(req: IncomingMessage): Promise<string> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 4096) break;
  }
  return text;
}

export function createCompanionHost(options: { rom: Uint8Array; dataDir: string }): {
  sink: NativeSource;
  status(): unknown;
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  close(): void;
} {
  const sink = new NativeSource();
  const kept: Record<string, unknown> = {};
  const file = (name: string) => join(options.dataDir, name);
  // A damaged settings file: the defaults, and the file left as it is this session.
  const settings = readKept(file(SETTINGS_FILE));
  if (settings.value !== null) kept[SETTINGS_FILE] = settings.value;
  const logic = openCompanion({
    rom: options.rom,
    kept,
    keep(name, value) {
      if (settings.writable || name !== SETTINGS_FILE) keepFile(file(name), JSON.stringify(value));
    },
  });
  let lastRam: Uint8Array | null = null;
  let views: SitdViews = OFF;
  sink.onSnapshot((_frame, ram) => {
    lastRam = ram;
    views = logic.observe(ram);
  });
  const json = (res: ServerResponse, value: unknown) => {
    sendJson(res, value);
  };
  return {
    sink,
    status: () => ({
      ...sink.status(),
      on: views.on,
      floor: views.automap.on ? views.automap.floor : null,
      visited: views.automap.visitedCount,
      party: views.party.members.length,
    }),
    async routes(req, res, url) {
      if (url.pathname === "/companion/panels") {
        json(res, views);
        return true;
      }
      if (url.pathname === "/companion/settings" && req.method === "POST") {
        try {
          logic.act?.(JSON.parse(await body(req)));
          views = logic.observe(lastRam ?? new Uint8Array(0));
        } catch {
          // ignore malformed payload
        }
        json(res, views);
        return true;
      }
      return false;
    },
    close() {},
  };
}

export const COMPANION_PAGE = "packages/games/shining-in-the-darkness/companion/index.html";
