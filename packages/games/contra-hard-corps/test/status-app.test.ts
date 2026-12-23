// Contra: Hard Corps Status panel as the app runs it: taken from the games' catalogue, given the ROM
// file as stored, while the player's own Tweak code patches the machine's copy. The US panel stays
// through every combination of the Tweaks switched on and off in play; Probotector shows its one line
// through title, play, deaths and a continue, with and without its Tweaks, and its work RAM is the same
// with and without the panel. Drawing is checked on a small stand-in for the page.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { writePatch } from "../../../machine/src/patch.ts";
import { tweakPatches } from "../../../player/tweakpatch.ts";
import type { TweakPatchParts } from "../../../player/tweakpatch.ts";
import { PageHost } from "../../../standalone/pagehost.ts";
import { MemoryStore, companionStore } from "../../../standalone/routes.ts";
import { GAMES } from "../../index.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { RAM, game } from "../module.ts";
import { US_ONLY_NOTE, isUsCartridge } from "../status.ts";
import type { StatusView } from "../status.ts";
import { consoleFor, localRom } from "./roms.ts";

const known = GAMES.find((g) => g.game.id === game.id)!;
const u16 = (b: Uint8Array, a: number) => (b[a] << 8) | b[a + 1];
const hash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const COMBINATIONS = Array.from({ length: 8 }, (_, n) => HOUSE_RULES.filter((_rule, i) => n & (1 << i)).map((rule) => rule.id));

/** The machine, the player's Tweak code before every frame, and (when `watch`) the page host each 4th frame. */
async function app(rom: Uint8Array, watch = true) {
  const m = new Genesis(rom, { sound: false, version: consoleFor(rom) });
  const settings: Record<string, string> = {};
  const parts = { state: { rom, machine: m }, settings, houseRules: HOUSE_RULES, log() {}, say() {} };
  const { houseRefused, syncHouseRules } = tweakPatches(parts as unknown as TweakPatchParts);
  const context = { rom, store: companionStore(new MemoryStore(), game.id), now: () => 0 };
  const host = await PageHost.open({ id: game.id, title: game.title }, known.pagePanels!, () => {}, context, { everyMs: 0, now: () => 0 });
  const seen = new Set<string>();
  const view = () => host.latest()?.views as StatusView;
  return {
    m,
    view,
    seen,
    houseRefused,
    tweaks(on: string[]) {
      for (const rule of HOUSE_RULES) settings[`house.${rule.id}`] = on.includes(rule.id) ? "on" : "off";
    },
    run(frames: number, buttons = 0) {
      m.setButtons(0, buttons);
      for (let i = 0; i < frames; i++) {
        syncHouseRules(m);
        m.runFrame();
        if (!watch || m.frame % 4) continue;
        host.offer(m.frame, m.ram.slice());
        seen.add(JSON.stringify(view()));
      }
      m.setButtons(0, 0);
    },
  };
}
type App = Awaited<ReturnType<typeof app>>;

function start(a: App): void {
  a.run(750);
  for (const b of ["Start", "Start", "B", "A", "C", "Start", "Start", "Start", "B", "Start"]) {
    a.run(6, buttonMask(b));
    a.run(90);
  }
  for (let k = 0; k < 60; k++) {
    a.run(4, buttonMask("B"));
    a.run(26);
    if (u16(a.m.ram, RAM.stage) === 0x0c00 && u16(a.m.ram, RAM.p1X) > 0) break;
  }
  a.run(200);
}

const usRom = localRom("US");
const euRom = localRom("Europe");

test("US: a patched copy is not taken for the stored file, which is all the app hands over", { skip: usRom ? false : "no US ROM" }, () => {
  for (const on of COMBINATIONS) {
    const copy = usRom!.slice();
    for (const rule of HOUSE_RULES) if (on.includes(rule.id)) writePatch(copy, rule.patchFor!(usRom!)!, true);
    assert.equal(isUsCartridge(copy), on.length === 0, on.join("+") || "plain");
  }
});

