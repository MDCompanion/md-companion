// Phantasy Star II: the cartridge is recognised, and the button scripts still reach their test
// positions from power-on (needs a ROM in the library, found by library.ts; skipped without it).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { computeChecksum } from "../../../machine/src/cartridge.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { masksPerFrame } from "../../../machine/src/script.ts";
import type { InputScript } from "../../../machine/src/script.ts";
import { findGames } from "../../library.ts";
import { hashes } from "../tools/fields.ts";
import { FACTS, game, identify } from "../module.ts";

function invented(size: number, good: boolean): Uint8Array {
  const rom = new Uint8Array(size);
  const put = (at: number, t: string) => {
    for (let i = 0; i < t.length; i++) rom[at + i] = t.charCodeAt(i);
  };
  put(0x100, "SEGA MEGA DRIVE ");
  put(0x180, "GM 00005501-02");
  const sum = computeChecksum(rom) ^ (good ? 0 : 1);
  rom[0x18e] = sum >> 8;
  rom[0x18f] = sum & 0xff;
  return rom;
}

test("the module names the game and recognises its cartridge by header", () => {
  assert.equal(game.id, "phantasy-star-2");
  assert.equal(Object.keys(FACTS.verified).length, 1);
  assert.equal(identify(invented(FACTS.romSize, true)).support, "known-unverified");
  assert.equal(identify(invented(FACTS.romSize, false)).support, "unsupported");
  assert.equal(identify(invented(FACTS.romSize + 0x8000, true)).support, "unsupported");
  assert.equal(identify(new Uint8Array(0x400)).support, "not-this-game");
});

const found = findGames().find((g) => g.known.game.id === "phantasy-star-2");

test("the field script reaches each of its positions from power-on", { skip: found ? false : "no Phantasy Star II ROM found" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  assert.equal(identify(rom).support, "supported");
  const dir = resolve(import.meta.dirname, "../scripts");
  const script = JSON.parse(readFileSync(resolve(dir, "field.script.json"), "utf8")) as InputScript;
  const positions = JSON.parse(readFileSync(resolve(dir, "field.positions.json"), "utf8")) as {
    name: string;
    frame: number;
    ram: string;
  }[];
  const masks = masksPerFrame(script);
  const m = new Genesis(rom, { sound: true, battery: true });
  const last = Math.max(...positions.map((p) => p.frame));
  for (let f = 0; f < last; f++) {
    m.setButtons(0, masks[f] ?? 0);
    m.runFrame();
    for (const p of positions) if (p.frame === m.frame) assert.equal(hashes(m).ram, p.ram, `${p.name} at frame ${p.frame}`);
  }
});
