// The PC program's ROM folder: a place to look, never read on its own. Games are added only from
// the files the player chose; afterwards each game's ROM is read from its own file when it is
// played. Invented ROMs (packages/archive/test/fakeroms.ts) and a folder held in memory.

import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "../routes.ts";
import { ROM_SOURCES, folderRoms } from "../desktop.ts";
import type { RomFile } from "../desktop.ts";
import {
  REPLACED_PREFIX,
  identifyPicked,
  keepPicked,
  likelyExtras,
  readableTitle,
  removeGame,
  storedGames,
  titleFromFile,
} from "../library.ts";
import { folderRows } from "../picker.ts";
import { ROMS_FILE_PATH, ROMS_LIST_PATH, androidRomFolder, romFolderBridge } from "../androidroms.ts";
import { bestPerTitle, chooseRom, dumpScore, titlePart } from "../../archive/choose.ts";
import type { Judged } from "../../archive/choose.ts";
import { makeZip } from "../../archive/test/makezip.ts";
import { fakeRom, fixtureFiles } from "../../archive/test/fakeroms.ts";
import { plainId } from "../../games/copies.ts";

/** A ROM folder in memory that counts what is listed and read. */
function fakeFolder(files: Record<string, Uint8Array>) {
  const reads: string[] = [];
  let lists = 0;
  return {
    reads,
    lists: () => lists,
    files,
    api: {
      listRoms: async (): Promise<RomFile[]> => {
        lists++;
        return Object.entries(files).map(([name, bytes]) => ({ name, size: bytes.length }));
      },
      readRom: async (name: string) => {
        reads.push(name);
        return files[name] ?? null;
      },
    },
  };
}

/** What the page does for each file the player ticked. */
async function add(
  store: ReturnType<typeof folderRoms>,
  folder: ReturnType<typeof fakeFolder>,
  name: string,
  several: "ask" | "all" = "ask",
) {
  const bytes = (await folder.api.readRom(name))!;
  await store.adding({ name, size: bytes.length }, bytes);
  return keepPicked(store, [{ name: name.slice(name.lastIndexOf("/") + 1), bytes }], { several });
}

