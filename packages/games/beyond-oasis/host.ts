// The receiving end of Beyond Oasis's companion feed (Node only): work-RAM snapshots become the
// status and room views (companion.ts, the same logic as the page host's); the page beside the game
// reads them at /companion/panels. The rooms seen are kept as visited.json in the game's companion
// folder.

import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { openCompanion } from "./companion.ts";
import { OFF } from "./panels.ts";
import type { OasisViews } from "./panels.ts";
import { keepFile, readKept, sendJson } from "../../companion-kit/src/keep.ts";

export function createCompanionHost(options: { rom: Uint8Array; dataDir: string }): {
  sink: NativeSource;
  status(): unknown;
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  close(): void;
} {
  const sink = new NativeSource();
  const kept: Record<string, unknown> = {};
  const file = (name: string) => join(options.dataDir, name);
  // An unreadable record starts empty and the file is left as it is this session.
  const visited = readKept(file("visited.json"));
  if (visited.value !== null) kept["visited.json"] = visited.value;
  const logic = openCompanion({
    rom: options.rom,
    kept,
    keep(name, value) {
      if (visited.writable || name !== "visited.json") keepFile(file(name), JSON.stringify(value));
    },
  });
  let views: OasisViews = OFF;
  sink.onHook((ev) => logic.event?.(ev));
  sink.onSnapshot((_frame, ram) => {
    views = logic.observe(ram);
  });
  return {
    sink,
    status: () => ({ ...sink.status(), on: views.on, room: views.room?.room ?? null, visited: views.visited.length }),
    async routes(_req, res, url) {
      if (url.pathname !== "/companion/panels") return false;
      sendJson(res, views);
      return true;
    },
    close() {},
  };
}

export const COMPANION_PAGE = "packages/games/beyond-oasis/companion/index.html";
