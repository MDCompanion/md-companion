// The receiving end of Light Crusader's companion feed (Node only): work-RAM snapshots become the
// jump helper and status views (companion.ts, the same logic as the page host's); the page beside
// the game reads them at /companion/panels.

import type { IncomingMessage, ServerResponse } from "node:http";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { sendJson } from "../../companion-kit/src/keep.ts";
import { openCompanion } from "./companion.ts";
import { OFF } from "./panels.ts";
import type { LcViews } from "./panels.ts";

export function createCompanionHost(options: { rom: Uint8Array; dataDir: string }): {
  sink: NativeSource;
  status(): unknown;
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  close(): void;
} {
  const sink = new NativeSource();
  const logic = openCompanion({
    rom: options.rom,
    kept: {},
    keep() {},
  });
  let views: LcViews = OFF;
  sink.onSnapshot((_frame, ram) => {
    views = logic.observe(ram);
  });
  return {
    sink,
    status: () => ({
      ...sink.status(),
      on: views.on,
      room: views.status?.room ?? null,
      airborne: views.jump?.airborne ?? false,
    }),
    async routes(_req, res, url) {
      if (url.pathname !== "/companion/panels") return false;
      sendJson(res, views);
      return true;
    },
    close() {},
  };
}

export const COMPANION_PAGE = "packages/games/light-crusader/companion/index.html";
