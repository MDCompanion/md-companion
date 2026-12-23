// The receiving end of BattleTech's companion feed (Node only): work-RAM snapshots become the
// mission map, the mech's status and the missions (panels.ts); the page reads it at /companion/panels.

import type { IncomingMessage, ServerResponse } from "node:http";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { MAP_OFF, btViews } from "./panels.ts";
import type { BtViews } from "./panels.ts";
import { MECH_OFF, MISSIONS_OFF } from "./status.ts";
import { sendJson } from "../../companion-kit/src/keep.ts";

export function createCompanionHost(_options: { rom: Uint8Array; dataDir: string }): {
  sink: NativeSource;
  status(): unknown;
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  close(): void;
} {
  const sink = new NativeSource();
  const observe = btViews();
  let views: BtViews = { map: MAP_OFF, mech: MECH_OFF, missions: MISSIONS_OFF };
  sink.onSnapshot((_frame, ram) => {
    views = observe(ram);
  });
  return {
    sink,
    status: () => ({ ...sink.status(), ...views, map: { ...views.map, squares: undefined } }),
    async routes(_req, res, url) {
      if (url.pathname !== "/companion/panels") return false;
      sendJson(res, views);
      return true;
    },
    close() {},
  };
}

export const COMPANION_PAGE = "packages/games/battletech/companion/index.html";
