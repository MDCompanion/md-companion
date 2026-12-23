// Archives that hold several ROMs: every ROM unpacked within the limits (romsFromArchive), the
// folders of a solid .7z decoded once, and choose.ts's rule for which to take. Invented ROMs only
// (fakeroms.ts); the .7z fixtures were made once with 7-Zip from those bytes and are embedded here.

import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_LOOK_BYTES, MAX_ROMS_LOOKED, romFromArchive, romsFromArchive, romsFromArchiveSync, romFiles } from "../index.ts";
import { inflateRawNodeSync } from "../node.ts";
import { list7z, unpack7zEntries, unpack7zEntry } from "../sevenzip.ts";
import { bestPerGame, chooseRom, takenLine } from "../choose.ts";
import type { Judged } from "../choose.ts";
import { makeZip } from "./makezip.ts";
import { fixtureFiles, SEVEN } from "./fakeroms.ts";

const seven = (name: string) => new Uint8Array(Buffer.from(SEVEN[name], "base64"));
const files = fixtureFiles();
const zipOf = (set: string) => makeZip(files[set].map((f) => ({ name: f.name, data: f.data })));
const dataOf = (set: string, name: string) => files[set].find((f) => f.name === name)!.data;
const sync = { inflateRaw: inflateRawNodeSync };

test("several ROMs: every ROM of a zip and a 7z with 1, 3 and 10 ROMs is unpacked, text files passed over", async () => {
  for (const [set, count] of [
    ["one", 1],
    ["three", 3],
    ["ten", 10],
  ] as const) {
    for (const [kind, bytes] of [
      ["zip", zipOf(set)],
      ["7z", seven(set)],
    ] as const) {
      const got = await romsFromArchive(bytes, `${set}.${kind}`);
      assert.equal(got.roms.length, count, `${set}.${kind}`);
      assert.deepEqual(got.problems, []);
      for (const r of got.roms) assert.deepEqual(r.bytes, dataOf(set, r.name), `${set}.${kind} ${r.name}`);
      assert.deepEqual(
        romsFromArchiveSync(bytes, `${set}.${kind}`, sync).roms.map((r) => r.name),
        got.roms.map((r) => r.name),
      );
    }
  }
  // One ROM: the same answer as romFromArchive.
  assert.deepEqual((await romsFromArchive(seven("one"), "one.7z")).roms[0], await romFromArchive(seven("one"), "one.7z"));
});

test("several ROMs: a solid 7z's files come out of one pass, the same bytes as one by one", () => {
  const bytes = seven("ten");
  const names = list7z(bytes).map((e) => e.name);
  const all = unpack7zEntries(bytes, names);
  names.forEach((n, i) => {
    assert.deepEqual(all[i], unpack7zEntry(bytes, n));
  });
});

test("several ROMs: a damaged entry is a problem, the others still taken; alone it throws as before", async () => {
  const a = dataOf("three", "A.gen");
  const b = dataOf("three", "B.md");
  const zip = makeZip([
    { name: "a.gen", data: a },
    { name: "b.gen", data: b, crc: 7 },
  ]);
  const got = await romsFromArchive(zip, "x.zip");
  assert.deepEqual(
    got.roms.map((r) => r.name),
    ["a.gen"],
  );
  assert.match(got.problems[0].reason, /b\.gen is damaged/);
  await assert.rejects(romsFromArchive(makeZip([{ name: "b.gen", data: b, crc: 7 }]), "x.zip"), /damaged/);
});

test("several ROMs: the count and size limits", () => {
  const many = Array.from({ length: MAX_ROMS_LOOKED + 3 }, (_, i) => ({ name: `g${i}.gen`, data: new Uint8Array([i]) }));
  const got = romsFromArchiveSync(makeZip(many, {}), "many.zip", sync);
  assert.equal(got.roms.length, MAX_ROMS_LOOKED);
  assert.equal(got.skipped.length, 3);
  // Sizes are the archive's own (here they lie, so nothing unpacks): past MAX_LOOK_BYTES in all, the rest are not even tried.
  const part = Math.floor(MAX_LOOK_BYTES / 3.2);
  const specs = ["a", "b", "c", "d"].map((n) => ({ name: `${n}.gen`, data: new Uint8Array(4), size: part }));
  assert.equal(romFiles(specs.map((s) => ({ name: s.name, size: s.size }))).length, 4);
  const looked = romsFromArchiveSync(makeZip(specs), "big.zip", sync);
  assert.deepEqual(looked.skipped, ["d.gen"]);
  assert.equal(looked.problems.length, 3);
});

const j = (name: string, game: string, rank: number, plain = false, sum = name): Judged => ({ name, game, rank, plain, sum });

test("choosing: the verified copy last is taken; plain copies beside it are other versions", () => {
  const all = [
    j("alt1.gen", "rom-1", 0.5, true),
    j("alt2.gen", "rom-2", 0.5, true),
    j("JS (U).gen", "js", 1),
    j("JS (UE) [!].gen", "js", 2),
  ];
  assert.deepEqual(chooseRom(all), { kind: "take", take: 3, others: [2, 0, 1] });
  assert.equal(
    takenLine("JS (UE) [!].gen", all[3], 3),
    "JS (UE) [!].gen: the verified copy; 3 other versions in the archive were not added",
  );
  assert.equal(takenLine("JS (U).gen", all[2], 1), "JS (U).gen: a recognised copy; 1 other version in the archive was not added");
});

test("choosing: two games, equal versions, or nothing recognised: ask, the recommended first", () => {
  assert.deepEqual(chooseRom([j("a", "x", 1), j("b", "y", 2)]), { kind: "ask", order: [1, 0], why: "games" });
  assert.deepEqual(chooseRom([j("a", "x", 1), j("b", "x", 1)]), { kind: "ask", order: [0, 1], why: "equal" });
  assert.deepEqual(chooseRom([j("a", "rom-1", 0.5, true), j("b", "rom-2", 0.5, true)]), { kind: "ask", order: [0, 1], why: "unknown" });
  // The same file twice is one copy.
  assert.deepEqual(chooseRom([j("a", "x", 2, false, "S"), j("b", "x", 2, false, "S")]), { kind: "take", take: 0, others: [] });
  assert.deepEqual(chooseRom([]), { kind: "none" });
});

test("choosing with no question (the server, a ROM folder): the best of each game, or every plain ROM", () => {
  assert.deepEqual(bestPerGame([j("a", "x", 1), j("p", "rom-1", 0.5, true), j("b", "y", 2), j("c", "x", 2)]), [2, 3]);
  assert.deepEqual(bestPerGame([j("a", "rom-1", 0.5, true), j("b", "rom-2", 0.5, true)]), [0, 1]);
});
