// Patches to the machine's own copy of the ROM, like a cheat cartridge: a short list of places,
// the bytes the ROM must hold there, and the bytes to put there instead. Pure; names no game.
//
// A patch is put on only if every place holds exactly the bytes expected (so another version of
// a game, or another game, is refused and never corrupted), and taking it off puts the expected
// bytes back, so the ROM is again exactly as it came. The file on disk is never touched: the
// machine copies the ROM the first time it is patched (genesis.ts, `applyPatch`).
//
// What patches are for: a game module's Tweaks, deliberate changes to a game's rules
// that the player chooses (fewer random battles, faster walking). They are off unless chosen.
// They are not a way to drive a game in tests: tests press buttons.

/** One place in the ROM: the bytes expected there, and the bytes put there instead (same length). */
export interface RomEdit {
  at: number;
  expect: readonly number[];
  put: readonly number[];
}

/** A change to the ROM that is put on and taken off as a whole. */
export interface RomPatch {
  /** Names the patch (a word, no spaces). Two patches with the same id cannot both be on. */
  id: string;
  edits: readonly RomEdit[];
}

/**
 * What putting a patch on or taking it off did.
 * "done": done. "already": it was already so. "mismatch": the ROM does not hold the bytes the
 * patch expects (another version): nothing was changed. "overlap": another patch that is on
 * changes some of the same bytes. "busy": the processor is inside the bytes, or about to return
 * into them; try again after the next frame. "invalid": the patch itself is malformed.
 */
export type PatchResult = "done" | "already" | "mismatch" | "overlap" | "busy" | "invalid";

/** True when the patch is well formed and lies inside a ROM of this size. */
export function patchValid(patch: RomPatch, romSize: number): boolean {
  if (!patch.id || patch.edits.length === 0) return false;
  for (const e of patch.edits) {
    if (e.expect.length === 0 || e.expect.length !== e.put.length) return false;
    if (e.at < 0 || e.at + e.expect.length > romSize) return false;
    for (const b of e.expect) if (!(b >= 0 && b <= 255 && Number.isInteger(b))) return false;
    for (const b of e.put) if (!(b >= 0 && b <= 255 && Number.isInteger(b))) return false;
  }
  return true;
}

/** True when every place of the patch holds exactly the bytes it expects (the ROM is as it came there). */
export function patchFits(rom: Uint8Array, patch: RomPatch): boolean {
  if (!patchValid(patch, rom.length)) return false;
  for (const e of patch.edits) for (let i = 0; i < e.expect.length; i++) if (rom[e.at + i] !== e.expect[i]) return false;
  return true;
}

/** True when the patch's bytes are in place in this ROM. */
export function patchOn(rom: Uint8Array, patch: RomPatch): boolean {
  if (!patchValid(patch, rom.length)) return false;
  for (const e of patch.edits) for (let i = 0; i < e.put.length; i++) if (rom[e.at + i] !== e.put[i]) return false;
  return true;
}

/** True when the two patches change some of the same bytes. */
export function patchesOverlap(a: RomPatch, b: RomPatch): boolean {
  for (const x of a.edits) for (const y of b.edits) if (x.at < y.at + y.expect.length && y.at < x.at + x.expect.length) return true;
  return false;
}

/** True when the address lies in one of the patch's places. */
export function patchCovers(patch: RomPatch, address: number): boolean {
  for (const e of patch.edits) if (address >= e.at && address < e.at + e.expect.length) return true;
  return false;
}

/** Writes the patch's bytes (`on`) or the expected bytes back (`!on`). No checks: the caller has made them. */
export function writePatch(rom: Uint8Array, patch: RomPatch, on: boolean): void {
  for (const e of patch.edits) rom.set(on ? e.put : e.expect, e.at);
}
