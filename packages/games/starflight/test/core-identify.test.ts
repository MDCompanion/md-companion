import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { computeChecksum, crc32, hex8, identifyRom, sha1Hex, VERIFIED_SHA1 } from "../core/index.ts";
import { ownRomPath } from "./ownfiles.ts";

const enc = (s: string) => new TextEncoder().encode(s);

/** Builds a synthetic 4 KB image with a Starflight-shaped header and no game data. */
function fakeRom(serial: string, copyright: string): Uint8Array {
  const rom = new Uint8Array(0x1000);
  rom.set(enc("SEGA GENESIS    "), 0x100);
  rom.set(enc(copyright.padEnd(16)), 0x110);
  rom.set(enc(serial.padEnd(14)), 0x180);
  rom.set([0x00, 0x00, 0x02, 0x00], 0x004);
  rom.set([0x00, 0x0f, 0xff, 0xff], 0x1a4);
  rom.set([0x00, 0xff, 0x00, 0x00], 0x1a8);
  rom.set([0x00, 0xff, 0xff, 0xff], 0x1ac);
  rom.set(enc("U  "), 0x1f0);
  for (let i = 0x200; i < rom.length; i++) rom[i] = (i * 7) & 0xff;
  const sum = computeChecksum(rom);
  rom[0x18e] = sum >> 8;
  rom[0x18f] = sum & 0xff;
  return rom;
}

test("crc32 and sha1 match published test vectors", () => {
  assert.equal(hex8(crc32(enc("123456789"))), "CBF43926");
  assert.equal(sha1Hex(enc("abc")), "A9993E364706816ABA3E25717850C26C9CD0D89D");
  assert.equal(sha1Hex(new Uint8Array(0)), "DA39A3EE5E6B4B0D3255BFEF95601890AFD80709");
  // Crosses the 55/56-byte padding boundary.
  assert.equal(sha1Hex(enc("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")), "84983E441C3BD26EBAAE4AA1F95129E5E54670F1");
});

test("header parse and checksum on a synthetic image", () => {
  const id = identifyRom(fakeRom("GM T-50216 -01", "(C)T-50 1991.OCT"));
  assert.equal(id.revision, "REV01");
  assert.equal(id.checksumValid, true);
  assert.equal(id.header.ramStart, 0xff0000);
  assert.equal(id.header.sram, null);
  // Right header, wrong bytes: flagged, never silently trusted.
  assert.equal(id.support, "known-unverified");
});

test("the other revision is detected and has its own address tables; a third is refused with a clear message", () => {
  const id = identifyRom(fakeRom("GM T-50216 -00", "(C)T-50 1991.SEP"));
  assert.equal(id.revision, "REV00");
  assert.equal(id.support, "known-unverified");
  const other = identifyRom(fakeRom("GM T-50216 -02", "(C)T-50 1991.SEP"));
  assert.equal(other.revision, null);
  assert.equal(other.support, "unsupported-revision");
});

test("a different game is rejected", () => {
  const id = identifyRom(fakeRom("GM T-12345 -00", "(C)SEGA 1991.JAN"));
  assert.equal(id.support, "not-starflight");
});

// Runs only with your own ROM configured; skipped without it.
const romPath = ownRomPath();

test("local ROM identifies as a supported verified dump", { skip: !romPath || !existsSync(romPath) }, () => {
  const id = identifyRom(new Uint8Array(readFileSync(romPath!)));
  assert.equal(id.support, "supported", id.message);
  assert.equal(id.sha1, VERIFIED_SHA1[id.revision!]);
  assert.equal(id.checksumValid, true);
});
