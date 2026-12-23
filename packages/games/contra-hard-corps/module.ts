// Contra: Hard Corps (Sega Genesis, 1994): cartridge recognition, three Tweaks and the RAM layout.
// Pure.

import type { GameIdentity, GameModule } from "../../machine/src/game.ts";
import { identifyCartridge } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";
import { HOUSE_RULES } from "./houserules.ts";

/**
 * Verified US cartridge image: 2,097,152 bytes, header serial "GM T-95106-00", region "UJ",
 * valid header checksum $2E7C, no save memory.
 */
export const FACTS: CartridgeFacts = {
  title: "Contra: Hard Corps",
  productCodes: ["T-95106"],
  romSize: 0x200000,
  verified: {
    "68EA84146105BDA91F6056932FF4FB42AA3EB4A7": { version: "US", crc32: "C579F45E" },
    "69D905751FFA6A921586767263E45DDEB73333C2": { version: "Europe (Probotector)", crc32: "BC597D48" },
  },
};

/** Confirmed work-RAM offsets (68000 $FFxxxx minus $FF0000) for the verified US build. */
export const RAM = {
  camX: 0xa164,
  camY: 0xa166,
  camXMax: 0xa172,
  camYMax: 0xa176,
  p1Obj: 0xd700,
  p1X: 0xd706,
  p1Y: 0xd70a,
  p1Invincibility: 0xd758,
  p2Obj: 0xd780,
  p2X: 0xd786,
  p2Y: 0xd78a,
  p2Invincibility: 0xd7d8,
  p1Lives: 0xfa0c,
  p1HitPoints: 0xfa0d,
  p1Weapons: 0xfa0e,
  /** Bombs held, the number under the fifth box. */
  p1Bombs: 0xfa11,
  /** Most hit points (3): the pip count of the Life bar Tweak. */
  p1MaxHitPoints: 0xfa12,
  p1Character: 0xfa15,
  p2Lives: 0xfa2c,
  p2HitPoints: 0xfa2d,
  p2Weapons: 0xfa2e,
  p2Bombs: 0xfa31,
  p2MaxHitPoints: 0xfa32,
  p2Character: 0xfa35,
  stage: 0xfa48,
  /** Continues left plus one: 6 at the start in the US build (5 in Probotector), one less as each continue screen opens. */
  continuesWord: 0xfa44,
  /** The starting-lives setting (3), copied into a player's lives at the start; not the continues. */
  startingLives: 0xfa52,
} as const;

export function identify(rom: Uint8Array): GameIdentity {
  return identifyCartridge(FACTS, rom);
}

export const game: GameModule = {
  id: "contra-hard-corps",
  title: FACTS.title,
  identify,
  houseRules: HOUSE_RULES,
};
