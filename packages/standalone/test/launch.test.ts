// Direct frontend launch (launch.ts): a valid Mega Drive ROM (plain, SMD or zipped) goes straight
// to the player with the game's canonical id and shared saves without being stored in the game
// list; an unplayable file (32X, Sega CD, Master System, Game Gear, or a multi-game archive)
// produces a short refusal message. Invented headers only, no game data.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeChecksum } from "../../machine/src/cartridge.ts";
import { makeZip } from "../../archive/test/makezip.ts";
import { storedGames } from "../library.ts";
import { MemoryStore, answer } from "../routes.ts";
import {
  LAUNCH_META_PATH,
  LAUNCH_ROM_PATH,
  fetchLaunch,
  launchErrorMessage,
  launchToken,
  prepareLaunch,
  withLaunchedRom,
} from "../launch.ts";

test("a frontend launch stops before requesting the ROM when storage fell back to memory", async () => {
  let fetched = false;
  const result = await fetchLaunch(
    "123",
    async () => {
      fetched = true;
      throw new Error("unexpected fetch");
    },
    false,
  );
  assert.equal(fetched, false);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.reason, /Save storage/);
});

function putAscii(buf: Uint8Array, at: number, text: string): void {
  for (let i = 0; i < text.length; i++) buf[at + i] = text.charCodeAt(i);
}

function mdCart(code: string, size: number, goodChecksum = true, fill = 0): Uint8Array {
  const rom = new Uint8Array(size).fill(fill);
  putAscii(rom, 0x100, "SEGA MEGA DRIVE ");
  putAscii(rom, 0x150, "INVENTED   TITLE");
  putAscii(rom, 0x180, `GM ${code}`);
  putAscii(rom, 0x1f0, "U");
  const sum = computeChecksum(rom) ^ (goodChecksum ? 0 : 1);
  rom[0x18e] = sum >> 8;
  rom[0x18f] = sum & 0xff;
  return rom;
}

/** Encodes a plain ROM into an interleaved SMD file (512-byte header + 16 KB odd/even blocks). */
function toSmd(rom: Uint8Array): Uint8Array {
  const blocks = rom.length / 0x4000;
  const out = new Uint8Array(0x200 + rom.length);
  out[8] = 0xaa;
  out[9] = 0xbb;
  for (let b = 0; b < blocks; b++) {
    const dst = 0x200 + b * 0x4000;
    const src = b * 0x4000;
    for (let i = 0; i < 0x2000; i++) {
      out[dst + i] = rom[src + 2 * i + 1];
      out[dst + 0x2000 + i] = rom[src + 2 * i];
    }
  }
  return out;
}

test("a known Mega Drive ROM prepares straight for play, shares saves and stays out of the game list", async () => {
  const ps3 = mdCart("MK-1303 -00", 0xc0000, true);
  const prepared = await prepareLaunch({ name: "ps3.gen", bytes: ps3 });
  assert.equal(prepared.ok, true);
  if (!prepared.ok) return;
  assert.equal(prepared.game.id, "phantasy-star-3");
  assert.equal(prepared.romKey, "rom/phantasy-star-3");

  const disk = new MemoryStore();
  const playStore = withLaunchedRom(disk, prepared.romKey, prepared.rom);

  // /rom is served from memory while saves write through to disk under the game's canonical id.
  const romRes = await answer(
    playStore,
    prepared.game.id,
    {
      method: "GET",
      path: "/rom",
      query: new URLSearchParams(),
      body: null,
    },
    prepared.romKey,
  );
  assert.equal(romRes?.status, 200);
  assert.equal(romRes?.body?.length, ps3.length);

  const savePut = await answer(
    playStore,
    prepared.game.id,
    {
      method: "PUT",
      path: "/save/battery",
      query: new URLSearchParams(),
      body: new Uint8Array([9, 8, 7]),
    },
    prepared.romKey,
  );
  assert.equal(savePut?.status, 200);
  assert.deepEqual((await disk.get("save/phantasy-star-3/battery.bin"))?.bytes, new Uint8Array([9, 8, 7]));

  // Nothing was stored in the app's own game list.
  assert.deepEqual(await storedGames(disk), []);
  assert.equal(await disk.get("rom/phantasy-star-3"), null);
  assert.equal(await disk.get("game/phantasy-star-3"), null);
});

