// The receiving end of Rings of Power's companion feed (Node only): work-RAM snapshots become the
// explored map and the status line (panels.ts); the page reads them at /companion/panels. The
// cells stood on are kept in explored.json in the game's companion folder, so they stay with the
// saved game.

import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { Stood } from "./panels.ts";
import { keepFile, readKept, sendJson } from "../../companion-kit/src/keep.ts";

export function createCompanionHost(options: { rom: Uint8Array; dataDir: string }): {
  sink: NativeSource;
  status(): unknown;
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  close(): void;
} {
  const sink = new NativeSource();
  const stood = new Stood();
  const file = join(options.dataDir, "explored.json");
  // An unreadable record: the map starts empty and the file is left as it is this session.
  const kept = readKept(file);
  if (kept.value !== null) stood.load(kept.value);
  const keep = () => {
    if (!stood.changed) return;
    stood.changed = false;
    if (kept.writable) keepFile(file, JSON.stringify(stood.save()));
  };
  let lastKept = 0;
  sink.onSnapshot((frame, ram) => {
    stood.observe(ram);
    // At most about once a second of play, and always on close.
    if (stood.changed && Math.abs(frame - lastKept) >= 60) {
      lastKept = frame;
      keep();
    }
  });
  return {
    sink,
    status: () => {
      const v = stood.view();
      return { ...sink.status(), explored: { on: v.on, cells: stood.size, party: v.party, status: v.status } };
    },
    async routes(_req, res, url) {
      if (url.pathname !== "/companion/panels") return false;
      sendJson(res, { explored: stood.view(), version: stood.version });
      return true;
    },
    close() {
      keep();
    },
  };
}

export const COMPANION_PAGE = "packages/games/rings-of-power/companion/index.html";
