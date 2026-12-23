// The receiving end of Jungle Strike's companion feed (Node only), by Desert Strike's host: the
// status panel and the level map at /companion/panels, on Desert Strike's page.

import { strikeHost } from "../desert-strike/host.ts";
import { JUNGLE_STATUS } from "./panels.ts";
import { JUNGLE_LEVEL } from "./module.ts";

export { JUNGLE_STATUS };

export function createCompanionHost(options: { rom: Uint8Array; dataDir: string }): ReturnType<typeof strikeHost> {
  return strikeHost(options.rom, JUNGLE_STATUS, JUNGLE_LEVEL, options.dataDir);
}

export const COMPANION_PAGE = "packages/games/jungle-strike/companion/index.html";
