// The receiving end of this game's companion feed (Node only): work-RAM snapshots become the
// dungeon map (dungeon.ts), and the page reads it at /companion/floor. The floors seen are kept as
// explored.json in the game's companion folder (never in the repository).

import type { IncomingMessage, ServerResponse } from "node:http";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { FloorBook } from "./dungeon.ts";
import { openKeptFile, sendJson } from "../../companion-kit/src/keep.ts";
import { join } from "node:path";
import { Keeper } from "../shared/keptmap.ts";
import { KEPT_NAME } from "./companion/pagepanels.ts";

export function createCompanionHost(options: { rom: Uint8Array; dataDir: string }): {
  sink: NativeSource;
  status(): unknown;
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  close(): void;
} {
  const sink = new NativeSource();
  const book = new FloorBook();
  const record = openKeptFile(join(options.dataDir, KEPT_NAME));
  book.restore(record.kept);
  const keeper = new Keeper(
    record,
    () => book.edits,
    () => book.keep(),
  );
  let view = book.observe(new Uint8Array(0x10000));
  sink.onSnapshot((frame, ram) => {
    view = book.observe(ram, frame);
    keeper.tick();
  });
  return {
    sink,
    status: () => ({ ...sink.status(), floor: view }),
    async routes(_req, res, url) {
      if (url.pathname !== "/companion/floor") return false;
      sendJson(res, view);
      return true;
    },
    close() {
      keeper.flush();
    },
  };
}

export const COMPANION_PAGE = "packages/games/phantasy-star-2/companion/index.html";
