// Contra: Hard Corps Status panel: pure view checks, cartridge gating through the actual panel
// entry point (pagePanels.open and PageHost.open) for US, European Probotector and unidentified
// images (including with Tweaks enabled), and live checks by scripted button presses from power-on:
// title and attract demo, all four US characters, a weapon pick-up, death, continue, 2P join/leave,
// and identical work RAM with and without the panel.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { computeChecksum } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { writePatch } from "../../../machine/src/patch.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { PageHost } from "../../../standalone/pagehost.ts";
import type { ViewsMessage } from "../../../standalone/panelchannel.ts";
import { MemoryStore, companionStore } from "../../../standalone/routes.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { FACTS, RAM, game, identify } from "../module.ts";
import { DEMO, GAME_STEP, STAGE_MENUS, US_ONLY_NOTE, isUsCartridge, pagePanels, status } from "../status.ts";
import type { StatusView } from "../status.ts";
import { consoleFor, localRom } from "./roms.ts";

const u16 = (b: Uint8Array, a: number) => (b[a] << 8) | b[a + 1];
const hash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

function play(v: StatusView) {
  assert.equal(v.scene, "play", `expected play, got ${JSON.stringify(v)}`);
  return v as Extract<StatusView, { scene: "play" }>;
}

function sampleGameplayRam(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram[GAME_STEP + 1] = 0x0d;
  ram[0xfa48] = 0x0c;
  ram[RAM.p1Lives] = 3;
  ram[RAM.p1Character] = 2;
  ram[RAM.p1Weapons] = 4;
  ram[RAM.p1Weapons + 1] = 0x11;
  ram[RAM.p1HitPoints] = 3;
  ram[RAM.p1MaxHitPoints] = 3;
  ram[RAM.continuesWord + 1] = 6;
  return ram;
}

async function hostView(rom: Uint8Array, ram: Uint8Array): Promise<StatusView> {
  const posted: ViewsMessage[] = [];
  const store = companionStore(new MemoryStore(), game.id);
  const host = await PageHost.open(
    { id: game.id, title: game.title },
    pagePanels,
    (m) => {
      if (m.kind === "views") posted.push(m);
    },
    { rom, store, now: () => 0 },
    { everyMs: 0, now: () => 0 },
  );
  host.offer(4, ram);
  assert.equal(posted.length, 1);
  return posted[0].views as StatusView;
}

/** A 2 MB synthetic image carrying a US Contra: Hard Corps header and valid checksum (not the real ROM). */
function syntheticUsHeaderRom(): Uint8Array {
  const rom = new Uint8Array(FACTS.romSize);
  const put = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) rom[at + i] = text.charCodeAt(i);
  };
  put(0x100, "SEGA GENESIS    ");
  put(0x180, "GM T-95106-00");
  put(0x1f0, "UJ ");
  const sum = computeChecksum(rom);
  rom[0x18e] = sum >> 8;
  rom[0x18f] = sum & 0xff;
  return rom;
}

test("contra-hard-corps status: menus, demo and briefing give one line; a game gives each player", () => {
  const ram = new Uint8Array(0x10000);
  assert.equal(status(ram).scene, "other");
  ram[0xfa48] = 0x0c; // the demo: stage set, players filled, the same step as a game
  ram[GAME_STEP + 1] = 0x0d;
  ram[DEMO] = 1;
  ram[RAM.p1Lives] = 3;
  ram[RAM.p1Weapons + 1] = 0x01;
  assert.equal(status(ram).scene, "other");
  ram[DEMO] = 0;
  ram[0xfa48] = STAGE_MENUS >> 8;
  assert.equal(status(ram).scene, "other");
  const active = sampleGameplayRam();
  const v = play(status(active));
  assert.equal(v.continues, 5);
  assert.deepEqual(v.players, [
    {
      player: 1,
      character: "Brad Fang",
      lives: 2,
      weapons: [
        { box: "A", held: false },
        { box: "D", held: true },
      ],
      bombs: { count: 0, held: false },
    },
  ]);
  assert.equal(pagePanels.panels[0].id, "status");
  assert.equal(typeof pagePanels.open, "function");
});