/** The Android app as the page sees it: its bridge, and its own paths answered from a folder in memory. */
function fakeAndroid(files: Record<string, Uint8Array>, granted = "") {
  const asked: string[] = [];
  const scope: Record<string, unknown> = {};
  let folderName = granted;
  const bridge = {
    romFolderName: () => folderName,
    pickRomFolder: () => {
      // Android's picker closes later, on the app's main thread, and calls the page back.
      setTimeout(() => {
        folderName = "Megadrive";
        (scope.megadriveRomFolder as (r: string) => void)("ok");
      }, 0);
    },
  };
  scope.megadriveApp = bridge;
  const get = (async (url: string) => {
    asked.push(url);
    if (!folderName) return new Response(null, { status: 404 });
    if (url === ROMS_LIST_PATH) return Response.json(Object.entries(files).map(([name, bytes]) => ({ name, size: bytes.length })));
    const path = new URLSearchParams(url.slice(url.indexOf("?"))).get("path") ?? "";
    if (url.startsWith(`${ROMS_FILE_PATH}?`) && files[path]) return new Response(files[path].slice());
    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;
  return { asked, scope, api: androidRomFolder(bridge, get, scope) };
}

const alpha = () => fakeRom("ALPHA", 1, 0x8000, "GM 00000001-00");
const beta = () => fakeRom("BETA", 2, 0x8000, "GM 00000002-00");

test("a ROM folder full of files adds no game and reads no file until the player chooses one", async () => {
  const folder = fakeFolder({ "Alpha.gen": alpha(), "Sub/Beta.gen": beta(), "Jungle Strike.zip": makeZip(fixtureFiles().jungle) });
  const disk = new MemoryStore();
  const store = folderRoms(disk, folder.api);
  assert.deepEqual(await storedGames(store), []);
  assert.equal((await store.files()).length, 3);
  assert.deepEqual(folder.reads, [], "listing the folder opens nothing");
  assert.deepEqual(await disk.keys("game/"), []);
});

test("an added game is listed at the next start without its file being read, and read once when played", async () => {
  const folder = fakeFolder({ "Alpha.gen": alpha(), "Sub/Beta.gen": beta() });
  const disk = new MemoryStore();
  const first = folderRoms(disk, folder.api);
  const lines = await add(first, folder, "Sub/Beta.gen");
  assert.equal(lines[0].added, true);
  await storedGames(first); // the page lists the games after adding, which marks them as looked at by this version
  assert.ok(await disk.get(ROM_SOURCES), "which file the game came from is on disk");
  assert.deepEqual(await disk.keys("rom/"), [], "the ROM itself is not copied into the saves");

  // The next start: a new store over the same disk.
  const again = fakeFolder(folder.files);
  const store = folderRoms(disk, again.api);
  const games = await storedGames(store);
  assert.deepEqual(
    games.map((g) => g.id),
    [plainId(beta())],
  );
  assert.deepEqual(again.reads, [], "the list is made without opening a ROM");
  const rom = await store.get(games[0].copies![0].rom);
  assert.deepEqual(rom?.bytes, beta());
  assert.deepEqual(again.reads, ["Sub/Beta.gen"], "only the game played is read");
  await store.get(games[0].copies![0].rom);
  assert.equal(again.reads.length, 1, "and it is read once");
});

test("a game whose file left the ROM folder is not listed, and comes back with its file", async () => {
  const folder = fakeFolder({ "Alpha.gen": alpha() });
  const disk = new MemoryStore();
  await add(folderRoms(disk, folder.api), folder, "Alpha.gen");
  assert.equal((await storedGames(folderRoms(disk, fakeFolder({}).api))).length, 0);
  assert.equal((await disk.keys("game/")).length, 1, "its record and saves stay");
  assert.equal((await storedGames(folderRoms(disk, fakeFolder({ "Alpha.gen": alpha() }).api))).length, 1);
});

test("a game added from an archive of versions is read back from that archive", async () => {
  const files = fixtureFiles().jungle;
  const folder = fakeFolder({ "Jungle Strike.zip": makeZip(files) });
  const disk = new MemoryStore();
  const lines = await add(folderRoms(disk, folder.api), folder, "Jungle Strike.zip");
  assert.match(lines[0].text, /a recognised copy; 2 other versions in the archive were not added/);
  const again = fakeFolder(folder.files);
  const store = folderRoms(disk, again.api);
  const [game] = await storedGames(store);
  assert.equal(game.id, "jungle-strike");
  const rom = await store.get(game.copies![0].rom);
  assert.deepEqual(rom?.bytes, files.find((f) => f.name.endsWith(game.copies![0].file))!.data);
});

test("removing a game forgets its file; the file itself is never touched", async () => {
  const folder = fakeFolder({ "Alpha.gen": alpha(), "Sub/Beta.gen": beta() });
  const disk = new MemoryStore();
  const store = folderRoms(disk, folder.api);
  await add(store, folder, "Alpha.gen");
  await add(store, folder, "Sub/Beta.gen");
  await removeGame(store, plainId(alpha()));
  const next = folderRoms(disk, fakeFolder(folder.files).api);
  assert.deepEqual(
    (await storedGames(next)).map((g) => g.id),
    [plainId(beta())],
  );
  assert.deepEqual(Object.keys(folder.files), ["Alpha.gen", "Sub/Beta.gen"]);
});

test("versions of one unrecognised game: the name's marks choose, and many files at once ask nothing", async () => {
  const good = fakeRom("GAME", 3, 0x8000, "GM 00000003-00");
  const bad = fakeRom("GAME", 4, 0x8000, "GM 00000003-00");
  const hack = fakeRom("GAME", 5, 0x8000, "GM 00000003-00");
  const zip = makeZip([
    { name: "Some Game (U) [b1].gen", data: bad },
    { name: "Some Game (U) [h1C].gen", data: hack },
    { name: "Some Game (U) [!].gen", data: good },
  ]);
  for (const several of ["ask", "all"] as const) {
    const folder = fakeFolder({ "Some Game.zip": zip });
    const disk = new MemoryStore();
    const lines = await add(folderRoms(disk, folder.api), folder, "Some Game.zip", several);
    assert.equal(lines.length, 1, several);
    assert.equal(lines[0].pick, undefined, "no question");
    const games = await storedGames(folderRoms(disk, fakeFolder(folder.files).api));
    assert.deepEqual(
      games.map((g) => g.id),
      [plainId(good)],
      several,
    );
  }
});

const j = (name: string, game: string, rank: number, plain = false, sum = name): Judged => ({ name, game, rank, plain, sum });

test("the marks in a file's name: verified first, bad dumps and hacks last, the title without them", () => {
  assert.equal(titlePart("dir/Sonic The Hedgehog (W) (REV01) [!].gen"), "sonic the hedgehog");
  assert.ok(dumpScore("G (U) [!].gen") > dumpScore("G (U).gen"));
  assert.ok(dumpScore("G (U).gen") > dumpScore("G (E).gen"));
  assert.ok(dumpScore("G (E).gen") > dumpScore("G (J).gen"));
  for (const worse of [
    "G (U) [b1].gen",
    "G (U) [h1C].gen",
    "G (U) [t1].gen",
    "G (U) [f1].gen",
    "G (U) [p1].gen",
    "G (U) [o1].gen",
    "G (Beta).gen",
  ])
    assert.ok(dumpScore(worse) < dumpScore("G (J).gen"), worse);
  assert.equal(dumpScore("plain.gen"), 0);
  const plain = (name: string, n: number) => j(name, `rom-${n}`, 0.5, true);
  assert.deepEqual(chooseRom([plain("G (U) [b1].gen", 1), plain("G (U) [!].gen", 2), plain("G (J).gen", 3)]), {
    kind: "take",
    take: 1,
    others: [2, 0],
  });
  // Two equally good names, or different games: the player is asked, the better name first.
  assert.equal(chooseRom([plain("G (U) [!].gen", 1), plain("G (UE) [!].gen", 2)]).kind, "ask");
  assert.equal(chooseRom([plain("G (U) [!].gen", 1), plain("H (U).gen", 2)]).kind, "ask");
  // Many files at once: one of each title, and a recognised game's other versions are not added as plain games.
  assert.deepEqual(
    bestPerTitle([plain("G (U) [b1].gen", 1), plain("G (U) [!].gen", 2), plain("H (J).gen", 3), plain("H (U).gen", 4)]),
    [1, 3],
  );
  assert.deepEqual(bestPerTitle([plain("JS [b1].gen", 1), j("JS (U).gen", "js", 1), j("JS (UE) [!].gen", "js", 2)]), [2]);
  // An archive named after its game, with hacks under other names beside it: the game the player chose it for.
  const set = [plain("Hack One (U).gen", 1), plain("Game (U) [!].gen", 2), plain("Game (U) [b1].gen", 3), plain("Other Hack.gen", 4)];
  assert.deepEqual(bestPerTitle(set, "Game.7z"), [1]);
  assert.deepEqual(chooseRom(set, "Game.7z"), { kind: "take", take: 1, others: [2, 0, 3] });
  assert.deepEqual(bestPerTitle(set, "Collection.7z"), [0, 1, 3], "no name matches the archive: one of each title");
  assert.equal(chooseRom(set, "Collection.7z").kind, "ask");
});

test("the list of a ROM folder: folders first, text narrows every folder at once, and the Extras mark is by name", () => {
  const files: RomFile[] = [
    "Aladdin.7z",
    "Zoom!.7z",
    "Japan/Phantasy Star II (J).zip",
    "Japan/Deep/Gods (J).bin",
    "Sonic The Hedgehog (W) [!].gen",
  ].map((name) => ({ name, size: 1 }));
  const top = folderRows(files, "");
  assert.deepEqual(top.folders, [{ name: "Japan", files: 2 }]);
  assert.deepEqual(
    top.files.map((f) => f.name),
    ["Aladdin.7z", "Zoom!.7z", "Sonic The Hedgehog (W) [!].gen"],
  );
  assert.deepEqual(folderRows(files, "Japan/").folders, [{ name: "Deep", files: 1 }]);
  assert.deepEqual(
    folderRows(files, "", "star ii").files.map((f) => f.name),
    ["Japan/Phantasy Star II (J).zip"],
  );
  assert.deepEqual(
    folderRows(files, "", "", true).files.map((f) => f.name),
    ["Aladdin.7z", "Japan/Phantasy Star II (J).zip", "Japan/Deep/Gods (J).bin", "Sonic The Hedgehog (W) [!].gen"],
  );
  assert.equal(likelyExtras("Addams Family, The.7z"), false);
  assert.equal(likelyExtras("Tiny Toon Adventures - Acme All-Stars.7z"), false, "another game of a series");
  assert.equal(likelyExtras("Tiny Toon Adventures - Buster's Hidden Treasure.7z"), true);
  assert.equal(likelyExtras("Phantasy Star III - Generations of Doom.7z"), true);
  assert.equal(likelyExtras("Phantasy Star - The End of the Millenium (U) [!].gen"), true);
  assert.equal(likelyExtras("Story of Thor, The (E) [!].gen"), true);
  assert.equal(likelyExtras("Lost Vikings, The (U) [!].gen"), true);
  assert.equal(likelyExtras("Desert Strike - Return to the Gulf (UE) [!].gen"), true);
});

test("a game for the plain player whose header holds no name takes its file's name", () => {
  assert.equal(readableTitle("ATP Tour Championship Tennis"), true);
  assert.equal(readableTitle("3 NINJAS KICK BK"), true);
  for (const none of ["", "Untitled cartridge", "........g..,N.....E.....G...P.p.N....F", ".B.....D.D.d.....D.l.@", "..", "A."])
    assert.equal(readableTitle(none), false, none);
  assert.equal(titleFromFile("sets/16 Tiles Mahjong (Unl) [h1C].gen"), "16 Tiles Mahjong");
  const named = fakeRom("PROPER NAME", 6, 0x8000, "GM 00000006-00");
  const got = identifyPicked(named, "Something Else (U) [!].gen");
  assert.ok(got.ok && got.game.title !== "Something Else", "a header with a name is kept");
  const blank = fakeRom("........g..,N.....E", 7, 0x8000, "GM 00000007-00");
  const fromFile = identifyPicked(blank, "16 Tiles Mahjong (Unl).gen");
  assert.ok(fromFile.ok);
  assert.equal(fromFile.game.title, "16 Tiles Mahjong");
  assert.equal(
    identifyPicked(blank).ok && (identifyPicked(blank) as { game: { title: string } }).game.title !== "",
    true,
    "no file name: the header's as before",
  );
});

test("Android: the ROM folder is granted once, games are added from it and read from their files, and no ROM is kept", async () => {
  const files = { "Alpha.gen": alpha(), "Japan/Beta.gen": beta() };
  const app = fakeAndroid(files);
  assert.ok(romFolderBridge(app.scope), "the app's bridge is found");
  assert.equal(romFolderBridge({ megadriveApp: { secondScreen() {} } }), null, "an app built before the ROM folder has none");
  assert.equal(app.api.folders?.().roms, "", "no folder until the player grants one");
  assert.deepEqual(await app.api.listRoms(), []);
  assert.equal(await app.api.chooseRomFolder(), "Megadrive", "Android's picker grants the folder");
  assert.equal(app.scope.megadriveRomFolder, undefined, "the page's callback is gone once called");

  const disk = new MemoryStore();
  const store = folderRoms(disk, app.api);
  assert.deepEqual(
    (await store.files(true)).map((f) => f.name),
    ["Alpha.gen", "Japan/Beta.gen"],
  );
  assert.ok(!app.asked.some((u) => u.startsWith(ROMS_FILE_PATH)), "listing opens no file");
  const bytes = (await app.api.readRom("Japan/Beta.gen"))!;
  await store.adding({ name: "Japan/Beta.gen", size: bytes.length }, bytes);
  await keepPicked(store, [{ name: "Beta.gen", bytes }]);
  await storedGames(store); // the page lists the games after adding, which marks them as looked at by this version
  assert.deepEqual(await disk.keys("rom/"), [], "no copy of the ROM is kept in the app");

  // The next start reads the game's file only when it is played.
  const next = fakeAndroid(files, "Megadrive");
  const again = folderRoms(disk, next.api);
  const [game] = await storedGames(again);
  assert.equal(game.id, plainId(beta()));
  assert.ok(!next.asked.some((u) => u.startsWith(ROMS_FILE_PATH)), "the list is made without opening a ROM");
  assert.deepEqual((await again.get(game.copies![0].rom))?.bytes, beta());
  assert.deepEqual(
    next.asked.filter((u) => u.startsWith(ROMS_FILE_PATH)),
    [`${ROMS_FILE_PATH}?path=${encodeURIComponent("Japan/Beta.gen")}`],
  );
});

test("Android: a game kept as a copy by an earlier build is not listed, and removing it removes that copy", async () => {
  const disk = new MemoryStore();
  // What an earlier Android build kept: the game's record and its ROM inside the app.
  const old = new MemoryStore();
  await keepPicked(old, [{ name: "Alpha.gen", bytes: alpha() }]);
  for (const key of await old.keys("")) await disk.set(key, (await old.get(key))!.bytes);
  assert.equal((await disk.keys("rom/")).length, 1);
  await disk.set("save/x/battery.bin", new Uint8Array([1]));

  const store = folderRoms(disk, fakeAndroid({}, "Megadrive").api);
  assert.deepEqual(await storedGames(store), [], "only games from the ROM folder are listed");
  await removeGame(store, plainId(alpha()));
  assert.deepEqual(await disk.keys("rom/"), [], "the old copy goes with its game");
  assert.ok(await disk.get("save/x/battery.bin"), "saves are untouched");
});

test("Android: a better copy in an archive replaces an earlier build's copy in the list, and nothing of the old one is deleted", async () => {
  const old = { name: "Some Game (U) [b1].gen", data: fakeRom("GAME", 4, 0x8000, "GM 00000003-00") };
  const better = { name: "Some Game (U) [!].gen", data: fakeRom("GAME", 3, 0x8000, "GM 00000003-00") };
  const zip = makeZip([old, better]);
  const disk = new MemoryStore();
  // What an earlier Android build kept: the poorer copy inside the app, with a save.
  await keepPicked(disk, [{ name: old.name, bytes: old.data }]);
  const [was] = await storedGames(disk);
  const record = (await disk.get(`game/${was.id}`))!.bytes;
  await disk.set(`save/${was.id}/battery.bin`, new Uint8Array([123, 1]));

  const files = { "Some Game.zip": zip };
  const store = folderRoms(disk, fakeAndroid(files, "Megadrive").api);
  const bytes = files["Some Game.zip"];
  const looked = await store.adding({ name: "Some Game.zip", size: bytes.length }, bytes);
  const lines = await keepPicked(store, [{ name: "Some Game.zip", bytes, looked }]);
  assert.match(lines[0].text, /it replaces .* in your list \(saves kept\)/);

  const shown = await storedGames(folderRoms(disk, fakeAndroid(files, "Megadrive").api));
  assert.equal(shown.length, 1, "only the better copy is listed");
  assert.notEqual(shown[0].id, was.id);
  assert.deepEqual((await disk.get(was.copies![0].rom))?.bytes, old.data, "the old copy's ROM is kept");
  assert.deepEqual((await disk.get(`${REPLACED_PREFIX}game/${was.id}`))?.bytes, record, "its record is kept, out of the list");
  assert.deepEqual((await disk.get(`save/${was.id}/battery.bin`))?.bytes, new Uint8Array([123, 1]), "its save is kept");

  // A second add and a reopening neither overwrite nor orphan the old copy.
  const again = folderRoms(disk, fakeAndroid(files, "Megadrive").api);
  const unpacked = await again.adding({ name: "Some Game.zip", size: bytes.length }, bytes);
  await keepPicked(again, [{ name: "Some Game.zip", bytes, looked: unpacked }]);
  const reopened = folderRoms(disk, fakeAndroid(files, "Megadrive").api);
  assert.equal((await storedGames(reopened)).length, 1, "still one game listed");
  assert.deepEqual((await disk.get(was.copies![0].rom))?.bytes, old.data, "the old ROM is unchanged after a second add");
  assert.deepEqual((await disk.get(`${REPLACED_PREFIX}game/${was.id}`))?.bytes, record, "and so is its record");
  const kept = JSON.parse(new TextDecoder().decode(record)) as { copies?: { rom: string }[] };
  assert.equal(kept.copies?.[0].rom ?? `rom/${was.id}`, was.copies![0].rom, "the record still names its ROM: it can be brought back");

  // Only the player's own Remove deletes.
  await disk.set(`game/${was.id}`, record);
  await removeGame(folderRoms(disk, fakeAndroid(files, "Megadrive").api), was.id);
  assert.equal(await disk.get(was.copies![0].rom), null, "a deliberate removal takes the old copy");
  assert.ok(await disk.get(`save/${was.id}/battery.bin`), "and keeps its saves unless asked");
});
