// The field and save scripts reach their positions from power-on (needs the ROM).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { InputScript } from "../../../machine/src/script.ts";
import { findGames } from "../../library.ts";
import { hashes } from "../tools/fields.ts";

const found = findGames().find((g) => g.known.game.id === "phantasy-star-3");

function replay(rom: Uint8Array, script: InputScript, positions: { name: string; frame: number; ram: string }[]): void {
  const masks = new Uint16Array(script.frames + 1);
  const resets = new Set<number>();
  for (const e of script.events) {
    if (e.buttons === "reset") {
      resets.add(e.at);
      continue;
    }
    const mask = buttonMask(e.buttons);
    for (let f = e.at; f < e.at + e.hold && f < script.frames; f++) masks[f] |= mask;
  }
  const left = new Float32Array(4096);
  const right = new Float32Array(4096);
  let m = new Genesis(rom, { sound: true, battery: true });
  let base = 0;
  const byFrame = new Map<number, typeof positions>();
  for (const p of positions) byFrame.set(p.frame, [...(byFrame.get(p.frame) ?? []), p]);
  for (let t = 0; t <= script.frames; t++) {
    for (const p of byFrame.get(t) ?? []) assert.equal(hashes(m).ram, p.ram, `${p.name} at frame ${p.frame}`);
    if (t === script.frames) break;
    if (resets.has(t)) {
      const keep = m.battery ? m.battery.slice() : true;
      m = new Genesis(rom, { sound: true, battery: keep });
      base = t;
    }
    m.setButtons(0, masks[t] ?? 0);
    m.runFrame();
    if (m.sound) m.sound.drain(left, right);
    if (m.frame + base !== t + 1) assert.fail(`frame count out of step at ${t}`);
  }
}

for (const name of ["field", "save"]) {
  test(`the ${name} script reaches each of its positions from power-on`, { skip: found ? false : "no Phantasy Star III ROM found" }, () => {
    const rom = new Uint8Array(readFileSync(found!.path));
    const dir = resolve(import.meta.dirname, "../scripts");
    const script = JSON.parse(readFileSync(resolve(dir, `${name}.script.json`), "utf8")) as InputScript;
    const positions = JSON.parse(readFileSync(resolve(dir, `${name}.positions.json`), "utf8")) as {
      name: string;
      frame: number;
      ram: string;
    }[];
    replay(rom, script, positions);
  });
}
