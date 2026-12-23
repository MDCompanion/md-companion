// The page with no server: an archive that holds several ROMs (the best taken, or the player asked)
// and taking a game out of the list (its saves kept). Invented ROMs (packages/archive/test/fakeroms.ts)
// in memory; the one test with a real ROM (Jungle Strike, from the ROM folders in local/config.json)
// is skipped when it is absent. Nothing is written anywhere but a MemoryStore.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryStore } from "../routes.ts";
import { answerPick, keepPicked, removeGame, storedGames, tagFor } from "../library.ts";
import { makeZip } from "../../archive/test/makezip.ts";
import { fakeRom, fixtureFiles, JUNGLE, SEVEN } from "../../archive/test/fakeroms.ts";
import { plainId } from "../../games/copies.ts";
import { readConfig } from "../../games/library.ts";

const files = fixtureFiles();
const seven = (name: string) => new Uint8Array(Buffer.from(SEVEN[name], "base64"));
const rolo = () => fakeRom("ROLO", 5, 0x80000, "GM T-50526 -00");
const td = new TextDecoder();

test("an archive of several versions: the recognised copy, last inside, is taken, said in one line", async () => {
  for (const [name, bytes] of [
    ["Jungle Strike.7z", seven("jungle")],
    ["Jungle Strike.zip", makeZip(files.jungle)],
  ] as const) {
    const store = new MemoryStore();
    const lines = await keepPicked(store, [{ name, bytes }]);
    assert.equal(lines.length, 1);
    assert.equal(
      lines[0].text,
      `${name}: Jungle Strike. Jungle Strike (UE).gen: a recognised copy; 2 other versions in the archive were not added`,
    );
    assert.equal(lines[0].told, true);
    const games = await storedGames(store);
    assert.deepEqual(
      games.map((g) => g.id),
      ["jungle-strike"],
    );
    assert.equal(tagFor(games[0]), "Wide view + Tweaks");
    assert.equal(games[0].copies![0].file, "Jungle Strike (UE).gen");
  }
});

test("the poor copy kept before (a plain ROM of the same archive) is replaced in the list by the better one; nothing of it is deleted", async () => {
  const store = new MemoryStore();
  const alt = files.jungle[0].data;
  await keepPicked(store, [{ name: "Jungle (1 alt).gen", bytes: alt }]);
  const poor = plainId(alt);
  await store.set(`save/${poor}/state1.bin`, new Uint8Array([1, 2]));
  assert.deepEqual(
    (await storedGames(store)).map((g) => g.title),
    ["SEGA GAME"],
  );
  const lines = await keepPicked(store, [{ name: "Jungle Strike.7z", bytes: seven("jungle") }]);
  assert.match(lines[0].text, /; it replaces SEGA GAME in your list \(saves kept\)$/);
  assert.deepEqual(
    (await storedGames(store)).map((g) => g.id),
    ["jungle-strike"],
  );
  assert.ok(await store.get(`save/${poor}/state1.bin`), "the replaced copy's save is kept");
  // Nothing is deleted without the player's Remove: the poorer copy and its record are kept, out of the list.
  assert.ok(await store.get(`rom/${poor}`), "the replaced copy's ROM is kept");
  assert.ok(await store.get(`replaced/game/${poor}`), "and its record, out of the list");
});

test("two different games in one archive: the list, recommended first; both can be added", async () => {
  const store = new MemoryStore();
  const zip = makeZip([
    { name: "Rolo.gen", data: rolo() },
    { name: "Jungle.gen", data: fakeRom("JUNGLE STRIKE", 0x23, JUNGLE.size, JUNGLE.serial) },
  ]);
  const lines = await keepPicked(store, [{ name: "two.zip", bytes: zip }]);
  assert.equal(lines.length, 1);
  const q = lines[0].pick!;
  assert.equal(lines[0].text, "two.zip holds different games: choose which to add");
  assert.deepEqual(
    q.options.map((o) => [o.title, o.recommended, o.what]),
    [
      ["Rolo to the Rescue", true, "Wide view + Tweaks"],
      ["Jungle Strike", false, "Wide view + Tweaks"],
    ],
  );
  assert.deepEqual(await storedGames(store), [], "nothing is kept before the player answers");
  const said = await answerPick(store, q, [0, 1]);
  assert.deepEqual(
    said.map((l) => l.text),
    ["Rolo.gen (from two.zip): Rolo to the Rescue", "Jungle.gen (from two.zip): Jungle Strike"],
  );
  assert.deepEqual((await storedGames(store)).map((g) => g.id).sort(), ["jungle-strike", "rolo-to-the-rescue"]);
});

