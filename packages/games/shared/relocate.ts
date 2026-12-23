// Another home for a patch's new code. Pure; names no game.
//
// A Tweak that adds code puts it in spare bytes of the ROM (a run of $FF). Some copies of a game
// (translations, other releases) use that spare run for their own data while the code the Tweak
// hooks is the same. `relocate` makes the same patch with its new code somewhere else:
//   - every edit that lies inside the old home moves by the same distance, and expects the
//     spare bytes of the new home (`fill`, $FF unless given);
//   - every `jsr`/`jmp` to an absolute long address inside the old home, in any edit's new bytes,
//     is pointed at the new home;
//   - a balancing word (optional) is set again so that the patch leaves the ROM's word sum as it
//     was (a game that checks its sum at startup still finds it right).
// Any other long word that still points into the old home after that is a reference this helper
// does not understand, and it throws rather than make a patch that jumps into the wrong bytes.
//
// The patch's id is kept: the result is the same Tweak, so at most one of the homes is ever on.

import { patchFits } from "../../machine/src/patch.ts";
import type { RomPatch } from "../../machine/src/patch.ts";

/**
 * The bytes a hex string names ("4eb9 000b f70c"; spaces ignored), for a patch's `expect` and
 * `put`. Every game's Tweaks use this one. It throws on an odd number of digits or a character
 * that is not hex, so a mistyped Tweak fails when its file loads instead of writing a short,
 * wrong instruction.
 */
export function bytes(hex: string): number[] {
  const digits = hex.replace(/\s+/g, "");
  if (!/^(?:[0-9a-fA-F]{2})*$/.test(digits)) throw new Error(`not whole hex bytes: "${hex}"`);
  return Array.from({ length: digits.length / 2 }, (_, i) => parseInt(digits.slice(i * 2, i * 2 + 2), 16));
}

/** `n` bytes of $FF: what free space in a ROM holds (an edit's `expect` there). */
export const ff = (n: number): number[] => new Array(n).fill(0xff);

export interface Home {
  /** First byte of the old home (the patch's present address for its new code). */
  from: number;
  /** Bytes the old home spans: every edit inside it moves. */
  length: number;
  /** First byte of the new home. Must be even, as must `from`. */
  to: number;
  /** The spare byte the new home holds ($FF unless given). */
  fill?: number;
  /** Address (in the old home) of a word that balances the word sum, if the patch has one. */
  balance?: number;
}

const word = (b: readonly number[], i: number) => (b[i] << 8) | b[i + 1];
const long = (b: readonly number[], i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const JSR_JMP_ABS_L = [0x4eb9, 0x4ef9];

/** The sum of the 16-bit words the bytes make, starting at an even address (mod 65,536). */
function wordSum(bytes: readonly number[], at: number): number {
  let s = 0;
  for (let i = 0; i < bytes.length; i++) s += (at + i) % 2 === 0 ? bytes[i] << 8 : bytes[i];
  return s & 0xffff;
}

/** The same patch with the code that lay in `home.from`..`home.from + home.length` put at `home.to`. */
export function relocate(patch: RomPatch, home: Home): RomPatch {
  const { from, length, to } = home;
  if (from % 2 || to % 2 || length <= 0) throw new Error("relocate: homes must start on an even address");
  const inside = (a: number) => a >= from && a < from + length;
  const delta = to - from;
  const edits: { at: number; expect: number[]; put: number[] }[] = patch.edits.map((e) => {
    const moves = inside(e.at);
    if (moves !== inside(e.at + e.expect.length - 1)) throw new Error(`relocate: edit at $${e.at.toString(16)} crosses the home's edge`);
    if (moves && e.expect.some((b) => b !== e.expect[0]))
      throw new Error(`relocate: edit at $${e.at.toString(16)} does not lie in spare bytes`);
    const put = [...e.put];
    const at = moves ? e.at + delta : e.at;
    // jsr/jmp abs.l on an even address of the ROM: an opcode word, then the target.
    for (let i = at % 2 === 0 ? 0 : 1; i + 6 <= put.length; i += 2) {
      if (!JSR_JMP_ABS_L.includes(word(put, i))) continue;
      const target = long(put, i + 2);
      if (!inside(target)) continue;
      const t = target + delta;
      put.splice(i + 2, 4, (t >>> 24) & 0xff, (t >>> 16) & 0xff, (t >>> 8) & 0xff, t & 0xff);
    }
    return { at, expect: moves ? new Array(e.expect.length).fill(home.fill ?? e.expect[0]) : [...e.expect], put };
  });
  for (const e of edits) {
    for (let i = 0; i + 4 <= e.put.length; i++) {
      const v = long(e.put, i);
      const wasThere = i + 4 <= e.expect.length && long(e.expect, i) === v;
      if (!wasThere && inside(v) && from !== to)
        throw new Error(`relocate: a long word at $${(e.at + i).toString(16)} still points into the old home`);
    }
  }
  if (home.balance !== undefined) {
    if (!inside(home.balance) || home.balance % 2) throw new Error("relocate: the balancing word must be an even address in the home");
    const at = home.balance + delta;
    const holder = edits.find((e) => at >= e.at && at + 2 <= e.at + e.put.length);
    if (!holder) throw new Error("relocate: no edit holds the balancing word");
    const k = at - holder.at;
    holder.put[k] = 0;
    holder.put[k + 1] = 0;
    let need = 0;
    for (const e of edits) need += wordSum(e.expect, e.at) - wordSum(e.put, e.at);
    need &= 0xffff;
    holder.put[k] = need >> 8;
    holder.put[k + 1] = need & 0xff;
  }
  return { id: patch.id, edits };
}

/** The same patch with edits moved to new addresses. Expect and put bytes are copied. */
export function moveEdits(
  patch: RomPatch,
  atOf: (at: number) => number,
): { id: string; edits: { at: number; expect: number[]; put: number[] }[] } {
  return {
    id: patch.id,
    edits: patch.edits.map((e) => ({ at: atOf(e.at), expect: [...e.expect], put: [...e.put] })),
  };
}

/** The first of the patches whose expected bytes the ROM holds (as it came), or null. */
export function firstFitting(rom: Uint8Array, patches: readonly RomPatch[]): RomPatch | null {
  for (const p of patches) if (patchFits(rom, p)) return p;
  return null;
}
