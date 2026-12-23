// The receiving end of Dune's companion feed (Node only): work-RAM snapshots become the
// mission map (panels.ts); the page reads it at /companion/panels.

import type { IncomingMessage, ServerResponse } from "node:http";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { MAP_OFF, readMap } from "./panels.ts";
import type { DuneMapView } from "./panels.ts";
import { sendJson } from "../../companion-kit/src/keep.ts";

export function createCompanionHost(_options: { rom: Uint8Array; dataDir: string }): {
  sink: NativeSource;
  status(): unknown;
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  close(): void;
} {
  const sink = new NativeSource();
  let map: DuneMapView = MAP_OFF;
  sink.onSnapshot((_frame, ram) => {
    map = readMap(ram);
  });
  return {
    sink,
    status: () => ({ ...sink.status(), map: { ...map, squares: undefined, seen: undefined, marks: undefined } }),
    async routes(_req, res, url) {
      if (url.pathname !== "/companion/panels") return false;
      sendJson(res, { map });
      return true;
    },
    close() {},
  };
}

export const COMPANION_PAGE = "packages/games/dune/companion/index.html";