test("US: the panel stays while every combination of Tweaks goes on and off in play", { skip: usRom ? false : "no US ROM" }, async () => {
  const a = await app(usRom!);
  const before = hash(usRom!);
  start(a);
  for (const on of [...COMBINATIONS, []]) {
    a.tweaks(on);
    a.run(12);
    assert.equal(a.houseRefused.size, 0);
    for (const rule of HOUSE_RULES) assert.equal(a.m.hasPatch(rule.patch.id), on.includes(rule.id), `${rule.id} in ${on.join("+")}`);
    assert.equal(a.view().scene, "play", on.join("+") || "plain");
  }
  assert.equal(hash(usRom!), before, "the ROM the panel was given is never the patched one");
});

for (const on of [[], HOUSE_RULES.map((rule) => rule.id)]) {
  const name = on.length ? "all its Tweaks" : "no Tweak";
  test(`Probotector with ${name}: one line through title, play, deaths and a continue; same work RAM`, {
    skip: euRom ? false : "no Europe ROM",
  }, async () => {
    const played = async (watch: boolean) => {
      const a = await app(euRom!, watch);
      a.tweaks(on);
      start(a);
      assert.equal(a.m.ram[RAM.p1Lives], 3, "in play");
      let zeroAt = -1;
      let lowest = 3;
      for (let f = 0; f < 12000; f++) {
        const lives = a.m.ram[RAM.p1Lives];
        lowest = Math.min(lowest, lives);
        if (lives > 0 && zeroAt === -1) a.run(1, buttonMask("Right"));
        else {
          if (zeroAt === -1) zeroAt = f;
          const since = f - zeroAt;
          a.run(1, since > 120 && since % 60 < 6 ? buttonMask(since % 120 < 60 ? "Start" : "B") : 0);
          if (a.m.ram[RAM.p1Lives] === 3) break;
        }
      }
      assert.equal(lowest, 0, "lost every life");
      assert.equal(a.m.ram[RAM.p1Lives], 3, "continued");
      assert.equal(u16(a.m.ram, RAM.continuesWord), on.length ? 5 : 4, "the continue counter, as the Tweak says");
      assert.equal(a.houseRefused.size, 0);
      return a;
    };
    const watched = await played(true);
    assert.deepEqual([...watched.seen], [JSON.stringify({ scene: "other", note: US_ONLY_NOTE })]);
    const bare = await played(false);
    assert.equal(watched.m.frame, bare.m.frame);
    assert.equal(hash(watched.m.ram), hash(bare.m.ram));
  });
}

/** Just enough of a page for the panel's draw. */
class Part {
  className = "";
  title = "";
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  children: (Part | string)[] = [];
  tag: string;
  constructor(tag: string) {
    this.tag = tag;
  }
  set textContent(text: string) {
    this.children = [text];
  }
  get textContent(): string {
    return this.children.map((c) => (typeof c === "string" ? c : c.textContent)).join("|");
  }
  append(...parts: (Part | string)[]) {
    this.children.push(...parts);
  }
  replaceChildren(...parts: Part[]) {
    this.children = parts;
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  querySelector(selector: string): Part | null {
    for (const c of this.children) {
      if (typeof c === "string") continue;
      const found = c.className.split(" ").includes(selector.slice(1)) ? c : c.querySelector(selector);
      if (found) return found;
    }
    return null;
  }
}

test("the catalogue's panel draws the player on the US version and one line on Probotector", {
  skip: usRom && euRom ? false : "needs both ROMs",
}, async (t) => {
  const page = globalThis as { document?: unknown };
  const had = page.document;
  page.document = { createElement: (tag: string) => new Part(tag) };
  t.after(() => (page.document = had));
  const panels = known.pagePanels!;
  assert.deepEqual(
    panels.panels.map((p) => [p.id, p.title]),
    [["status", "Status"]],
  );
  const drawn = async (rom: Uint8Array) => {
    const a = await app(rom);
    start(a);
    const root = new Part("div");
    panels.panels[0].draw(root as unknown as HTMLElement, a.view(), { width: 1280, height: 960, mm: 8.13 });
    return root.textContent;
  };
  const us = await drawn(usRom!);
  assert.match(us, /1P\|Ray\|Lives\|2\|Weapons\|A\|Bombs\|0/);
  assert.match(us, /Continues left\|5/);
  assert.equal(await drawn(euRom!), US_ONLY_NOTE);
});