test("made-up memory: every filled box, either weapon of box A, the bomb, and the last life", () => {
  const ram = sampleGameplayRam();
  ram[RAM.p1Lives] = 1;
  ram[RAM.p1Bombs] = 7;
  const boxes = (owned: number, slot: number) => {
    ram[RAM.p1Weapons + 1] = owned;
    ram[RAM.p1Weapons] = slot;
    const p = play(status(ram)).players[0];
    assert.equal(p.lives, 0, "on the last life the game's screen shows 00, and he stays on the panel");
    return `${p.weapons.map((w) => (w.held ? `[${w.box}]` : w.box)).join(" ")} bombs ${p.bombs.held ? "[" : ""}${p.bombs.count}`;
  };
  assert.equal(boxes(0b000001, 0), "[A] bombs 7");
  assert.equal(boxes(0b000010, 1), "[A] bombs 7");
  assert.equal(boxes(0b111101, 2), "A [B] C D bombs 7");
  assert.equal(boxes(0b111110, 3), "A B [C] D bombs 7");
  assert.equal(boxes(0b111101, 4), "A B C [D] bombs 7");
  assert.equal(boxes(0b111101, 5), "A B C D bombs [7");
});

test("made-up memory: a stage that loads or ends keeps the players; the title, menus and endings show none", () => {
  const ram = sampleGameplayRam();
  const at = (step: number) => {
    ram[GAME_STEP + 1] = step;
    return status(ram).scene;
  };
  for (const step of [0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x13]) assert.equal(at(step), "play", `step ${step}`);
  for (const step of [0x00, 0x01, 0x04, 0x05, 0x07, 0x11, 0x14, 0x15, 0x17]) assert.equal(at(step), "other", `step ${step}`);
});

test("contra-hard-corps status: unidentified images get the US-only message through the panel entry point", async () => {
  const ram = sampleGameplayRam();
  const synthetic = syntheticUsHeaderRom();
  assert.equal(identify(synthetic).support, "known-unverified");
  assert.equal(identify(synthetic).version, "US");

  const cases: { label: string; rom: Uint8Array | null }[] = [
    { label: "null ROM", rom: null },
    { label: "empty image", rom: new Uint8Array(0) },
    { label: "unrelated short image", rom: new Uint8Array(0x400) },
    { label: "unverified US-header synthetic image", rom: synthetic },
  ];

  for (const { label, rom } of cases) {
    assert.equal(isUsCartridge(rom), false, label);
    const logic = pagePanels.open!({ rom, kept: {}, keep() {} });
    assert.deepEqual(logic.observe(ram, 4), { scene: "other", note: US_ONLY_NOTE }, `open: ${label}`);
    if (rom) {
      assert.deepEqual(await hostView(rom, ram), { scene: "other", note: US_ONLY_NOTE }, `PageHost: ${label}`);
    }
  }
});

const SEQ = ["Start", "Start", "B", "A", "C", "Start", "Start", "Start", "B", "Start"];

interface Rig {
  m: Genesis;
  run(frames: number, b0?: number, b1?: number): void;
  view(): StatusView;
}

/** Power-on with views read through pagePanels.open every frame (or never, when `watch` is false). */
function rig(rom: Uint8Array, patches: RomPatch[] = [], watch = true): Rig {
  const m = new Genesis(rom, { sound: false, version: consoleFor(rom) });
  for (const p of patches) assert.equal(m.applyPatch(p), "done");
  const logic = pagePanels.open!({ rom, kept: {}, keep() {} });
  let last: StatusView = logic.observe(m.ram, 0);
  return {
    m,
    run(frames, b0 = 0, b1 = 0) {
      m.setButtons(0, b0);
      m.setButtons(1, b1);
      for (let i = 0; i < frames; i++) {
        m.runFrame();
        if (watch) last = logic.observe(m.ram, m.frame);
      }
      m.setButtons(0, 0);
      m.setButtons(1, 0);
    },
    view: () => last,
  };
}

/** From power-on to stage 1 with the character `rights` presses of Right along the choice. */
function start(r: Rig, rights: number): void {
  r.run(750);
  for (let i = 0; i < SEQ.length; i++) {
    if (i === 7)
      for (let k = 0; k < rights; k++) {
        r.run(6, buttonMask("Right"));
        r.run(30);
      }
    r.run(6, buttonMask(SEQ[i]));
    r.run(90);
    assert.equal(r.view().scene, "other", `menu step ${i}`);
  }
  for (let k = 0; k < 60; k++) {
    r.run(4, buttonMask("B"));
    r.run(26);
    if (u16(r.m.ram, RAM.stage) === 0x0c00 && u16(r.m.ram, RAM.p1X) > 0) break;
  }
  r.run(200);
}

const usRom = localRom("US");
const skipUs = usRom ? false : "no Contra: Hard Corps (US) ROM";

