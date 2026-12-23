// For the US build and the European one (Probotector). Both have the same code and work RAM; only
// the code's addresses differ (`SITES`). The addresses in the notes below are the US build's.
//
// The game checks its own ROM at cold start: the routine at $360 sums 16-bit words from $200 to
// the end address in the header ($1A4 = $1FFFFF) and compares the low 16 bits against $18E
// ($2E7C US, $AF61 Europe); a mismatch fills CRAM 0 with red ($000E) and loops at $38A forever. Each Tweak
// therefore also sets one spare word in the $FF padding at the end of the ROM ($1FBEEA-$1FFFFF,
// from $1FADD8 in Europe, after the last data) to cancel what its edits add to that sum. Each Tweak has its own spare
// word so any combination can be enabled together.
//
// Patch sites were located from public Game Genie codes for the US release (GameHacking /
// GameGenie.com) and verified instruction by instruction on the US ROM. The European ones hold the
// same instructions.

import type { HouseRule } from "../../machine/src/game.ts";
import { patchFits } from "../../machine/src/patch.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * Adds one balancing edit at `spare` (an even address holding $FFFF) so the ROM's 16-bit word sum
 * stays equal to the header checksum and the cold-start check passes.
 */
export const balancedWords = balancer(2, 0xffff);

/** Where each build has the four instructions the Tweaks change. */
interface Sites {
  /** `clr.b $0d(a2)` in the hit-point routine. */
  hit: number;
  /** HUD queue handler 4. */
  bar: number;
  /** `subq.w #1, $fa44.w` on the continue screen. */
  spend: number;
  /** `bclr d0, $0f(a3)` in the death routine. */
  drop: number;
}
const US: Sites = { hit: 0x11d40, bar: 0x1f0c4, spend: 0xc550, drop: 0xf4c2 };
const EUROPE: Sites = { hit: 0x1200e, bar: 0x1f3b4, spend: 0xc81e, drop: 0xf790 };

/** The patch of whichever build the ROM is, or null for neither. */
const fitting = (patch: (s: Sites) => RomPatch) => {
  const patches = [US, EUROPE].map(patch);
  return (rom: Uint8Array) => patches.find((p) => patchFits(rom, p)) ?? null;
};

/**
 * HUD life-bar drawer placed in spare $FF padding at $1FF000 and jumped to from $1F0C4 (HUD queue
 * handler 4). The US build still queues `(maxHp << 4) | curHp` on stage start, hit, respawn and 2P
 * drop-in, and still keeps the filled ($800D) and empty ($800E) pip tiles in HUD VRAM alongside
 * the blank tile ($8006), but $1F0C4 was stubbed to draw four blank tiles.
 *
 *   move.w #$8f02, (a5)         ; VDP auto-increment = 2
 *   move.l d7, (a5)             ; VDP write address (Window Row 4, beside portrait)
 *   move.b (a6)+, d0            ; d0 = (maxHp << 4) | curHp
 *   move.b d0, d1
 *   andi.w #$000f, d0           ; d0 = curHp
 *   lsr.b  #4, d1
 *   andi.w #$000f, d1           ; d1 = maxHp
 *   moveq  #3, d2               ; 4 tiles
 * loop:
 *   subq.w #1, d1               ; past maxHp -> blank ($8006)
 *   bmi.s  blank
 *   subq.w #1, d0               ; past curHp -> empty pip ($800E)
 *   bmi.s  empty
 *   move.w #$800d, -4(a5)       ; filled pip ($800D)
 *   bra.s  next
 * empty:
 *   move.w #$800e, -4(a5)       ; empty pip ($800E)
 *   bra.s  next
 * blank:
 *   move.w #$8006, -4(a5)       ; blank ($8006)
 * next:
 *   dbf    d2, loop
 *   rts
 */
const HUD_BAR_ADDR = 0x1ff000;
const HUD_BAR_CODE = bytes(
  "3abc 8f02 2a87 101e 1200 0240 000f e809 0241 000f 7403" +
    "5341 6b14 5340 6b08 3b7c 800d fffc 600e" +
    "3b7c 800e fffc 6006" +
    "3b7c 8006 fffc" +
    "51ca ffe0 4e75",
);

/**
 * Three-hit life bar (Japanese rules) for both players:
 * - Hit-point routine at $11D2C (shared by P1 at $FA00 and P2 at $FA20): `clr.b $0d(a2)` at
 *   $11D40 becomes `subq.b #1, $0d(a2)`. The caller at $E296 already grants 180 frames of
 *   invincibility and branches to the hurt/knockback state while hit points remain >= 1.
 * - HUD handler 4 at $1F0C4 jumps to $1FF000 to draw the 3-pip bar with the game's own tiles.
 */
const lifeBar = (s: Sites) =>
  balancedWords(
    "life-bar",
    [
      { at: s.hit, expect: bytes("422a 000d"), put: bytes("532a 000d") },
      { at: s.bar, expect: bytes("101e 7403 3abc"), put: bytes("4ef9 001f f000") },
      { at: HUD_BAR_ADDR, expect: new Array(HUD_BAR_CODE.length).fill(0xff), put: HUD_BAR_CODE },
    ],
    0x1ffff0,
  );
export const LIFE_BAR = lifeBar(US);

/**
 * Unlimited continues (matching the Japanese release): the continue counter at $FFFA44 starts at
 * 6 (five continues before game over), or 5 in the European build ($C3AA). Replacing `subq.w #1, $fa44.w` at $C550 with `tst.w
 * $fa44.w` leaves the counter unchanged when the continue screen appears.
 */
const unlimitedContinues = (s: Sites) =>
  balancedWords("unlimited-continues", [{ at: s.spend, expect: bytes("5378 fa44"), put: bytes("4a78 fa44") }], 0x1ffff2);
export const UNLIMITED_CONTINUES = unlimitedContinues(US);

/**
 * Keep held weapon on death (both players): the death routine at $F4B0 clears the bit for the
 * currently held weapon slot (`$0e(a3)`) in the owned-weapons bitmask (`$0f(a3)`) via
 * `bclr d0, $0f(a3)` at $F4C2. Replacing that 4-byte instruction with two `nop`s keeps the
 * weapon bit and the selected slot across respawn while still refreshing the HUD.
 */
const keepWeapons = (s: Sites) =>
  balancedWords("keep-weapons", [{ at: s.drop, expect: bytes("01ab 000f"), put: bytes("4e71 4e71") }], 0x1ffff4);
export const KEEP_WEAPONS = keepWeapons(US);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "life-bar",
    label: "Life bar",
    normal: "Normal (1 hit)",
    changed: "3 hits (Japanese rules)",
    hint: "Restores the Japanese three-hit life bar and its HUD pips for both players.",
    patch: LIFE_BAR,
    patchFor: fitting(lifeBar),
  },
  {
    id: "continues",
    label: "Continues",
    normal: "Normal",
    changed: "Unlimited",
    hint: "Using a continue does not spend one, matching the Japanese release. The US game gives five, Probotector four.",
    patch: UNLIMITED_CONTINUES,
    patchFor: fitting(unlimitedContinues),
  },
  {
    id: "keep-weapons",
    label: "Weapons on death",
    normal: "Normal (lose held)",
    changed: "Keep held weapon",
    hint: "Keep your selected weapon after dying.",
    patch: KEEP_WEAPONS,
    patchFor: fitting(keepWeapons),
  },
];