test("nothing recognised, several ROMs: the list, each with the plain player's note", async () => {
  const store = new MemoryStore();
  const lines = await keepPicked(store, [{ name: "three.7z", bytes: seven("three") }]);
  assert.equal(lines[0].text, "three.7z holds ROMs no game here recognises: choose which to add");
  assert.deepEqual(
    lines[0].pick!.options.map((o) => [o.title, o.what]),
    [
      ["INVENTED A", "Plays without wide view or Tweaks"],
      ["INVENTED B", "Plays without wide view or Tweaks"],
      ["INVENTED C", "Plays without wide view or Tweaks"],
    ],
  );
  await answerPick(store, lines[0].pick!, [1]);
  assert.deepEqual(
    (await storedGames(store)).map((g) => g.title),
    ["INVENTED B"],
  );
});

test("one ROM in an archive, and a plain file: as before (no told line, straight to the list)", async () => {
  const store = new MemoryStore();
  const lines = await keepPicked(store, [
    { name: "one.7z", bytes: seven("one") },
    { name: "x.gen", bytes: files.three[0].data },
  ]);
  assert.deepEqual(
    lines.map((l) => [l.text, !!l.added, !!l.told, !!l.pick]),
    [
      ["one.7z: INVENTED ONLY", true, false, false],
      ["x.gen: INVENTED A", true, false, false],
    ],
  );
});

test("a ROM folder read with no question (the PC program): the best of each game of an archive", async () => {
  const store = new MemoryStore();
  const zip = makeZip([...files.jungle, { name: "Rolo.gen", data: rolo() }]);
  const lines = await keepPicked(store, [{ name: "mix.zip", bytes: zip }], { several: "all" });
  assert.ok(lines.every((l) => !l.pick));
  assert.deepEqual((await storedGames(store)).map((g) => g.id).sort(), ["jungle-strike", "rolo-to-the-rescue"]);
  // A game the player removed stays out while the folder is read again at a start.
  const again = new MemoryStore();
  await keepPicked(again, [{ name: "mix.zip", bytes: zip }], { several: "all", skip: new Set(["rolo-to-the-rescue"]) });
  assert.deepEqual(
    (await storedGames(again)).map((g) => g.id),
    ["jungle-strike"],
  );
});

test("remove one of three: the list and the storage after; its saves stay; added again it continues", async () => {
  const store = new MemoryStore();
  const [a, b, c] = files.ten.slice(0, 3).map((f) => f.data);
  await keepPicked(store, [
    { name: "a.gen", bytes: a },
    { name: "b.gen", bytes: b },
    { name: "c.gen", bytes: c },
  ]);
  const id = plainId(b);
  await store.set(`save/${id}/state3.bin`, new Uint8Array([9]));
  await store.set(`save/${id}/battery.bin`, new Uint8Array([8]));
  await storedGames(store); // writes the list's one marker (meta/refreshed) before the keys are compared
  const before = await store.keys("");
  assert.equal(await removeGame(store, id), 2, "its record and its ROM");
  assert.deepEqual((await storedGames(store)).map((g) => g.id).sort(), [plainId(a), plainId(c)].sort());
  assert.deepEqual(
    before.filter((k) => !(k === `game/${id}` || k === `rom/${id}`)),
    await store.keys(""),
  );
  assert.ok(await store.get(`save/${id}/state3.bin`));
  // Added again: the same game, and its save is there.
  await keepPicked(store, [{ name: "b.gen", bytes: b }]);
  assert.equal((await storedGames(store)).length, 3);
  assert.deepEqual((await store.get(`save/${id}/state3.bin`))!.bytes, new Uint8Array([9]));
  // With "Also remove its saves and states" ticked, they go too (only that game's).
  await removeGame(store, id, { saves: true });
  assert.deepEqual(await store.keys(`save/${id}/`), []);
  assert.equal((await storedGames(store)).length, 2);
});

test("remove a game with two copies: the whole entry, every copy's ROM", async () => {
  const store = new MemoryStore();
  const lines = await keepPicked(store, [
    { name: "j.gen", bytes: fakeRom("JUNGLE STRIKE", 0x23, JUNGLE.size, JUNGLE.serial) },
    { name: "j2.gen", bytes: fakeRom("JUNGLE STRIKE", 0x24, JUNGLE.size, JUNGLE.serial) },
  ]);
  const { answerCopy } = await import("../library.ts");
  await answerCopy(store, lines[1].ask!, "both");
  const rec = JSON.parse(td.decode((await store.get("game/jungle-strike"))!.bytes));
  assert.equal(rec.copies.length, 2);
  await removeGame(store, "jungle-strike");
  assert.deepEqual(await store.keys("rom/"), []);
  assert.deepEqual(await store.keys("game/"), []);
});

