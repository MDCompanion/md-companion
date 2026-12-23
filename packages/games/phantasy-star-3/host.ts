// The receiving end of Phantasy Star III's companion feed (Node only): work-RAM snapshots become the
// party and the explored map (companion/pagepanels.ts openCompanion, the same logic as the
// standalone page), and the page beside the game reads them at /companion/panels. The explored
// record is kept as explored.json in the game's companion folder.

import type { IncomingMessage, ServerResponse } from "node:http";

import { join } from "node:path";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { KEPT_NAME, openCompanion } from "./companion/pagepanels.ts";
import type { PanelViews } from "./panels.ts";
import { openKeptFile, sendJson } from "../../companion-kit/src/keep.ts";

export function createCompanionHost(options: { rom: Uint8Array; dataDir: string }): {
  sink: NativeSource;
  status(): unknown;
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  close(): void;
} {
  const sink = new NativeSource();
  // A damaged file: the record starts again, and the file is left as it is this session.
  const file = openKeptFile(join(options.dataDir, KEPT_NAME));
  const logic = openCompanion({
    kept: file.kept === null ? {} : { [KEPT_NAME]: file.kept },
    keep: (_name, value) => file.keep(value),
    rom: options.rom,
  });
  let views: PanelViews = { party: [], area: logic.map.area() };
  sink.onSnapshot((frame, ram) => {
    logic.frame(frame);
    views = logic.observe(ram);
  });
  return {
    sink,
    status: () => ({ ...sink.status(), party: views.party.length, map: views.area.map }),
    async routes(_req, res, url) {
      if (url.pathname !== "/companion/panels") return false;
      sendJson(res, views);
      return true;
    },
    close() {
      logic.close();
    },
  };
}

export const COMPANION_PAGE = "packages/games/phantasy-star-3/companion/index.html";
