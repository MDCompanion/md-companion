// The receiving end of Desert Strike's companion feed (Node only): work-RAM snapshots become the
// status panel and the level map (panels.ts); the page reads them at /companion/panels (and the
// level's picture in the game's art, packed, at /companion/art), and sets
// the player's choice "Show all missions" at /companion/option?allMissions=1 (or 0), kept in the
// game's companion folder.

import { join } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { DEFAULT_HIDDEN, LEVEL_OFF, SETTINGS_NAME, keptAllMissions, statusView, strikeViews } from "./panels.ts";
import type { StatusFacts, StrikeViews } from "./panels.ts";
import type { StrikeFacts } from "./level.ts";
import { DESERT_STATUS } from "./panels.ts";
import { DESERT_LEVEL } from "./module.ts";
import { keepFile, readKept, sendJson } from "../../companion-kit/src/keep.ts";

/** The host for a Strike game: its status words and level facts. Jungle Strike uses it too. */
export function strikeHost(
  rom: Uint8Array,
  status: StatusFacts,
  level: StrikeFacts,
  dataDir = "",
): {
  sink: NativeSource;
  status(): unknown;
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  close(): void;
} {
  const sink = new NativeSource();
  const settings = dataDir ? join(dataDir, SETTINGS_NAME) : "";
  // None kept yet: off, as the original game. One that cannot be read is left as it is this session.
  const kept = settings ? readKept(settings) : { value: null, writable: false };
  let allMissions = keptAllMissions(kept.value);
  // The same observer as the page host's (companion/pagepanels.ts). The level's picture in the
  // game's art is kept here as made, for /companion/art (the page beside the game draws the flat map).
  let art: Uint8Array | null = null;
  const observe = strikeViews(rom, status, level, { allMissions: () => allMissions, art: (_key, bytes) => (art = bytes) });
  let views: StrikeViews = {
    status: statusView(new Uint8Array(0x10000), status),
    map: LEVEL_OFF,
    allMissions,
    hidden: [...DEFAULT_HIDDEN],
    simple: false,
  };
  sink.onSnapshot((frame, ram) => {
    views = observe(ram, frame);
  });
  return {
    sink,
    status: () => ({ ...sink.status(), panel: views.status, map: views.map }),
    async routes(_req, res, url) {
      if (url.pathname === "/companion/option") {
        const asked = url.searchParams.get("allMissions");
        if (asked === "0" || asked === "1") {
          allMissions = asked === "1";
          views = { ...views, allMissions };
          if (kept.writable) {
            keepFile(settings, JSON.stringify({ allMissions }));
          }
        }
        sendJson(res, { allMissions });
        return true;
      }
      if (url.pathname === "/companion/art") {
        res.writeHead(art ? 200 : 404, { "content-type": "application/octet-stream", "cache-control": "no-store" });
        res.end(art ? Buffer.from(art) : "");
        return true;
      }
      if (url.pathname !== "/companion/panels") return false;
      sendJson(res, views);
      return true;
    },
    close() {},
  };
}

export function createCompanionHost(options: { rom: Uint8Array; dataDir: string }): ReturnType<typeof strikeHost> {
  return strikeHost(options.rom, DESERT_STATUS, DESERT_LEVEL, options.dataDir);
}

export const COMPANION_PAGE = "packages/games/desert-strike/companion/index.html";
