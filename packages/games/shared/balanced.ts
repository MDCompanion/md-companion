// Tweaks for games that check their own ROM at start: the sum the check adds up is kept unchanged
// by one more edit at a spare word or long, which takes away what the Tweak's edits add.

import type { RomEdit, RomPatch } from "../../machine/src/patch.ts";

/**
 * A game's patch maker: `size` 2 for a check that adds up words, 4 for longs; `holds`, what each
 * spare word or long holds in the ROM. The patch it makes has one more edit at `spare` (an address
 * of a spare word or long, on the boundary or off it) so that the ROM's sum is unchanged and the start-up check still passes.
 */
export function balancer(size: 2 | 4, holds: number): (id: string, edits: RomEdit[], spare: number) => RomPatch {
  const mod = 2 ** (size * 8);
  const big = (v: number) => Array.from({ length: size }, (_, i) => Math.floor(v / 2 ** ((size - 1 - i) * 8)) % 256);
  /** What a byte at `at` weighs in the sum. */
  const weight = (at: number) => 2 ** ((size - 1 - (at % size)) * 8);
  return (id, edits, spare) => {
    let delta = 0;
    for (const e of edits) for (let i = 0; i < e.put.length; i++) delta = (delta + (e.put[i] - e.expect[i]) * weight(e.at + i)) % mod;
    // A spare off the word or long boundary weighs its bytes as their places say, not as written.
    const held = big(holds);
    const counted = held.reduce((s, b, i) => (s + b * weight(spare + i)) % mod, 0);
    const value = (((counted - delta) % mod) + mod) % mod;
    return { id, edits: [...edits, { at: spare, expect: held, put: held.map((_, i) => Math.floor(value / weight(spare + i)) % 256) }] };
  };
}
