import type { IncomingMessage, ServerResponse } from "node:http";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { sendJson } from "../../companion-kit/src/keep.ts";
import { openCompanion, empty } from "./animals.ts";
export function createCompanionHost({ rom }: { rom: Uint8Array }) {
  const sink = new NativeSource(),
    logic = openCompanion({ rom, kept: {}, keep() {} });
  let views = empty;
  sink.onHook((ev) => logic.event?.(ev));
  sink.onSnapshot((frame, ram) => {
    views = logic.observe(ram, frame);
  });
  return {
    sink,
    status: () => ({ ...sink.status(), on: !!views.current }),
    async routes(_req: IncomingMessage, res: ServerResponse, url: URL) {
      if (url.pathname !== "/companion/panels") return false;
      sendJson(res, views);
      return true;
    },
    close() {},
  };
}
export const COMPANION_PAGE = "packages/games/crusader-of-centy/companion/index.html";
