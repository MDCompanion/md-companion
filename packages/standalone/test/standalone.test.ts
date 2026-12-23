// The player with no server: its stand-in for the server's routes answers as the
// server does, its library takes the same copies as the server's, and its build is a folder a web
// view can show with no Node. Invented cartridge headers only, no game data.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { computeChecksum } from "../../machine/src/cartridge.ts";
import { ALL_GAMES, GAMES } from "../../games/index.ts";
import { createPlayRoutes, pageFor as serverPageFor, storagePrefix as serverPrefix } from "../../player/routes.ts";
import {
  HANDHELD_DEFAULTS,
  answerCopy,
  identifyPicked,
  keepPicked,
  pageFor,
  romKeyFor,
  seedDefaults,
  storagePrefix,
  storedGames,
  tagFor,
} from "../library.ts";
import type { StoredGame } from "../library.ts";
import { LOG_KEEP, MemoryStore, answer } from "../routes.ts";
import { build } from "../cli/build.ts";
import { makeZip } from "../../archive/test/makezip.ts";

/** An invented cartridge: zeros with a header naming a product code, optionally a good checksum. */
function cart(code: string, size: number, goodChecksum: boolean, fill = 0): Uint8Array {
  const rom = new Uint8Array(size).fill(fill);
  const put = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) rom[at + i] = text.charCodeAt(i);
  };
  put(0x100, "SEGA MEGA DRIVE ");
  put(0x150, "INVENTED   TITLE");
  put(0x180, `GM ${code}`);
  put(0x1f0, "U");
  const sum = computeChecksum(rom) ^ (goodChecksum ? 0 : 1);
  rom[0x18e] = sum >> 8;
  rom[0x18f] = sum & 0xff;
  return rom;
}

type Step = { method: string; path: string; body?: number[]; pause?: boolean };

/** What the page does with its saves, in the order a session might: every kind of file, and the refusals. */
const SESSION: Step[] = [
  { method: "GET", path: "/save/slots" },
  { method: "PUT", path: "/save/state3", body: [1, 2, 3] },
  { method: "PUT", path: "/save/thumb3", body: [0x89, 0x50] },
  { method: "PUT", path: "/save/thumb7", body: [0x89, 0x50] },
  { method: "GET", path: "/save/slots" },
  { method: "GET", path: "/save/thumb3" },
  { method: "GET", path: "/save/state3" },
  { method: "GET", path: "/save/state4" },
  { method: "GET", path: "/save/autos" },
  { method: "GET", path: "/save/auto0" },
  { method: "PUT", path: "/save/auto", body: [1], pause: true },
  { method: "PUT", path: "/save/autothumb0", body: [0x89, 1] },
  { method: "PUT", path: "/save/auto", body: [2], pause: true },
  { method: "PUT", path: "/save/auto", body: [3], pause: true },
  { method: "PUT", path: "/save/autothumb2", body: [0x89, 3] },
  { method: "PUT", path: "/save/auto", body: [4], pause: true },
  { method: "GET", path: "/save/autos" },
  { method: "GET", path: "/save/auto0" },
  { method: "GET", path: "/save/autothumb0" },
  { method: "GET", path: "/save/autothumb1" },
  { method: "PUT", path: "/save/auto2", body: [9] },
  { method: "PUT", path: "/save/autothumb3", body: [9] },
  { method: "PUT", path: "/save/autothumb1", body: [9] },
  { method: "GET", path: "/save/tags" },
  { method: "PUT", path: "/save/tags", body: [...new TextEncoder().encode('["a1",null]')] },
  { method: "GET", path: "/save/tags" },
  { method: "GET", path: "/save/view?tag=bad!" },
  { method: "GET", path: "/save/view?tag=abc" },
  { method: "PUT", path: "/save/view?tag=abc", body: [...new TextEncoder().encode("{}")] },
  { method: "GET", path: "/save/view?tag=abc" },
  { method: "GET", path: "/save/viewcart" },
  { method: "PUT", path: "/save/viewcart", body: [...new TextEncoder().encode('{"version":1}')] },
  { method: "GET", path: "/save/viewcart" },
  { method: "GET", path: "/save/battery" },
  { method: "PUT", path: "/save/battery", body: [7, 7] },
  { method: "GET", path: "/save/battery" },
  { method: "GET", path: "/save/nothing" },
  { method: "GET", path: "/dev-state/someone" },
  { method: "GET", path: "/favicon.ico" },
];

