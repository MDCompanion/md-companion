// The receiving end of this game's companion feed (Node only): work-RAM snapshots become the
// party and the area map (panels.ts), and the page reads them at /companion/panels. The standalone
// page feeds the same observer itself (companion/pagepanels.ts).

import type { IncomingMessage, ServerResponse } from "node:http";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { panelViews } from "./panels.ts";
import type { PanelViews } from "./panels.ts";
import { openKeptFile, sendJson } from "../../companion-kit/src/keep.ts";
import { join } from "node:path";
import { KEPT_NAME } from "./artmap.ts";

export function createCompanionHost(options: { rom: Uint8Array; dataDir: string }): {
  sink: NativeSource;
  status(): unknown;
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  close(): void;
} {
  const sink = new NativeSource();
  // What the party has seen is kept as explored.json in the game's companion folder.
  const observe = panelViews(options.rom, openKeptFile(join(options.dataDir, KEPT_NAME)));
  let views: PanelViews = { party: [], area: observe(new Uint8Array(0x10000)).area, scene: "other" };
  sink.onSnapshot((_frame, ram) => {
    views = observe(ram);
  });
  return {
    sink,
    status: () => ({ ...sink.status(), ...views }),
    async routes(_req, res, url) {
      if (url.pathname !== "/companion/panels") return false;
      sendJson(res, views);
      return true;
    },
    close() {
      observe.flush();
    },
  };
}

export const COMPANION_PAGE = "packages/games/phantasy-star-4/companion/index.html";
