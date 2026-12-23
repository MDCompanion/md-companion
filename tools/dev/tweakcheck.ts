// The Tweak start check: every game with Tweaks, every verified copy of it found through
// local/config.json, started from power-on with each Tweak value other than "off" on by itself,
// against the plain game over the same frames with no buttons. A Tweak fails when the 68000 takes
// an exception the plain game does not, or halts, or the last picture is one colour where the
// plain game's is not, or work RAM ends far from the plain game's. Not part of `npm test`; the
// app builds run it first. Usage: node tools/dev/tweakcheck.ts (or: npm run tweakcheck)

import { readConfig, findGamesIn, candidateFiles } from "../../packages/games/library.ts";
import { romFileBytes } from "../../packages/player/archives.ts";
import { cartridgeImage } from "../../packages/games/romfile.ts";
import { readCartridge } from "../../packages/machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../packages/machine/src/game.ts";
import type { GameModule, HouseRule } from "../../packages/machine/src/game.ts";
import { Genesis } from "../../packages/machine/src/genesis.ts";
import type { RomPatch } from "../../packages/machine/src/patch.ts";
import { drawWide } from "../../packages/wideview/render.ts";

export const FRAMES = 600;
/** Share of the picture in its commonest colour at which it counts as one colour. */
export const ONE_COLOUR = 0.98;
/** Share of work RAM bytes that may differ from the plain game's before it counts as far. Every
 *  Tweak that starts well left none different at 600 frames; a start stopped by a ROM sum left 38%. */
export const RAM_FAR = 0.1;

export interface Run {
  /** Exceptions taken, by vector (interrupts not counted). */
  vectors: Map<number, number>;
  halted: string;
  /** Share of the last picture in its commonest colour. */
  flat: number;
  ram: Uint8Array;
}

/** Runs the game from power-on for `frames` frames with `patch` on (null: the plain game). */
export function runFrom(game: GameModule, rom: Uint8Array, patch: RomPatch | null, frames = FRAMES): Run | string {
  const cartridge = readCartridge(rom, game.cartridge);
  const region = resolveConsole(game.region?.(rom), cartridge.regions, undefined);
  // Headless to the last frame, which a drawing machine runs from a saved state: drawing every frame triples the time.
  const make = (render: boolean) =>
    new Genesis(rom, { render: render && drawWide, battery: true, cartridge, sixButton: game.sixButton, version: versionRegister(region) });
  const vectors = new Map<number, number>();
  const count = (v: number) => vectors.set(v, (vectors.get(v) ?? 0) + 1);
  const watch = (m: Genesis) => {
    const cpu = m.cpu as unknown as { exception(v: number, c: number, pc?: number): void; takeAddressError(): void };
    const exception = cpu.exception.bind(cpu);
    const addressError = cpu.takeAddressError.bind(cpu);
    cpu.exception = (v, c, pc) => (count(v), pc === undefined ? exception(v, c) : exception(v, c, pc));
    cpu.takeAddressError = () => (count(3), addressError());
    return m;
  };
  const m = watch(make(false));
  let on = !patch;
  for (let f = 0; f < frames - 1 && !m.cpu.halted; f++) {
    // As the player does: put the patch on before a frame, again next frame while "busy".
    if (!on) {
      const result = m.applyPatch(patch!);
      if (result === "done") on = true;
      else if (result !== "busy") return `patch refused (${result})`;
    }
    m.runFrame();
  }
  const last = watch(make(true));
  if (patch && on) last.applyPatch(patch);
  last.restore(m.snapshot());
  if (!m.cpu.halted) last.runFrame();
  const stopped = m.cpu.halted ? m : last;
  return {
    vectors,
    halted: stopped.cpu.halted ? stopped.cpu.haltReason || "halted" : "",
    flat: flatness(last.renderer!.pixels),
    ram: last.ram.slice(),
  };
}

/** Share of `pixels` in the commonest colour. */
export function flatness(pixels: Uint32Array): number {
  const counts = new Map<number, number>();
  let most = 0;
  for (const p of pixels) {
    const n = (counts.get(p) ?? 0) + 1;
    counts.set(p, n);
    if (n > most) most = n;
  }
  return pixels.length ? most / pixels.length : 1;
}

/** What is wrong with `tweak` against `plain`, empty when nothing. */
export function faults(plain: Run, tweak: Run): string[] {
  const out: string[] = [];
  if (tweak.halted && !plain.halted) out.push(`the processor halted: ${tweak.halted}`);
  for (const [v, n] of tweak.vectors)
    if (!plain.vectors.has(v)) out.push(`exception vector ${v} taken ${n} time(s), never in the plain game`);
  if (tweak.flat >= ONE_COLOUR && plain.flat < ONE_COLOUR) out.push(`the picture is one colour (${(tweak.flat * 100).toFixed(1)}%)`);
  let differ = 0;
  for (let i = 0; i < plain.ram.length; i++) if (plain.ram[i] !== tweak.ram[i]) differ++;
  if (differ > plain.ram.length * RAM_FAR) out.push(`work RAM: ${differ} of ${plain.ram.length} bytes differ from the plain game's`);
  return out;
}

/** Each value of a Tweak other than "off", with its patch for this ROM. */
export function tweakValues(rule: HouseRule, rom: Uint8Array): { value: string; patch: RomPatch }[] {
  return [
    { value: "on", patch: (rule.patchFor ? rule.patchFor(rom) : null) ?? rule.patch },
    ...(rule.more ?? []).map((m) => ({ value: m.value, patch: (m.patchFor ? m.patchFor(rom) : null) ?? m.patch })),
  ];
}

function main(): number {
  const start = Date.now();
  const failures: string[] = [];
  for (const found of findGamesIn(candidateFiles(readConfig()))) {
    const game = found.known.game;
    const rules = game.houseRules ?? [];
    if (!rules.length || found.plain) continue;
    const copies = (found.copies ?? []).filter((c) => c.extras && c.identity.support === "supported");
    if (!copies.length) {
      console.log(`${game.id}: no verified copy found, skipped`);
      continue;
    }
    for (const copy of copies) {
      const t = Date.now();
      const name = `${game.id} ${copy.version || copy.path.split(/[\\/]/).pop()}`;
      let rom: Uint8Array;
      try {
        rom = cartridgeImage(romFileBytes(copy.path));
      } catch {
        console.log(`${name}: not there, skipped`);
        continue;
      }
      const plain = runFrom(game, rom, null);
      if (typeof plain === "string") throw new Error(`${name}: ${plain}`);
      const notes: string[] = [];
      let bad = 0;
      for (const rule of rules) {
        for (const { value, patch } of tweakValues(rule, rom)) {
          const run = runFrom(game, rom, patch);
          if (typeof run === "string") {
            notes.push(`${rule.id}=${value} ${run}`);
            continue;
          }
          for (const f of faults(plain, run)) {
            failures.push(`${name}, ${rule.id}=${value}: ${f}`);
            bad++;
          }
        }
      }
      console.log(
        `${name}: ${bad ? `${bad} FAILED` : "ok"} (${((Date.now() - t) / 1000).toFixed(1)} s)${notes.length ? `; ${notes.join("; ")}` : ""}`,
      );
    }
  }
  console.log(
    `Tweak start check: ${((Date.now() - start) / 1000).toFixed(0)} s, ${failures.length ? `${failures.length} failure(s):` : "no failures."}`,
  );
  for (const f of failures) console.log(`  ${f}`);
  return failures.length ? 1 : 0;
}

if (import.meta.main) process.exitCode = main();
