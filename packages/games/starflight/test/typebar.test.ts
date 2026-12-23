// The typing box for the system's on-screen keyboard, Starflight's side: the prompt
// the session reports (MenuSession.typingPrompt) and the whole text it types with the game's own
// buttons (MenuSession.typeText). Pure parts with invented values; with local game files (skipped
// without them): a ship's name and a Trade Depot amount typed through the session on the running
// game, by buttons only. Battery memory stays in the machine: nothing is written to disk.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { cartridgeImage } from "../../romfile.ts";
import { type MenuSession, menuInput } from "../menuinput.ts";
import { GameMenus } from "../menus.ts";
import { game } from "../module.ts";
import { Pilot } from "../pilot.ts";
import { pilotKnows } from "../pilot-read.ts";
import { PICKER_ROW, nameFromText, placesToWrite, readPrompt } from "../typist.ts";
import { ownRomFile } from "./ownfiles.ts";
import { localPath } from "../../shared/localdata.ts";

test("a typed name as the game holds names: capitals and spaces, 8 places, the rest dropped", () => {
  assert.deepEqual(nameFromText(PICKER_ROW, "Nova 7x!"), { name: "NOVA X", dropped: "7!" });
  assert.deepEqual(nameFromText(PICKER_ROW, "enterprise"), { name: "ENTERPRI", dropped: "se" });
  assert.deepEqual(nameFromText(PICKER_ROW, "<>"), { name: "", dropped: "<>" });
  // Only the places up to the last that changes are written.
  assert.equal(placesToWrite("NOVA    ", "NOVA"), 0);
  assert.equal(placesToWrite("NOVAKING", "NOVA"), 8);
  assert.equal(placesToWrite("ZOE     ", "ZED"), 3);
  assert.equal(placesToWrite("        ", ""), 0);
});

// ---- the running game (local game files)

const file = ownRomFile();
const rom = file ? cartridgeImage(file) : null;
const position = (name: string) => join(localPath("runtime/dev"), `starflight_${name}.state`);
const have = (...names: string[]) =>
  !rom ? "needs a ROM in the library" : names.find((n) => !existsSync(position(n))) ? "needs local/runtime/dev/starflight_*.state" : false;
const NONE = { buttons: 0, any: false };
const UP = 1;

function boot(name: string): Genesis {
  const m = new Genesis(rom!, { cartridge: readCartridge(rom!, game.cartridge), battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(position(name)))) as MachineState);
  for (let i = 0; i < 8; i++) m.runFrame();
  return m;
}
/** The session's presses, as the player gives them before every frame, until it has none (and a little after). */
function play(m: Genesis, session: MenuSession, limit = 4000, settle = 60): number {
  let f = 0;
  for (; f < limit && session.busy; f++) {
    m.setButtons(0, session.pad(m, NONE, null));
    m.runFrame();
  }
  for (let i = 0; i < settle; i++) {
    m.setButtons(0, session.pad(m, NONE, null));
    m.runFrame();
  }
  m.setButtons(0, 0);
  return f;
}
const ascii = (m: Genesis, a: number, n = 8) => String.fromCharCode(...m.ram.slice(a, a + n));

test("on the game: the three name prompts are offered with their labels, and a typed name replaces the one there", {
  skip: have("name_title", "name_crew", "name_ship"),
}, () => {
  const labels: Record<string, string> = { name_title: "Captain's name", name_crew: "Crew member's name", name_ship: "Ship's name" };
  for (const name of ["name_title", "name_crew", "name_ship"]) {
    const m = boot(name);
    const session = menuInput.open(m.rom) as MenuSession;
    const prompt = session.typingPrompt(m);
    assert.ok(prompt, name);
    assert.equal(prompt.kind, "name");
    assert.equal(prompt.label, labels[name]);
    assert.equal(prompt.maxLength, 8);
    assert.equal(prompt.chars, "ABCDEFGHIJKLMNOPQRSTUVWXYZ ");
    // Whatever the game holds first is written over: twice, so a longer name is replaced by a shorter.
    assert.deepEqual(session.typeText(m, "Enterprise"), { dropped: "se" });
    play(m, session);
    if (readPrompt(m.ram)) assert.fail(`${name}: the prompt should have closed; notes ${session.takeNotes().join(" | ")}`);
    assert.equal(session.nameTypist.lastStop, "", name);
    assert.deepEqual(session.takeNotes(), [], name);
    assert.equal(session.typingPrompt(m), null, `${name}: no prompt once the name is taken`);
    if (name === "name_title") assert.equal(ascii(m, 0xc498), "ENTERPRI");
    if (name === "name_ship") assert.equal(ascii(m, 0x95cf), "ENTERPRI");
  }
});