test("ten ROMs in one archive: every one looked at once; the cost", async () => {
  // Nine altered copies (2 MB each, the plain player) and the recognised one last.
  const roms = Array.from({ length: 9 }, (_, i) => ({ name: `JS (alt ${i}).gen`, data: fakeRom("SEGA GAME", 0x30 + i, JUNGLE.size) }));
  roms.push({ name: "JS (UE).gen", data: fakeRom("JUNGLE STRIKE", 0x23, JUNGLE.size, JUNGLE.serial) });
  const zip = makeZip(roms);
  const store = new MemoryStore();
  const t0 = performance.now();
  const lines = await keepPicked(store, [{ name: "ten.zip", bytes: zip }]);
  const ms = performance.now() - t0;
  assert.match(lines[0].text, /JS \(UE\)\.gen: a recognised copy; 9 other versions in the archive were not added$/);
  console.log(`ten 2 MB ROMs in a zip: 10 unpacked and recognised in ${Math.round(ms)} ms`);
});

/** The real Jungle Strike ROM from the ROM folders, or null. */
function realJungle(): Uint8Array | null {
  for (const folder of readConfig().romFolders ?? []) {
    const file = join(folder, "Jungle Strike (UE) [!].gen");
    if (existsSync(file)) return new Uint8Array(readFileSync(file));
  }
  return null;
}

test("the real-world case with a real ROM: the verified copy last among altered ones, in a 7z-like zip", {
  skip: realJungle() ? false : "no Jungle Strike ROM in the ROM folders",
}, async () => {
  const real = realJungle()!;
  const alt = (n: number) => {
    const b = real.slice();
    b[0x10000 + n] ^= 0xff;
    return b;
  };
  const zip = makeZip([
    { name: "Jungle Strike (beta).gen", data: alt(1) },
    { name: "Jungle Strike (J).gen", data: alt(2) },
    { name: "Jungle Strike (UE) [!].gen", data: real },
  ]);
  const store = new MemoryStore();
  const lines = await keepPicked(store, [{ name: "Jungle Strike.zip", bytes: zip }]);
  assert.match(lines[0].text, /Jungle Strike \(UE\) \[!\]\.gen: the verified copy; 2 other versions in the archive were not added/);
  const games = await storedGames(store);
  assert.deepEqual(
    games.map((g) => g.id),
    ["jungle-strike"],
  );
  assert.equal(tagFor(games[0]), "Wide view + Tweaks");
});

test("a damaged game record does not stop the game being added again: it is kept anew", async () => {
  const store = new MemoryStore();
  const file = { name: "x.gen", bytes: files.three[0].data };
  const [first] = await keepPicked(store, [file]);
  assert.equal(first.added, true);
  const key = (await store.keys("game/"))[0];
  await store.set(key, new TextEncoder().encode("{not json"));
  const [again] = await keepPicked(store, [file]);
  assert.equal(again.added, true);
  assert.equal((await storedGames(store)).length, 1);
});

test("a copy kept under older rules is listed with today's note and extras, and the record is rewritten", async () => {
  const store = new MemoryStore();
  await keepPicked(store, [{ name: "Jungle.gen", bytes: fakeRom("JUNGLE STRIKE", 0x23, JUNGLE.size, JUNGLE.serial) }]);
  const [key] = await store.keys("game/");
  const fresh = JSON.parse(td.decode((await store.get(key))!.bytes));
  const old = structuredClone(fresh);
  old.note = old.copies[0].note = "no wide view or Tweaks";
  old.copies[0].extras = false;
  await store.set(key, new TextEncoder().encode(JSON.stringify(old)));

  const [game] = await storedGames(store, "1.0");
  assert.deepEqual(game, fresh);
  assert.deepEqual(JSON.parse(td.decode((await store.get(key))!.bytes)), fresh, "written back");
});

test("the same app version does not read the kept ROMs again; a new version does", async () => {
  const reads: string[] = [];
  const store = new MemoryStore();
  const get = store.get.bind(store);
  store.get = async (key) => (key.startsWith("rom/") && reads.push(key), get(key));
  await keepPicked(store, [{ name: "Jungle.gen", bytes: fakeRom("JUNGLE STRIKE", 0x23, JUNGLE.size, JUNGLE.serial) }]);
  await storedGames(store, "1.0");
  reads.length = 0;
  await storedGames(store, "1.0");
  assert.equal(reads.length, 1, "only the first copy's ROM is opened, as before; no second look");
  const first = reads.length;
  await storedGames(store, "1.1");
  assert.ok(reads.length - first > 1, "a new version looks at the copies again");
});
