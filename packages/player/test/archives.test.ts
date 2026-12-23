// ROMs in .zip files in the ROM folders: listed as the ROM inside, the same ROM twice is one copy,
// and /rom's bytes are the unpacked ROM. Invented ROMs in a scratch folder; nothing else is read.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findGamesIn } from "../../games/library.ts";
import { archiveFiles, archiveProblems, romFileBytes, withArchives } from "../archives.ts";
import { makeZip } from "../../archive/test/makezip.ts";

/** An invented cartridge: a Mega Drive header with its own title, and filler. */
function rom(title: string, fill: number): Uint8Array {
  const b = new Uint8Array(0x20000).fill(fill);
  const put = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) b[at + i] = text.charCodeAt(i);
  };
  put(0x100, "SEGA MEGA DRIVE ");
  put(0x120, title.padEnd(48, " "));
  put(0x150, title.padEnd(48, " "));
  put(0x180, "GM 00000000-00");
  b[0x1a4] = 0x00;
  b[0x1a5] = 0x01;
  b[0x1a6] = 0xff;
  b[0x1a7] = 0xff;
  return b;
}

test("a zipped ROM is listed as the ROM inside; with the plain file beside it, one copy; /rom unpacks it", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "archives-"));
  t.after(() => rmSync(dir, { recursive: true, force: true })); // the test's own scratch folder
  const a = rom("INVENTED GAME A", 1);
  const b = rom("INVENTED GAME B", 2);
  writeFileSync(join(dir, "a.gen"), a);
  writeFileSync(join(dir, "a.zip"), makeZip([{ name: "a/a.gen", data: a }]));
  writeFileSync(
    join(dir, "b.zip"),
    makeZip([
      { name: "notes.txt", data: new Uint8Array([65]) },
      { name: "b.bin", data: b },
    ]),
  );
  writeFileSync(join(dir, "bad.zip"), makeZip([{ name: "b.bin", data: b, crc: 7 }]));
  const archives = archiveFiles({ romFolders: [dir] }, dir);
  assert.deepEqual(
    archives.map((f) => f.slice(dir.length + 1)),
    ["a.zip", "b.zip", "bad.zip"],
  );
  const plain = findGamesIn([join(dir, "a.gen")]);
  assert.equal(plain.length, 1, "the invented ROM is taken (with the plain player)");
  const all = withArchives(plain, archives);
  assert.equal(all.length, 2);
  assert.equal(all[0].path, join(dir, "a.gen"), "the same ROM in a.zip is the plain file's copy");
  assert.equal(all[0].copies!.length, 1);
  assert.equal(all[1].path, join(dir, "b.zip"));
  assert.notEqual(all[1].known.game.id, all[0].known.game.id);
  assert.deepEqual(romFileBytes(all[1].path), b);
  assert.deepEqual(archiveProblems(archives), ["bad.zip: b.bin is damaged in this ZIP file (its check sum does not match)."]);
  // Without the plain file, the zip alone is the game, with the same id (saves are the game's).
  const zipOnly = withArchives([], archives);
  assert.equal(zipOnly[0].path, join(dir, "a.zip"));
  assert.equal(zipOnly[0].known.game.id, all[0].known.game.id);
  // Nothing to add: the library's own list comes back unchanged.
  assert.equal(withArchives(plain, []), plain);
});

test("an archive of several ROMs: the best copy of each recognised game is listed, each played from its own ROM inside", async (t) => {
  const { fakeRom, fixtureFiles } = await import("../../archive/test/fakeroms.ts");
  const { isArchivePath, splitArchivePath } = await import("../archives.ts");
  const dir = mkdtempSync(join(tmpdir(), "archives-"));
  t.after(() => rmSync(dir, { recursive: true, force: true })); // the test's own scratch folder
  const rolo = fakeRom("ROLO", 5, 0x80000, "GM T-50526 -00");
  const jungle = fixtureFiles().jungle;
  writeFileSync(join(dir, "mix.zip"), makeZip([...jungle, { name: "Rolo.gen", data: rolo }]));
  writeFileSync(
    join(dir, "plain.zip"),
    makeZip([
      { name: "a.gen", data: rom("INVENTED P1", 4) },
      { name: "b.gen", data: rom("INVENTED P2", 5) },
    ]),
  );
  const all = withArchives([], archiveFiles({ romFolders: [dir] }, dir));
  const ids = all.map((g) => g.known.game.id);
  assert.ok(ids.includes("jungle-strike") && ids.includes("rolo-to-the-rescue"));
  assert.equal(all.filter((g) => g.title === "SEGA GAME").length, 0, "the altered copies beside a recognised game are not listed");
  assert.equal(all.filter((g) => g.title.startsWith("INVENTED P")).length, 2, "nothing recognised: every ROM is listed");
  const js = all.find((g) => g.known.game.id === "jungle-strike")!;
  assert.equal(js.path, join(dir, "mix.zip") + "#Jungle Strike (UE).gen");
  assert.ok(isArchivePath(js.path));
  assert.deepEqual(splitArchivePath(js.path), { file: join(dir, "mix.zip"), inner: "Jungle Strike (UE).gen" });
  assert.deepEqual(romFileBytes(js.path), jungle[2].data);
  assert.deepEqual(romFileBytes(all.find((g) => g.known.game.id === "rolo-to-the-rescue")!.path), rolo);
});
