// What one ROM file is to the player, and what the game list says about it. Pure: the PC library
// (library.ts) and the standalone page (packages/standalone/library.ts) both use it, so a copy is
// taken, named and noted the same way on both.
//
// Any copy of a game the player has should just work. A copy a game
// of this project recognises plays with that game's own features; any other Mega Drive ROM (a
// translation, an overdump, a hack, a game nobody here knows) plays with the plain player under the
// title in its header. Only files that are not Mega Drive ROMs are refused, and games the player
// is known not to be able to run at all (hardware it lacks).

import { NO_GAME } from "../machine/src/game.ts";
import type { GameIdentity } from "../machine/src/game.ts";
import { crc32, hex8 } from "../machine/src/hash.ts";
import { gameFor, hasOwnFeatures, PLAIN } from "./index.ts";
import type { KnownGame } from "./index.ts";
import { headerTitle, isMegaDriveRom, rank } from "./identify.ts";

export interface Copy {
  /** The game's id: its own, or "rom-<CRC32>" for a copy that plays with the plain player. */
  id: string;
  /** The game, or a plain player of its own for a plain copy. */
  known: KnownGame;
  identity: GameIdentity;
  /** The game's proper title, or the header's for a plain copy. */
  title: string;
  /** True when it plays with the plain player. */
  plain: boolean;
  /** Higher is better (identify.ts, rank); plain copies are 0.5. */
  rank: number;
  /** The version in a few words ("US", "Japan"), "" when not known. */
  version: string;
  /** The one short note the list shows ("" for a verified copy). */
  note: string;
  /** True when this copy gets the game's wide view and Tweaks (if it has any). */
  extras: boolean;
}

export const PLAIN_NOTE = "Plays without wide view or Tweaks";

/** A plain player of its own for a copy no game here can use: its id and title, the plain module. */
export function plainKnown(id: string, title: string): KnownGame {
  return { game: { ...NO_GAME, id, title }, path: PLAIN.path, exported: PLAIN.exported };
}

/** The id of a plain copy: from its contents, so its saves and settings stay with it. */
export function plainId(rom: Uint8Array): string {
  return `rom-${hex8(crc32(rom)).toLowerCase()}`;
}

export function isPlainId(id: string): boolean {
  return /^rom-[0-9a-f]{8}$/.test(id);
}

/** The short note for a recognised copy: the version, and "no wide view or Tweaks" when it loses them. */
export function copyNote(known: KnownGame, identity: GameIdentity): string {
  if (identity.support === "supported") return "";
  const parts: string[] = [];
  const v = identity.version;
  if (v && v !== "unknown region") parts.push(/^[A-Za-z]+$/.test(v) ? `${v} version` : v);
  if (hasOwnFeatures(known) && identity.extras === false) parts.push("no wide view or Tweaks");
  return parts.join(", ");
}

/**
 * The small tag on a list entry: what this game adds to a plain emulator ("Wide view", "Tweaks",
 * "Panels" on the PC). "" for a game with none, or a copy that gets none of them.
 */
export function featureTag(known: KnownGame, extras: boolean, companion: boolean): string {
  const parts: string[] = [];
  if (extras && typeof known.game.wideView === "function") parts.push("Wide view");
  if (extras && (known.game.houseRules?.length ?? 0) > 0) parts.push("Tweaks");
  if (known.game.rightStick) parts.push("Right stick");
  if (companion && known.host) parts.push("Panels");
  return parts.join(" + ");
}

/**
 * What a ROM file (its plain image: an interleaved SMD file already put in order) is to the
 * player, or why it is refused.
 */
export function classify(rom: Uint8Array): { ok: true; copy: Copy } | { ok: false; reason: string } {
  if (!isMegaDriveRom(rom)) return { ok: false, reason: "not a Mega Drive ROM" };
  const { known, identity } = gameFor(rom);
  if (identity.support === "supported" || identity.support === "known-unverified") {
    const extras = identity.extras !== false;
    return {
      ok: true,
      copy: {
        id: known.game.id,
        known,
        identity,
        title: known.game.title,
        plain: false,
        rank: rank(identity, known.game.region?.(rom)),
        version: identity.version ?? "",
        note: copyNote(known, identity),
        extras,
      },
    };
  }
  if (identity.cannotRun) return { ok: false, reason: identity.message.replace(/\.$/, "") };
  // A translation, an overdump, a hack, or a game no one here knows: the plain player.
  const id = plainId(rom);
  // A game known here, but a copy whose code is not where a checked build has it: say which game and why.
  const changed = identity.support === "unsupported" ? `${known.game.title}, a changed copy` : "";
  const title = headerTitle(rom) || (changed ? known.game.title : "Untitled cartridge");
  const plainIdentity: GameIdentity = { ...NO_GAME.identify(rom), crc32: hex8(crc32(rom)) };
  if (changed) plainIdentity.message = `${changed} whose code is not laid out like a checked one. It plays with the plain player.`;
  return {
    ok: true,
    copy: {
      id,
      known: plainKnown(id, title),
      identity: plainIdentity,
      title,
      plain: true,
      rank: 0.5,
      version: "",
      note: changed ? `${changed}: plays without wide view or Tweaks` : PLAIN_NOTE,
      extras: false,
    },
  };
}
