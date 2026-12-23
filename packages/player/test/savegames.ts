import { GAMES } from "../../games/index.ts";
import type { FoundGame } from "../../games/library.ts";

// Only the first game uses the save directory itself. Others use a subfolder.
export function saveGames(count = 1): FoundGame[] {
  return GAMES.slice(0, count).map((known) => ({
    known,
    title: known.game.title,
    path: "",
    identity: { support: "supported", version: null, message: "", size: 0, crc32: "", sha1: "", checksumValid: true },
  }));
}
