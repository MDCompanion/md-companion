// The archive readers, on ZIP files built here from invented bytes (no ROM, no tool needed).

import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { makeZip } from "./makezip.ts";
import { crc32, listZip, unzipEntry, unzipEntrySync, inflateRawWeb, MAX_ENTRY_BYTES } from "../zip.ts";
import { inflateRawNode, inflateRawNodeSync } from "../node.ts";
import { ArchiveError, archiveKind, pickRom, romFromArchive, romFromArchiveSync, SEVEN_ZIP_READY, ARCHIVE_WORDS } from "../index.ts";

/** Invented "ROM" bytes: a fake header saying SEGA and a pattern that deflates a little. */
function fakeRom(size: number, seed = 1): Uint8Array {
  const b = new Uint8Array(size);
  let x = seed;
  for (let i = 0; i < size; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    b[i] = i % 7 === 0 ? x >>> 24 : i & 0xff;
  }
  if (size > 0x104) b.set([0x53, 0x45, 0x47, 0x41], 0x100);
  return b;
}

const rejects = async (p: Promise<unknown>, re: RegExp) =>
  assert.rejects(p, (e: unknown) => e instanceof ArchiveError && re.test(e.message));

test("CRC-32 matches the known check value", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test("stored and deflated entries unpack with both inflates, and listing reports them", async () => {
  const a = fakeRom(70000, 2);
  const b = fakeRom(5000, 3);
  const zip = makeZip([
    { name: "a.gen", data: a, method: 0 },
    { name: "b.bin", data: b },
  ]);
  assert.deepEqual(listZip(zip), [
    { name: "a.gen", size: 70000, method: 0, encrypted: false },
    { name: "b.bin", size: 5000, method: 8, encrypted: false },
  ]);
  assert.deepEqual(await unzipEntry(zip, "a.gen"), a);
  assert.deepEqual(await unzipEntry(zip, "b.bin"), b);
  assert.deepEqual(await unzipEntry(zip, "b.bin", inflateRawNode), b);
  assert.deepEqual(unzipEntrySync(zip, "b.bin", inflateRawNodeSync), b);
  await rejects(unzipEntry(zip, "c.gen"), /not in this ZIP/);
});

test("a data descriptor, a ZIP64 directory, a comment and a self-extractor stub are read", async () => {
  const a = fakeRom(4096, 4);
  assert.deepEqual(await unzipEntry(makeZip([{ name: "a.md", data: a, descriptor: true }]), "a.md"), a);
  assert.deepEqual(await unzipEntry(makeZip([{ name: "a.md", data: a, zip64: true }], { zip64End: true }), "a.md"), a);
  assert.deepEqual(await unzipEntry(makeZip([{ name: "a.md", data: a }], { comment: "made by hand" }), "a.md"), a);
  assert.deepEqual(await unzipEntry(makeZip([{ name: "a.md", data: a, method: 0 }], { prefix: 1000 }), "a.md"), a);
});

test("a 0-byte entry, a folder entry and names in UTF-8 and code page 437", async () => {
  const cp437 = new Uint8Array([0x80, 0x61, 0x81, 0x2e, 0x67, 0x65, 0x6e]); // "Çaü.gen"
  const zip = makeZip([
    { name: "empty.bin", data: new Uint8Array(0), method: 0 },
    { name: "roms/", data: new Uint8Array(0), method: 0 },
    { name: "roms/Sönic.gen", data: fakeRom(300) },
    { name: cp437, data: fakeRom(300), method: 0 },
    { name: "win\\path.md", data: fakeRom(300), method: 0 },
  ]);
  const names = listZip(zip).map((e) => e.name);
  assert.deepEqual(names, ["empty.bin", "roms/", "roms/Sönic.gen", "Çaü.gen", "win/path.md"]);
  assert.equal((await unzipEntry(zip, "empty.bin")).length, 0);
  assert.equal((await unzipEntry(zip, "roms/Sönic.gen")).length, 300);
  assert.equal((await unzipEntry(zip, "Çaü.gen")).length, 300);
});

test("refusals: encrypted, other methods, bad CRC, too large, truncated, not a zip", async () => {
  const a = fakeRom(2000);
  await rejects(unzipEntry(makeZip([{ name: "a.gen", data: a, method: 0, flags: 1 }]), "a.gen"), /encrypted/);
  assert.equal(listZip(makeZip([{ name: "a.gen", data: a, method: 0, flags: 1 }]))[0].encrypted, true);
  // The method as the central directory gives it (one entry named "a.gen", no comment).
  const withMethod = (m: number) => {
    const z = makeZip([{ name: "a.gen", data: a, method: 0 }]);
    new DataView(z.buffer).setUint16(z.length - 22 - (46 + 5) + 10, m, true);
    return z;
  };
  await rejects(unzipEntry(withMethod(14), "a.gen"), /LZMA \(ZIP method 14\)/);
  await rejects(unzipEntry(withMethod(9), "a.gen"), /Deflate64/);
  await rejects(unzipEntry(withMethod(12), "a.gen"), /BZIP2/);
  await rejects(unzipEntry(withMethod(99), "a.gen"), /encrypted/);
  await rejects(unzipEntry(makeZip([{ name: "a.gen", data: a, crc: 1234 }]), "a.gen"), /check sum/);
  await rejects(unzipEntry(makeZip([{ name: "a.gen", data: a, method: 0, crc: 1234 }]), "a.gen"), /check sum/);
  // An entry claiming more than 64 MB is never unpacked.
  await rejects(unzipEntry(makeZip([{ name: "a.gen", data: a, size: MAX_ENTRY_BYTES + 1 }]), "a.gen"), /far larger/);
  // An entry that unpacks to more than it claims stops early, with either inflate.
  const liar = makeZip([{ name: "a.gen", data: a, size: 100 }]);
  await rejects(unzipEntry(liar, "a.gen"), /more than it says/);
  assert.throws(() => unzipEntrySync(liar, "a.gen", inflateRawNodeSync), /more than it says/);
  const whole = makeZip([{ name: "a.gen", data: a }]);
  assert.throws(() => listZip(whole.subarray(0, whole.length - 30)), /incomplete or damaged/);
  assert.throws(() => listZip(whole.subarray(0, 200)), /incomplete or damaged/);
  assert.throws(() => listZip(fakeRom(3000)), /not a ZIP file/);
  assert.throws(() => listZip(new Uint8Array(0)), /not a ZIP file/);
  const broken = makeZip([{ name: "a.gen", data: a }]);
  for (let i = 40; i < 80; i++) broken[i] ^= 0x5a;
  await rejects(unzipEntry(broken, "a.gen"), /damaged/);
  assert.throws(() => unzipEntrySync(broken, "a.gen", inflateRawNodeSync), /damaged/);
});

test("the web inflate stops at the size given", async () => {
  const data = new Uint8Array(deflateRawSync(new Uint8Array(1000)));
  assert.equal((await inflateRawWeb(data, 1000)).length, 1000);
  await rejects(inflateRawWeb(data, 999), /more than it says/);
});

test("archiveKind: magic bytes first, then the extension", () => {
  assert.equal(archiveKind(makeZip([{ name: "a", data: new Uint8Array(1) }]), "x.bin"), "zip");
  assert.equal(archiveKind(new Uint8Array([0x50, 0x4b, 5, 6]), ""), "zip");
  assert.equal(archiveKind(new Uint8Array([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]), "a.zip"), "7z");
  assert.equal(archiveKind(fakeRom(600), "Sonic.ZIP"), "zip");
  assert.equal(archiveKind(fakeRom(600), "Sonic.7z"), "7z");
  assert.equal(archiveKind(fakeRom(600), "Sonic.gen"), null);
});

test("pickRom: first ROM extension anywhere, clutter passed over, a lone file taken", () => {
  const f = (name: string) => ({ name, size: 1 });
  assert.equal(
    pickRom([f("readme.txt"), f("__MACOSX/._Sonic.gen"), f(".hidden.gen"), f("sub/"), f("sub/Sonic.gen"), f("Other.md")]),
    "sub/Sonic.gen",
  );
  assert.equal(pickRom([f("info.nfo"), f("file_id.diz"), f("game")]), "game");
  assert.throws(() => pickRom([f("readme.txt")]), /no ROM/);
  assert.throws(() => pickRom([f("a.dat"), f("b.dat")]), /None of the 2 files/);
});

test("romFromArchive: the ROM in a nested folder, async and at once; 7z refused until plugged in", async () => {
  const rom = fakeRom(8192, 9);
  const zip = makeZip([
    { name: "Read me.txt", data: new TextEncoder().encode("hi") },
    { name: "Sonic/Sonic (W).gen", data: rom },
  ]);
  assert.deepEqual(await romFromArchive(zip, "Sonic.zip"), { name: "Sonic/Sonic (W).gen", bytes: rom });
  assert.deepEqual(romFromArchiveSync(zip, "Sonic.zip", { inflateRaw: inflateRawNodeSync }), { name: "Sonic/Sonic (W).gen", bytes: rom });
  const seven = new Uint8Array([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]);
  if (!SEVEN_ZIP_READY) {
    await rejects(romFromArchive(seven, "a.7z"), /\.7z files are not supported yet/);
    assert.equal(ARCHIVE_WORDS, "a .zip");
  }
  // A decoder handed in is used, and its own errors become plain sentences.
  const fake = { list: () => [{ name: "x/Game.md", size: 3 }], unpack: () => new Uint8Array([1, 2, 3]) };
  assert.deepEqual(await romFromArchive(seven, "a.7z", { sevenZip: fake }), { name: "x/Game.md", bytes: new Uint8Array([1, 2, 3]) });
  const failing = {
    list: () => {
      throw new Error("bad header");
    },
    unpack: () => new Uint8Array(0),
  };
  await rejects(romFromArchive(seven, "a.7z", { sevenZip: failing }), /could not be read \(bad header\)/);
  await rejects(romFromArchive(fakeRom(600), "a.gen"), /not a \.zip or \.7z/);
});