test("on the game: a shorter name over a longer one leaves no old letters, and the player's press stops it", {
  skip: have("name_ship"),
}, () => {
  const m = boot("name_ship");
  const session = menuInput.open(m.rom) as MenuSession;
  // First fill the name with letters by the session itself, without finishing it.
  const p = readPrompt(m.ram)!;
  session.nameTypist.replace(p, "ABCDEFGH");
  play(m, session);
  assert.equal(readPrompt(m.ram)!.text, "ABCDEFGH");
  session.typeText(m, "Nova");
  play(m, session);
  assert.equal(readPrompt(m.ram), null);
  assert.equal(ascii(m, 0x95cf), "NOVA    ");
  // An empty box sends nothing and says so.
  const m2 = boot("name_ship");
  const s2 = menuInput.open(m2.rom) as MenuSession;
  s2.typeText(m2, "  ");
  assert.equal(s2.busy, false);
  assert.deepEqual(s2.takeNotes(), ["Type a name first."]);
  // The player's own press.
  s2.typeText(m2, "Zed");
  m2.setButtons(0, s2.pad(m2, NONE, null));
  m2.runFrame();
  assert.equal(s2.pad(m2, { buttons: 4, any: true }, null), 0);
  assert.equal(s2.busy, false);
  assert.match(s2.takeNotes().join(" "), /you pressed a button/);
});

/** From the corridor into the Trade Depot, Buy, and the first row's amount entry, by buttons only (as test/amounts.test.ts). */
function amountEntry(): { m: Genesis; session: MenuSession; menus: GameMenus } {
  const m = new Genesis(rom!, { cartridge: readCartridge(rom!, game.cartridge), battery: true });
  m.restore(decodeState(new Uint8Array(readFileSync(position("corridor_ready_to_launch")))) as MachineState);
  const frame = (buttons: number) => {
    m.setButtons(0, buttons);
    m.runFrame();
  };
  const menus = new GameMenus(m.rom);
  const pilot = new Pilot(pilotKnows(m.rom));
  pilot.ask({ on: "pilot", do: "door", id: "trade" });
  for (let f = 0; f < 1500 && (f === 0 || pilot.state === "working"); f++) frame(pilot.pad(m.ram, NONE));
  for (let f = 0; f < 10; f++) frame(0);
  for (let f = 0; f < 6; f++) frame(UP);
  for (let f = 0; f < 600 && !menus.read(m); f++) frame(0);
  const session = menuInput.open(m.rom) as MenuSession;
  assert.equal(session.key(m, 1), true); // Buy
  play(m, session, 900, 30);
  assert.equal(session.typingPrompt(m), null, "a list is no typing prompt");
  assert.equal(session.key(m, 1), true); // the first row
  play(m, session, 900, 30);
  return { m, session, menus };
}

test("on the game: the Trade Depot's amount is offered as a number, and a typed amount is reached and bought", {
  skip: have("corridor_ready_to_launch"),
}, () => {
  const { m, session, menus } = amountEntry();
  const prompt = session.typingPrompt(m);
  assert.ok(prompt);
  assert.equal(prompt.kind, "amount");
  assert.equal(prompt.label, "Amount to buy");
  assert.match(prompt.hint ?? "", /The most here is/);
  const most = session.amountEntry(m)!.max;
  // "1,2.5x": the comma is the point, the second point and the letter are dropped.
  assert.deepEqual(session.typeText(m, "1,2.5x"), { dropped: ".5x" });
  session.takeNotes();
  play(m, session, 900, 30);
  assert.equal(session.amountEntry(m), null, "taken");
  assert.equal(menus.read(m)?.id, "starport.buy");
  assert.equal(session.key(m, 1), true);
  play(m, session, 900, 30);
  assert.equal(session.amountEntry(m)!.max, most - 12, "1.2 bought");
  // Above the most: nothing is taken, the entry stays open and a line says why.
  session.takeNotes();
  session.typeText(m, "999.9");
  play(m, session, 900, 30);
  assert.ok(session.amountEntry(m), "still open");
  assert.match(session.takeNotes().join(" "), /The most here is/);
});