test("interleaved SMD and single-ROM zip archives prepare straight for play", async () => {
  const ps3 = mdCart("MK-1303 -00", 0xc0000, true);
  const smd = await prepareLaunch({ name: "ps3.smd", bytes: toSmd(ps3) });
  assert.equal(smd.ok, true);
  if (smd.ok) assert.equal(smd.game.id, "phantasy-star-3");

  const zip = makeZip([{ name: "Phantasy Star III.md", data: ps3 }]);
  const zipped = await prepareLaunch({ name: "ps3.zip", bytes: zip });
  assert.equal(zipped.ok, true);
  if (zipped.ok) assert.equal(zipped.game.id, "phantasy-star-3");
});

test("unplayable files (32X, Sega CD, Master System, Game Gear, multi-game archive) get a short refusal", async () => {
  // Sega 32X cartridge ("SEGA 32X" at $100)
  const rom32x = new Uint8Array(64 << 10);
  putAscii(rom32x, 0x100, "SEGA 32X        ");
  const r32x = await prepareLaunch({ name: "doom32x.32x", bytes: rom32x });
  assert.equal(r32x.ok, false);
  if (!r32x.ok) assert.match(launchErrorMessage(r32x.name, r32x.reason).body, /doom32x\.32x:.*Mega Drive/);

  // Sega CD ISO ("SEGADISCSYSTEM" at $000 with MD header at $100)
  const cdIso = new Uint8Array(64 << 10);
  putAscii(cdIso, 0x000, "SEGADISCSYSTEM  ");
  putAscii(cdIso, 0x100, "SEGA MEGA DRIVE ");
  const rCdIso = await prepareLaunch({ name: "sonic-cd.iso", bytes: cdIso });
  assert.equal(rCdIso.ok, false);

  // Sega CD raw Mode-1 BIN ("SEGADISCSYSTEM" at $010)
  const cdBin = new Uint8Array(64 << 10);
  putAscii(cdBin, 0x010, "SEGADISCSYSTEM  ");
  putAscii(cdBin, 0x100, "SEGA GENESIS    ");
  const rCdBin = await prepareLaunch({ name: "lunar.bin", bytes: cdBin });
  assert.equal(rCdBin.ok, false);

  // Master System / Game Gear ("TMR SEGA" at $7FF0, nothing at $100)
  const sms = new Uint8Array(32 << 10);
  putAscii(sms, 0x7ff0, "TMR SEGA");
  const rSms = await prepareLaunch({ name: "alex-kidd.sms", bytes: sms });
  assert.equal(rSms.ok, false);
  const rGg = await prepareLaunch({ name: "shinobi.gg", bytes: sms });
  assert.equal(rGg.ok, false);

  // Multi-game archive -> short message, not the chooser
  const ps3 = mdCart("MK-1303 -00", 0xc0000, true);
  const ps2 = mdCart("00005501-02", 0xc0000, true);
  const pack = makeZip([
    { name: "ps3.md", data: ps3 },
    { name: "ps2.md", data: ps2 },
  ]);
  const rPack = await prepareLaunch({ name: "collection.zip", bytes: pack });
  assert.equal(rPack.ok, false);
  if (!rPack.ok) assert.match(rPack.reason, /several different games/);
});

test("launchToken, fetchLaunch and LaunchRom.java endpoints agree", async () => {
  assert.equal(launchToken("?launch=7"), "7");
  assert.equal(launchToken("?play=phantasy-star-4"), null);
  assert.equal(launchToken(""), null);

  const romBytes = new Uint8Array([1, 2, 3, 4]);
  const okFetch = (async (url: string) => {
    if (url === `${LAUNCH_META_PATH}?id=7`) return new Response(JSON.stringify({ ok: true, name: "Sonic.md" }), { status: 200 });
    if (url === `${LAUNCH_ROM_PATH}?id=7`) return new Response(romBytes, { status: 200 });
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  const got = await fetchLaunch("7", okFetch);
  assert.equal(got.ok, true);
  if (got.ok) {
    assert.equal(got.name, "Sonic.md");
    assert.deepEqual(got.bytes, romBytes);
  }

  const errFetch = (async () =>
    new Response(JSON.stringify({ ok: false, name: "huge.iso", error: "This file is too large to be a Mega Drive ROM." }), {
      status: 200,
    })) as typeof fetch;
  const err = await fetchLaunch("8", errFetch);
  assert.equal(err.ok, false);
  if (!err.ok) {
    assert.equal(err.name, "huge.iso");
    assert.match(err.reason, /too large/);
  }

  // The Java host and the page agree on both endpoint paths.
  const java = readFileSync(new URL("../../../apps/android/app/src/main/java/app/mdcompanion/LaunchRom.java", import.meta.url), "utf8");
  assert.match(java, new RegExp(`"${LAUNCH_META_PATH}"`));
  assert.match(java, new RegExp(`"${LAUNCH_ROM_PATH}"`));
});
