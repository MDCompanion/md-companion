import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis, buttonMask } from "../../machine/src/genesis.ts";
import { readCartridge } from "../../machine/src/cartridge.ts";
import { resolveConsole, versionRegister } from "../../machine/src/game.ts";
import { findGames } from "../library.ts";
import { cartridgeImage } from "../romfile.ts";
import { NameEntry, forceGrid, letters } from "../shared/nameentry.ts";
import { OPENING } from "../beyond-oasis/opening.ts";
import { NEW_ADVENTURE_HOLDS } from "../shining-in-the-darkness/bot/reach.ts";
import { decodeName, NAME_ADDR } from "../shining-in-the-darkness/panels.ts";

const idle = { buttons: 0, any: false };

test("a pad press, a time jump or leaving the name screen cancels queued input", () => {
  const grid = forceGrid(0, 0, 7, 0, 0);
  let ready = true;
  const session = new NameEntry({ ...grid, read: () => (ready ? { x: 0, y: 0, text: "" } : null) });
  const m = { frame: 10 } as Genesis;
  for (const stop of ["pad", "rewind", "closed", "cancel"]) {
    session.typeText(m, "JADE");
    ready = stop !== "closed";
    if (stop === "rewind") m.frame -= 2;
    if (stop === "cancel") session.cancel();
    assert.equal(session.pad(m, { buttons: 0, any: stop === "pad" }), 0);
    ready = true;
    for (let f = 0; f < 20; f++) {
      m.frame++;
      assert.equal(session.pad(m, idle), 0);
    }
  }
  assert.deepEqual(session.typeText(m, "☀"), { dropped: "☀" });
  assert.equal(session.pad(m, idle), 0);
});

const copies = findGames();
const cases = [
  ["shining-force-2", "Nox7ZeD", 0xe800],
  ["shining-force", "Sky", 0x9c92],
  ["shining-in-the-darkness", "NORTH", NAME_ADDR],
  ["beyond-oasis", "ZYX", 0xd7b],
  ["theme-park", "NOVA SKY", 0x20dc],
] as const;

for (const [id, name, address] of cases) {
  const found = copies.find((c) => c.known.game.id === id);
  const verified = (found?.copies ?? []).filter((c) => c.identity.support === "supported");
  const here = verified.length || found?.identity.support !== "supported" ? verified : [found];
  // Beyond Oasis's six versions each have their own name screen; the others' entry is for one version.
  for (const copy of id === "beyond-oasis" && here.length ? here : [here[0]]) {
    const file = copy?.path;
    const which = id === "beyond-oasis" && copy ? `${id} (${copy.identity.version})` : id;
    test(which + " accepts a typed name from power-on using only pad input", { skip: !file }, () => {
      const game = found!.known.game;
      const rom = cartridgeImage(new Uint8Array(readFileSync(file!)));
      // The console the player would choose: a European cartridge stops at a notice on an American one.
      const version = versionRegister(resolveConsole(game.region?.(rom), readCartridge(rom, game.cartridge).regions, undefined));
      const m = new Genesis(rom, { sound: true, battery: true, sixButton: game.sixButton, version });
      const other = rom.slice();
      other[other.length - 1] ^= 1;
      assert.equal(game.menuInput!.open(other), null, "unknown revision");
      const session = game.menuInput!.open(rom)!;
      assert.ok(session);
      const tick = (mask: number) => {
        m.setButtons(0, mask);
        m.runFrame();
      };
      const run = (frames: number, key = "") => {
        const mask = key ? buttonMask(key) : 0;
        for (let i = 0; i < frames; i++) tick(mask);
      };
      assert.equal(session.typingPrompt!(m), null);
      // Stop each game's opening route on the first name grid, with fresh in-memory save RAM.
      if (id === "shining-force-2") {
        run(295);
        for (const wait of [145, 150, 151]) {
          run(3, "Start");
          run(wait);
        }
        for (let i = 0; i < 18; i++) {
          run(3, "A");
          run(42);
        }
      } else if (id === "shining-force") {
        run(600);
        for (let i = 0; i < 20; i++) {
          run(8, "Start");
          run(50);
        }
        for (let i = 0; i < 60 && !m.ram[address]; i++) {
          run(8, "C");
          run(50);
        }
        run(60);
      } else if (id === "theme-park") {
        run(180);
        for (let i = 0; i < 2; i++) {
          run(10, "Start");
          run(140);
        }
        run(10, "A");
        run(100);
      } else {
        const route = id === "beyond-oasis" ? OPENING.slice(0, 7) : NEW_ADVENTURE_HOLDS.slice(0, 19);
        for (const [n, key] of route) run(n, key);
      }
      const prompt = session.typingPrompt!(m);
      assert.ok(prompt);
      if (id === "shining-force-2") assert.equal(prompt.text, "A");
      assert.deepEqual(session.typeText!(m, name), { dropped: "" });
      let lastPress = 0;
      for (let f = 0; f < 1300; f++) {
        const mask = session.pad(m, idle, null);
        if (mask) lastPress = f;
        tick(mask);
        if (f - lastPress > 65) break;
      }
      assert.deepEqual(session.takeNotes(), []);
      assert.equal(id === "shining-in-the-darkness" ? decodeName(m.ram, address) : letters(m.ram, address, name.length), name);
      if (id === "theme-park") assert.equal(session.typingPrompt!(m)?.text, name);
      else assert.equal(session.typingPrompt!(m), null);
    });
  }
}