test("US: the panel accepts the stored US file and nothing else, since the app never hands over a patched copy", {
  skip: skipUs,
}, async () => {
  const rom = usRom!;
  const ram = sampleGameplayRam();

  assert.equal(isUsCartridge(rom), true);
  assert.equal(play(await hostView(rom, ram)).players[0].character, "Brad Fang");

  // Tweaks change the machine's own copy only, and leave the stored file as it was.
  const before = hash(rom);
  const m = new Genesis(rom, { sound: false, version: consoleFor(rom) });
  for (const rule of HOUSE_RULES) assert.equal(m.applyPatch(rule.patchFor!(rom)!), "done", rule.id);
  assert.equal(hash(rom), before);
  assert.equal(isUsCartridge(rom), true, "with all three Tweaks on");

  // Any changed byte turns the US image into an unidentified one.
  const altered = rom.slice();
  altered[0x400] ^= 0xff;
  assert.equal(isUsCartridge(altered), false);
  assert.deepEqual(await hostView(altered, ram), { scene: "other", note: US_ONLY_NOTE });
});

test("US: the title and the attract demo never show as a game", { skip: skipUs }, () => {
  const r = rig(usRom!);
  let demoFrames = 0;
  for (let f = 0; f < 3300; f++) {
    r.run(1);
    assert.equal(r.view().scene, "other", `frame ${f}`);
    if (u16(r.m.ram, RAM.stage) === 0x0c00 && r.m.ram[RAM.p1Lives] > 0) demoFrames++;
  }
  assert.ok(demoFrames > 600, `the demo filled the players' memory (${demoFrames} frames)`);
});

test("US: each character is named as chosen", { skip: skipUs }, () => {
  const names = ["Ray", "Sheena", "Brad Fang", "Browny"];
  for (let n = 0; n < 4; n++) {
    const r = rig(usRom!);
    start(r, n);
    const v = play(r.view());
    assert.equal(v.players.length, 1);
    assert.deepEqual(v.players[0], {
      player: 1,
      character: names[n],
      lives: 2,
      weapons: [{ box: "A", held: true }],
      bombs: { count: 0, held: false },
    });
    assert.equal(v.players[0].weapons.filter((w) => w.held).length, 1, "one weapon in hand");
    assert.equal(v.continues, 5);
  }
});

test("US: a weapon picked up, a death and a continue", { skip: skipUs }, () => {
  const r = rig(usRom!);
  start(r, 0);
  const v0 = play(r.view());
  assert.deepEqual(v0.players[0].weapons, [{ box: "A", held: true }]);
  let picked: StatusView | null = null;
  let died: StatusView | null = null;
  for (let f = 0; f < 3000 && !died; f++) {
    let btn = buttonMask("Right");
    if (!picked) {
      btn |= buttonMask("B");
      if (u16(r.m.ram, RAM.camX) >= 1570) {
        btn = buttonMask("B") | (f % 40 < 20 ? buttonMask("Right+Up") : buttonMask("Right"));
        if (f % 55 < 10) btn |= buttonMask("C");
      }
    }
    r.run(1, btn);
    const v = r.view();
    if (v.scene !== "play") continue;
    if (!picked && v.players[0].weapons.length > 1) picked = v;
    else if (picked && v.players[0].lives < play(picked).players[0].lives) died = v;
  }
  assert.ok(picked, "picked up a weapon");
  const p = play(picked).players[0];
  assert.deepEqual(p.weapons, [
    { box: "A", held: false },
    { box: "D", held: true },
  ]);
  assert.ok(died, "died after the pick-up");
  assert.deepEqual(play(died).players[0].weapons, [{ box: "A", held: true }], "the weapon in hand is lost");
  assert.equal(play(died).players[0].lives, p.lives - 1);

  // Run on until the last life goes, then continue.
  let sawOut = false;
  let zeroAt = -1;
  for (let f = 0; f < 4000; f++) {
    const lives = r.m.ram[RAM.p1Lives];
    if (lives > 0 && zeroAt === -1) r.run(1, buttonMask("Right"));
    else {
      if (zeroAt === -1) zeroAt = f;
      const since = f - zeroAt;
      r.run(1, since > 120 && since % 60 < 6 ? (since % 120 < 60 ? buttonMask("Start") : buttonMask("B")) : 0);
      if (r.view().scene === "other") sawOut = true;
      if (r.m.ram[RAM.p1Lives] === 3) break;
    }
  }
  assert.ok(sawOut, "no player card while nobody is in the game");
  const after = play(r.view());
  assert.equal(after.players[0].lives, 2, "continued");
  assert.equal(after.continues, 4, "one continue spent");
});

