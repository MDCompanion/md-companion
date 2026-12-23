// The receiving end of Warriors of the Eternal Sun's companion feed (Node only): work-RAM
// snapshots become the party (panels.ts); the page reads it at /companion/panels.

import type { IncomingMessage, ServerResponse } from "node:http";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { partyView } from "./panels.ts";
import type { MemberView } from "./panels.ts";
import { sendJson } from "../../companion-kit/src/keep.ts";

export function createCompanionHost(_options: { rom: Uint8Array; dataDir: string }): {
  sink: NativeSource;
  status(): unknown;
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  close(): void;
} {
  const sink = new NativeSource();
  let party: MemberView[] = [];
  sink.onSnapshot((_frame, ram) => {
    party = partyView(ram);
  });
  return {
    sink,
    status: () => ({ ...sink.status(), party }),
    async routes(_req, res, url) {
      if (url.pathname !== "/companion/panels") return false;
      sendJson(res, { party });
      return true;
    },
    close() {},
  };
}

export const COMPANION_PAGE = "packages/games/dd-warriors-eternal-sun/companion/index.html";