/** An answer reduced to what the page reads: status, type, body; save times only as "there". */
function seen(status: number, type: string | null, body: Uint8Array): string {
  let text = new TextDecoder().decode(body);
  if (type === "application/json") text = text.replace(/"savedAt":\d+/g, '"savedAt":"t"');
  return `${status} ${type ?? ""} ${text}`;
}

test("the page's stand-in answers every save request as the server does", async () => {
  const dir = mkdtempSync(join(tmpdir(), "psc-standalone-"));
  const routes = createPlayRoutes(null, dir);
  const server = createServer(async (req, res) => {
    if (!(await routes(req, res, new URL(req.url ?? "/", "http://127.0.0.1")))) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const store = new MemoryStore();
  try {
    for (const step of SESSION) {
      const body = step.body ? new Uint8Array(step.body) : undefined;
      const res = await fetch(base + step.path, { method: step.method, body });
      const fromServer = seen(res.status, res.headers.get("content-type"), new Uint8Array(await res.arrayBuffer()));
      const url = new URL(step.path, "http://x");
      const a = await answer(store, "phantasy-star-2", {
        method: step.method,
        path: url.pathname,
        query: url.searchParams,
        body: body ?? null,
      });
      assert.ok(a, step.path);
      const fromPage = seen(a.status, a.type || null, a.body ?? new Uint8Array(0));
      assert.equal(fromPage, fromServer, `${step.method} ${step.path}`);
      if (step.pause) await new Promise((done) => setTimeout(done, 15)); // so that the files' times differ
    }
  } finally {
    await new Promise((done) => server.close(done));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the stand-in keeps each game's saves apart, hands out the picked ROM, and has no companion", async () => {
  const store = new MemoryStore();
  const req = (method: string, path: string, body: number[] | null = null) => ({
    method,
    path,
    query: new URLSearchParams(),
    body: body ? new Uint8Array(body) : null,
  });
  assert.equal((await answer(store, "phantasy-star-2", req("GET", "/rom")))!.status, 404);
  await store.set("rom/phantasy-star-2", new Uint8Array([5, 6]));
  assert.deepEqual((await answer(store, "phantasy-star-2", req("GET", "/rom")))!.body, new Uint8Array([5, 6]));
  assert.equal((await answer(store, "phantasy-star-3", req("GET", "/rom")))!.status, 404);
  await answer(store, "phantasy-star-2", req("PUT", "/save/battery", [1]));
  assert.equal((await answer(store, "phantasy-star-3", req("GET", "/save/battery")))!.status, 204);
  assert.deepEqual(await store.keys("save/"), ["save/phantasy-star-2/battery.bin"]);
  const hello = JSON.parse(new TextDecoder().decode((await answer(store, "phantasy-star-2", req("GET", "/native/hello")))!.body!));
  assert.deepEqual(hello, { companion: false, owner: "" });
  assert.equal((await answer(store, "phantasy-star-2", req("POST", "/native/push", [1])))!.status, 404);
  // Other addresses are not the stand-in's: they go to the network.
  assert.equal(await answer(store, "phantasy-star-2", req("GET", "/packages/player/player.js")), null);
});

test("the page's log keeps only its newest part", async () => {
  const store = new MemoryStore();
  const line = new Uint8Array(100 << 10).fill(0x61);
  for (let i = 0; i < 8; i++)
    await answer(store, "phantasy-star-4", { method: "POST", path: "/log", query: new URLSearchParams(), body: line });
  assert.equal((await store.get("log"))!.bytes.length, LOG_KEEP);
});

test("any Mega Drive ROM picked is taken, as on the PC: a game's own copy under its proper title, any other with the plain player; only other files are refused", () => {
  assert.deepEqual(identifyPicked(new Uint8Array(100)), { ok: false, reason: "not a Mega Drive ROM" });
  assert.equal(identifyPicked(new Uint8Array(0x20000)).ok, false, "no SEGA in the header");
  for (const [rom, why] of [
    [cart("00005501-02", 0xc0000, false), "wrong checksum"],
    [cart("00005501-02", 0xc0000 + 0x8000, true), "wrong size"],
    [cart("ZZ-9999 -00", 0xc0000, true), "no game here knows it"],
  ] as const) {
    const p = identifyPicked(rom, "x.gen");
    assert.ok(p.ok, why);
    assert.match(p.game.id, /^rom-[0-9a-f]{8}$/, why);
    assert.equal(p.game.title, "INVENTED TITLE", `${why}: the header's title`);
    // A copy of a known game says which game it is; a cartridge no game knows says only that it plays plainly.
    const note =
      why === "no game here knows it"
        ? "Plays without wide view or Tweaks"
        : "Phantasy Star II, a changed copy: plays without wide view or Tweaks";
    assert.equal(p.game.note, note, why);
    assert.equal(p.game.plain, true, why);
    assert.equal(tagFor(p.game), "", why);
  }
  const ok = identifyPicked(cart("MK-1303 -00", 0xc0000, true), "ps3.gen");
  assert.ok(ok.ok);
  assert.equal(ok.game.id, "phantasy-star-3");
  assert.equal(ok.game.title, "Phantasy Star III", "the game's proper title, not the header's");
  assert.equal(ok.game.note, "US version, no wide view or Tweaks");
  assert.equal(ok.copy.file, "ps3.gen");
  assert.equal(ok.copy.rom, "rom/phantasy-star-3");
});

test("the page shown follows the server's rules, with the ROM picker when nothing is kept", () => {
  const g = (id: string): StoredGame => ({ id, title: id, note: "" });
  const two = [g("phantasy-star-3"), g("phantasy-star-2")];
  assert.deepEqual(pageFor("", []), { kind: "pick" });
  assert.deepEqual(pageFor("?pick=1", two), { kind: "pick" });
  assert.deepEqual(pageFor("", two), { kind: "chooser", games: [two[1], two[0]] }, "in alphabetical order");
  assert.deepEqual(pageFor("?choose=1", [two[0]]), { kind: "chooser", games: [two[0]] });
  assert.deepEqual(pageFor("", [two[0]]), { kind: "player", game: two[0] });
  assert.deepEqual(pageFor("?play=phantasy-star-3", two), { kind: "player", game: two[0] });
  assert.deepEqual(pageFor("?play=phantasy-star-4", two), { kind: "player", game: null });
  // The server makes the same choices for the same addresses.
  const found = two.map((s) => ({ known: GAMES.find((k) => k.game.id === s.id)!, identity: {} as never, path: "", title: s.title }));
  for (const search of ["", "?choose=1", "?play=phantasy-star-3"]) {
    const server = serverPageFor(new URL("http://x/" + search), null, found);
    const page = pageFor(search, two);
    assert.equal(page.kind, server.kind, search);
  }
});

test("the chooser lists the games alphabetically, ignoring a leading The, on the server and with no server alike", () => {
  // Invented titles, given in the project's order; the list itself is not reordered.
  const titles: [string, string][] = [
    ["phantasy-star-4", "Phantasy Star IV"],
    ["phantasy-star-2", "Phantasy Star II"],
    ["phantasy-star-3", "phantasy star III"],
    ["gauntlet-4", "Gauntlet IV"],
    ["sonic-2", "Sonic 10"],
    ["sonic-1", "Sonic 2"],
    ["taz-mania", "The Apple"],
    ["columns", "Columns"],
  ];
  const stored = titles.map(([id, title]): StoredGame => ({ id, title, note: "" }));
  const want = ["taz-mania", "columns", "gauntlet-4", "phantasy-star-2", "phantasy-star-3", "phantasy-star-4", "sonic-1", "sonic-2"];
  const found = stored.map((s) => ({ known: ALL_GAMES.find((k) => k.game.id === s.id)!, identity: {} as never, path: "", title: s.title }));
  for (const search of ["", "?choose=1"]) {
    const page = pageFor(search, stored);
    assert.deepEqual(page.kind === "chooser" && page.games.map((g) => g.id), want, `${search}: every game, the plain ones too`);
    const server = serverPageFor(new URL("http://x/" + search), null, found);
    assert.deepEqual(server.kind === "chooser" && server.games.map((g) => g.known.game.id), want, `${search}: the server's chooser agrees`);
  }
  assert.deepEqual(
    stored.map((g) => g.id),
    titles.map(([id]) => id),
    "the stored list keeps its order",
  );
  assert.equal(found[0].known.game.id, "phantasy-star-4", "the server's found list keeps the project's order");
});

test("a second copy never silently replaces the first: the better is played, the line asks once, and saves stay the game's", async () => {
  const store = new MemoryStore();
  const first = cart("MK-1303 -00", 0xc0000, true, 0);
  const second = cart("MK-1303 -00", 0xc0000, true, 7);
  // A new game, then the same copy again, then a refusal: one short line each, refusals last.
  let lines = await keepPicked(store, [
    { name: "notes.txt", bytes: new Uint8Array(10) },
    { name: "ps3.gen", bytes: first },
  ]);
  assert.deepEqual(
    lines.map((l) => l.text),
    ["ps3.gen: Phantasy Star III", "notes.txt: not a Mega Drive ROM"],
  );
  assert.equal(lines[0].added, true);
  lines = await keepPicked(store, [{ name: "again.gen", bytes: first }]);
  assert.deepEqual(
    lines.map((l) => [l.text, !!l.ask]),
    [["again.gen: Phantasy Star III (already kept)", false]],
  );
  await answer(store, "phantasy-star-3", { method: "PUT", path: "/save/battery", query: new URLSearchParams(), body: new Uint8Array([9]) });
  // A different copy, no better: the one kept stays until the player answers.
  lines = await keepPicked(store, [{ name: "other.gen", bytes: second }]);
  assert.equal(lines[0].text, "other.gen: Phantasy Star III, US copy (you already have an equal or better copy)");
  assert.deepEqual(lines[0].ask!.choices, ["both", "new"]);
  assert.deepEqual((await store.get("rom/phantasy-star-3"))!.bytes[0x200], 0, "not replaced");
  assert.equal(await answerCopy(store, lines[0].ask!, "both"), "Both copies are kept: the game's entry asks which to play.");
  let [game] = await storedGames(store);
  assert.deepEqual(
    game.copies!.map((c) => c.file),
    ["ps3.gen", "other.gen"],
  );
  assert.equal(romKeyFor(game, 0), "rom/phantasy-star-3");
  assert.notEqual(romKeyFor(game, 1), "rom/phantasy-star-3");
  assert.equal(romKeyFor(game, 9), "rom/phantasy-star-3", "a copy that is not there: the first");
  // Each copy hands out its own ROM; both find the same saves (a save belongs to the game).
  const get = (path: string, key: string) =>
    answer(store, "phantasy-star-3", { method: "GET", path, query: new URLSearchParams(), body: null }, key);
  assert.equal((await get("/rom", romKeyFor(game, 1)))!.body![0x200], 7);
  assert.equal((await get("/rom", romKeyFor(game, 0)))!.body![0x200], 0);
  assert.deepEqual((await get("/save/battery", romKeyFor(game, 1)))!.body, new Uint8Array([9]));
  // "Use the new one" plays the new copy instead.
  const fresh = new MemoryStore();
  await keepPicked(fresh, [{ name: "ps3.gen", bytes: first }]);
  const [line] = await keepPicked(fresh, [{ name: "other.gen", bytes: second }]);
  assert.equal(await answerCopy(fresh, line.ask!, "new"), "The new copy is played from now on.");
  [game] = await storedGames(fresh);
  assert.deepEqual(
    game.copies!.map((c) => c.file),
    ["other.gen"],
  );
  assert.equal((await fresh.get("rom/phantasy-star-3"))!.bytes[0x200], 7);
  // A better copy than the one kept is played from now on, and the old one can still be kept.
  const worse: StoredGame = {
    id: "phantasy-star-3",
    title: "Phantasy Star III",
    note: "",
    copies: [{ rom: "rom/phantasy-star-3", version: "", note: "", extras: false, rank: 0.5, sum: "OLD", file: "old.gen" }],
  };
  const third = new MemoryStore();
  await third.set("rom/phantasy-star-3", second);
  await third.set("game/phantasy-star-3", new TextEncoder().encode(JSON.stringify(worse)));
  const [better] = await keepPicked(third, [{ name: "good.gen", bytes: first }]);
  assert.equal(better.text, "good.gen: Phantasy Star III, US copy (a better copy, played from now on)");
  assert.deepEqual(better.ask!.choices, ["both"]);
  assert.equal((await third.get("rom/phantasy-star-3"))!.bytes[0x200], 0);
  await answerCopy(third, better.ask!, "both");
  [game] = await storedGames(third);
  assert.deepEqual(
    game.copies!.map((c) => c.file),
    ["good.gen", "old.gen"],
  );
  assert.equal((await third.get(romKeyFor(game, 1)))!.bytes[0x200], 7, "the old copy kept beside it");
});

test("a game kept before copies were kept is looked at again once: its proper title and short note", async () => {
  const store = new MemoryStore();
  await store.set("rom/phantasy-star-3", cart("MK-1303 -00", 0xc0000, true));
  await store.set(
    "game/phantasy-star-3",
    new TextEncoder().encode(
      JSON.stringify({
        id: "phantasy-star-3",
        title: "INVENTED TITLE",
        note: "Phantasy Star III, US version: known, not yet verified. It has not been compared with the reference here and may misbehave.",
      }),
    ),
  );
  const [game] = await storedGames(store);
  assert.equal(game.title, "Phantasy Star III");
  assert.equal(game.note, "US version, no wide view or Tweaks");
  assert.equal(game.copies!.length, 1);
  assert.equal(
    JSON.parse(new TextDecoder().decode((await store.get("game/phantasy-star-3"))!.bytes)).title,
    "Phantasy Star III",
    "written back",
  );
});

test("each game's settings are kept under the same names as with the server", () => {
  for (const known of GAMES) assert.equal(storagePrefix(known.game.id), serverPrefix(known.game.id));
});

test("a handheld starts with the bigger picture, square pixels and Fit scaling, and never loses a choice", () => {
  const kept = new Map<string, string>([
    ["sfp.shape", "tv"],
    ["sfp.phantasy-star-2.view", "original"],
  ]);
  const written = seedDefaults(
    (k) => kept.get(k) ?? null,
    (k, v) => kept.set(k, v),
    GAMES.map((g) => g.game.id),
  );
  assert.equal(kept.get("sfp.shape"), "tv", "the player's own choice stays");
  assert.equal(kept.get("sfp.phantasy-star-2.view"), "original");
  assert.equal(kept.get("sfp.view"), "fill", "the project's first game keeps its settings without a prefix");
  assert.equal(kept.get("sfp.phantasy-star-3.view"), "fill");
  assert.equal(kept.get("sfp.scaling"), "fit");
  assert.deepEqual(written.sort(), [
    "sfp.aerobiz-supersonic.view",
    "sfp.aladdin.view",
    "sfp.alien-3.view",
    "sfp.asterix-and-the-great-rescue.view",
    "sfp.bart-vs-the-space-mutants.view",
    "sfp.battletech.view",
    "sfp.beyond-oasis.view",
    "sfp.castle-of-illusion.view",
    "sfp.castlevania-bloodlines.view",
    "sfp.contra-hard-corps.view",
    "sfp.crack-down.view",
    "sfp.crusader-of-centy.view",
    "sfp.dd-warriors-eternal-sun.view",
    "sfp.desert-strike.view",
    "sfp.dune.view",
    "sfp.ecco-the-dolphin.view",
    "sfp.ecco-tides-of-time.view",
    "sfp.fantastic-dizzy.view",
    "sfp.gauntlet-4.view",
    "sfp.gods.view",
    "sfp.golden-axe-2.view",
    "sfp.golden-axe-3.view",
    "sfp.golden-axe.view",
    "sfp.gunstar-heroes.view",
    "sfp.herzog-zwei.view",
    "sfp.jungle-strike.view",
    "sfp.kid-chameleon.view",
    "sfp.landstalker.view",
    "sfp.light-crusader.view",
    "sfp.might-and-magic-2.view",
    "sfp.monster-world-4.view",
    "sfp.phantasy-star-3.view",
    "sfp.quackshot.view",
    "sfp.rings-of-power.view",
    "sfp.rolo-to-the-rescue.view",
    "sfp.scaling",
    "sfp.shadowrun.view",
    "sfp.shining-force-2.view",
    "sfp.shining-force.view",
    "sfp.shining-in-the-darkness.view",
    "sfp.shinobi-iii.view",
    "sfp.sonic-1.view",
    "sfp.sonic-2.view",
    "sfp.sonic-3-and-knuckles.view",
    "sfp.starflight.view",
    "sfp.streets-of-rage-2.view",
    "sfp.streets-of-rage-3.view",
    "sfp.streets-of-rage.view",
    "sfp.strider.view",
    "sfp.sword-of-vermilion.view",
    "sfp.taz-mania.view",
    "sfp.the-lost-vikings.view",
    "sfp.theme-park.view",
    "sfp.thunder-force-2.view",
    "sfp.thunder-force-3.view",
    "sfp.tiny-toon-busters-hidden-treasure.view",
    "sfp.toejam-and-earl.view",
    "sfp.view",
    "sfp.wonder-boy-in-monster-world.view",
    "sfp.world-of-illusion.view",
    "sfp.x-men-2.view",
    "sfp.ys-3.view",
  ]);
  assert.deepEqual(
    seedDefaults(
      (k) => kept.get(k) ?? null,
      (k, v) => kept.set(k, v),
      GAMES.map((g) => g.game.id),
    ),
    [],
    "a second start writes nothing",
  );
  assert.deepEqual(HANDHELD_DEFAULTS.map((d) => d.key).sort(), ["scaling", "shape", "view"]);
});

test("the build is plain JavaScript a web view can show: every import found, no Node, no game data", () => {
  const out = mkdtempSync(join(tmpdir(), "psc-build-"));
  try {
    const { files } = build(out);
    assert.ok(files.includes("index.html"));
    assert.ok(files.includes("LICENSE.txt") && files.includes("THIRD_PARTY.md"), "the licence and notices go with the page");
    assert.ok(files.includes("packages/standalone/boot.js"));
    assert.ok(files.includes("packages/player/player.js"));
    for (const known of GAMES) assert.ok(files.includes(known.path.replace(/\.ts$/, ".js")), known.path);
    // Only the page, its scripts and the licence notices: no ROM, save, state or anything else.
    for (const f of files) assert.match(f, /^(index\.html|LICENSE\.txt|THIRD_PARTY\.md|packages\/[a-z0-9/-]+\.js)$/, f);
    assert.ok(!files.some((f) => /\/(test|cli)\//.test(f)), "no tests or command-line tools");
    for (const f of files.filter((f) => f.endsWith(".js"))) {
      const js = readFileSync(join(out, f), "utf8");
      assert.doesNotMatch(js, /\bfrom\s*["']node:/, f);
      assert.doesNotMatch(js, /^\s*(export )?interface /m, `${f}: types are stripped`);
      // Every relative import names a .js file that is in the folder.
      for (const m of js.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](\.{1,2}\/[^"'\n]+)["']/g)) {
        const target = resolve(dirname(join(out, f)), m[1]);
        if (m[1].endsWith(".ts") && !existsSync(target.replace(/\.ts$/, ".js"))) continue; // a path quoted in a comment
        assert.match(m[1], /\.js$/, `${f}: ${m[1]}`);
        assert.ok(existsSync(target), `${f}: ${m[1]}`);
      }
    }
    const page = readFileSync(join(out, "index.html"), "utf8");
    assert.match(page, /src="\/packages\/standalone\/boot\.js"/);
    assert.match(page, /<html lang="en">/, "the player's own defaults unless asked");
    build(out, { handheld: true });
    assert.match(readFileSync(join(out, "index.html"), "utf8"), /<html lang="en" data-defaults="handheld">/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the chooser lists every game kept, tagging those with a wide view or Tweaks; ?play= opens any", () => {
  const g = (id: string): StoredGame => ({ id, title: id, note: "" });
  const stored = [g("columns"), g("sonic-1"), g("shining-in-the-darkness")];
  const page = pageFor("", stored);
  assert.equal(page.kind, "chooser");
  if (page.kind === "chooser")
    assert.deepEqual(
      page.games.map((game) => game.id),
      ["columns", "shining-in-the-darkness", "sonic-1"],
      "alphabetical, none hidden",
    );
  assert.deepEqual(stored.map(tagFor), ["", "Wide view", "Tweaks"]);
  assert.deepEqual(pageFor("?play=columns", stored), { kind: "player", game: g("columns") });
  assert.equal(pageFor("?all=1", stored).kind, "player", "?all=1 means nothing now");
});

test("a ROM picked in a .zip is kept unpacked under its own name, as the same game and copy as the plain file", async () => {
  const rom = cart("MK-1303 -00", 0xc0000, true, 0);
  const zip = makeZip([
    { name: "readme.txt", data: new TextEncoder().encode("hi") },
    { name: "Phantasy Star III/ps3.gen", data: rom },
  ]);
  const store = new MemoryStore();
  const bad = makeZip([{ name: "ps3.gen", data: rom, method: 0, flags: 1 }]);
  const lines = await keepPicked(store, [
    { name: "broken.zip", bytes: bad },
    { name: "ps3.zip", bytes: zip },
    { name: "x.7z", bytes: new Uint8Array([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]) },
  ]);
  assert.deepEqual(
    lines.map((l) => [l.ok, l.text.split(";")[0].split(" (")[0]]),
    [
      [true, "ps3.zip: Phantasy Star III"],
      [false, "broken.zip: ps3.gen is encrypted"],
      [false, "x.7z: This .7z file could not be read"],
    ],
  );
  const [game] = await storedGames(store);
  assert.equal(game.copies![0].file, "ps3.gen", "the ROM's own name, not the archive's");
  assert.deepEqual((await store.get("rom/phantasy-star-3"))!.bytes, rom, "one unpacked copy kept");
  // The same ROM as a plain file afterwards is the copy already kept.
  const [again] = await keepPicked(store, [{ name: "ps3.gen", bytes: rom }]);
  assert.equal(again.text, "ps3.gen: Phantasy Star III (already kept)");
});