test("US: a second player joins and leaves, and the panel leaves work RAM unchanged", { skip: skipUs }, () => {
  const script = (r: Rig) => {
    start(r, 2);
    // Player 2 presses Start until he is in (the game takes him only at some moments).
    for (let k = 0; k < 40 && r.m.ram[RAM.p2Lives] === 0; k++) {
      r.run(6, 0, buttonMask("Start"));
      r.run(30);
    }
    r.run(60);
  };
  const r = rig(usRom!);
  script(r);
  const v = play(r.view());
  assert.deepEqual(
    v.players.map((p) => [p.player, p.character, p.lives]),
    [
      [1, "Brad Fang", 1],
      [2, "Ray", 0],
    ],
  );
  // Player 2 walks right with his one life until he is out.
  let left = false;
  for (let f = 0; f < 2400 && !left; f++) {
    r.run(1, 0, buttonMask("Right"));
    const w = r.view();
    if (w.scene === "play" && w.players.length === 1 && w.players[0].player === 1) left = true;
  }
  assert.ok(left, "player 2 leaves the panel when he is out");

  // The same scripted presses without the panel reading memory give identical work RAM.
  const bare = rig(usRom!, [], false);
  script(bare);
  for (let f = 0; f < 600; f++) bare.run(1, 0, buttonMask("Right"));
  const watched = rig(usRom!);
  script(watched);
  for (let f = 0; f < 600; f++) watched.run(1, 0, buttonMask("Right"));
  assert.equal(hash(watched.m.ram), hash(bare.m.ram), "work RAM identical with and without the panel");
});

test("US: with the Life bar Tweak a hit changes nothing on the panel, which shows no life bar", { skip: skipUs }, () => {
  // Nothing the panel reads tells that the Tweak is on before the first hit, so the game's own screen shows the bar.
  const r = rig(usRom!, [HOUSE_RULES.find((h) => h.id === "life-bar")!.patchFor!(usRom!)!]);
  start(r, 1);
  const fresh = play(r.view());
  assert.equal(fresh.players[0].character, "Sheena");
  for (let f = 0; f < 1200 && r.m.ram[RAM.p1HitPoints] === 3; f++) r.run(1, buttonMask("Right"));
  assert.equal(r.m.ram[RAM.p1HitPoints], 2, "one of three hits taken");
  assert.deepEqual(r.view(), fresh);
});

const euRom = localRom("Europe");
const skipEu = euRom ? false : "no Contra: Hard Corps (Europe) ROM";

test("Europe (Probotector): recognised as Probotector, panel shows US-only message in play and with Tweaks, RAM unchanged", {
  skip: skipEu,
}, async () => {
  const rom = euRom!;
  const id = identify(rom);
  assert.equal(id.support, "supported");
  assert.equal(id.version, "Europe (Probotector)");
  assert.equal(isUsCartridge(rom), false);

  // Even with all three European Tweaks applied, Probotector stays gated out of the US Status panel.
  const allEuPatched = rom.slice();
  for (const rule of HOUSE_RULES) {
    const patch = rule.patchFor!(rom)!;
    assert.ok(patch, `${rule.id} fits Probotector`);
    writePatch(allEuPatched, patch, true);
  }
  assert.equal(isUsCartridge(allEuPatched), false);
  assert.deepEqual(await hostView(rom, sampleGameplayRam()), { scene: "other", note: US_ONLY_NOTE });
  assert.deepEqual(await hostView(allEuPatched, sampleGameplayRam()), { scene: "other", note: US_ONLY_NOTE });

  // Scripted button presses into Stage 1 gameplay: Status stays on the US-only message throughout.
  const watched = rig(rom);
  start(watched, 0);
  assert.equal(u16(watched.m.ram, RAM.stage), 0x0c00, "Probotector reached Stage 1");
  assert.equal(watched.m.ram[RAM.p1Lives], 3);
  assert.deepEqual(watched.view(), { scene: "other", note: US_ONLY_NOTE });
  for (let f = 0; f < 300; f++) {
    watched.run(1, buttonMask("Right"));
    assert.deepEqual(watched.view(), { scene: "other", note: US_ONLY_NOTE });
  }
  assert.deepEqual(await hostView(rom, watched.m.ram), { scene: "other", note: US_ONLY_NOTE });

  // Work RAM is identical with and without the panel watching Probotector.
  const bare = rig(rom, [], false);
  start(bare, 0);
  for (let f = 0; f < 300; f++) bare.run(1, buttonMask("Right"));
  assert.equal(hash(watched.m.ram), hash(bare.m.ram), "Probotector work RAM identical with and without the panel");
});
