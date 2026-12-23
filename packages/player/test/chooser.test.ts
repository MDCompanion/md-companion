// Finding games by their contents and choosing one: invented cartridge headers only, no game data.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { computeChecksum } from "../../machine/src/cartridge.ts";
import type { IncomingMessage } from "node:http";
import { candidateFiles, findGamesIn, withCopy } from "../../games/library.ts";
import { chooserPage, HIDDEN_KEY, MENU_BUTTON } from "../chooser.ts";
import { chooserEntries, cookiedGame, dataFolder, pageFor, storagePrefix } from "../routes.ts";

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

function folder(files: Record<string, Uint8Array>): string {
  const dir = mkdtempSync(join(tmpdir(), "psc-chooser-"));
  for (const [name, rom] of Object.entries(files)) writeFileSync(join(dir, name), rom);
  return dir;
}

test("games are found by their contents, not their file name; any Mega Drive ROM plays, a game's own copies under its proper title", () => {
  const dir = folder({
    "a.gen": cart("00005501-02", 0xc0000, false), // wrong checksum: the plain player
    "b.gen": cart("00005501-02", 0xc0000 + 0x8000, true), // wrong size (an overdump or a translation): the plain player
    "c.gen": cart("MK-1303 -00", 0xc0000, true), // right size, good checksum
    "d.bin": new Uint8Array(0x20000), // no "SEGA" in its header: not a Mega Drive ROM
    "notes.txt": new Uint8Array(10),
  });
  try {
    const found = findGamesIn(candidateFiles({ romFolders: [dir] }, dir));
    assert.deepEqual(
      found.map((g) => g.known.game.id.replace(/^rom-[0-9a-f]{8}$/, "rom-<crc>")),
      ["phantasy-star-3", "rom-<crc>", "rom-<crc>"],
      "the game first, then the plain copies in file order",
    );
    assert.equal(found[0].identity.support, "known-unverified");
    assert.equal(found[0].title, "Phantasy Star III", "the game's proper title, not the header's");
    assert.equal(found[0].note, "US version, no wide view or Tweaks", "an invented copy: not laid out like the game, so it loses them");
    assert.equal(found[0].plain, false);
    for (const plain of found.slice(1)) {
      assert.equal(plain.title, "INVENTED TITLE", "a plain copy under its header's title");
      assert.equal(plain.note, "Phantasy Star II, a changed copy: plays without wide view or Tweaks", "it says which game it is a copy of");
      assert.equal(plain.plain, true);
      assert.equal(plain.known.path, "packages/machine/src/game.ts", "the plain player");
      assert.equal(plain.known.game.title, "INVENTED TITLE");
      assert.equal(storagePrefix(plain.known.game.id), `${plain.known.game.id}.`, "its own settings");
    }
    assert.ok(found[1].path.endsWith("a.gen") && found[2].path.endsWith("b.gen"));
    // A usable copy appears: now both games are found.
    writeFileSync(join(dir, "e.gen"), cart("00005501-02", 0xc0000, true));
    assert.deepEqual(
      findGamesIn(candidateFiles({ romFolders: [dir] }, dir))
        .slice(0, 2)
        .map((g) => g.known.game.id),
      ["phantasy-star-2", "phantasy-star-3"],
    );
    // The player tidies the folder: a vanished file is simply not found.
    rmSync(join(dir, "c.gen"));
    assert.deepEqual(
      findGamesIn(candidateFiles({ romFolders: [dir] }, dir))
        .filter((g) => !g.plain)
        .map((g) => g.known.game.id),
      ["phantasy-star-2"],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every different copy of one game is kept, the best first; the same file twice is one copy", () => {
  const x = cart("1303", 0xc0000, true, 0);
  const dir = folder({ "x.gen": x, "y.gen": cart("1303", 0xc0000, true, 7), "z.gen": x });
  try {
    const found = findGamesIn(candidateFiles({ romFolders: [dir] }, dir));
    assert.equal(found.length, 1);
    assert.ok(found[0].path.endsWith("x.gen"), "of equal copies, the first found leads");
    assert.deepEqual(
      found[0].copies!.map((c) => c.path.replace(/\\/g, "/").split("/").pop()),
      ["x.gen", "y.gen"],
      "z.gen is x.gen again",
    );
    assert.ok(withCopy(found[0], 1).path.endsWith("y.gen"));
    assert.equal(withCopy(found[0], 5), found[0], "a copy that is not there: the best");
    // The page: ?copy= plays that copy, and the chooser's entry offers the choice.
    const page = pageFor(new URL("http://x/?play=phantasy-star-3&copy=1"), null, found);
    assert.ok(page.kind === "player" && page.game!.path.endsWith("y.gen") && page.copy === 1);
    const bad = pageFor(new URL("http://x/?play=phantasy-star-3&copy=9"), null, found);
    assert.ok(bad.kind === "player" && bad.game!.path.endsWith("x.gen") && bad.copy === 0);
    const [entry] = chooserEntries(found);
    assert.deepEqual(
      entry.copies!.map((c) => c.href),
      ["/?play=phantasy-star-3&copy=0", "/?play=phantasy-star-3&copy=1"],
    );
    assert.match(entry.copies![1].label, /^US version|^US: y\.gen$/);
    const html = chooserPage(chooserEntries(found));
    assert.match(html, /data-copies="\[\{&#34;label&#34;/);
    assert.match(html, /which copy\?/);
    assert.match(html, /Back to the games/);
    // The page's later requests carry the copy in a cookie; the saves stay the game's.
    const req = (cookie: string) => ({ headers: { cookie } }) as unknown as IncomingMessage;
    assert.ok(cookiedGame(req("psc-game=phantasy-star-3; psc-copy=1"), found)!.path.endsWith("y.gen"));
    assert.ok(cookiedGame(req("psc-game=phantasy-star-3"), found)!.path.endsWith("x.gen"));
    assert.equal(
      cookiedGame(req("psc-game=phantasy-star-3; psc-copy=1"), found)!.known.game.id,
      "phantasy-star-3",
      "one save folder per game, whichever copy",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the page: a chooser with several games, the game itself with one, ?play= picks", () => {
  const dir = folder({ "p2.gen": cart("00005501-02", 0xc0000, true), "p3.gen": cart("1303", 0xc0000, true) });
  try {
    const two = findGamesIn(candidateFiles({ romFolders: [dir] }, dir));
    assert.equal(pageFor(new URL("http://x/"), null, two).kind, "chooser");
    assert.equal(pageFor(new URL("http://x/?choose=1"), null, two).kind, "chooser");
    const picked = pageFor(new URL("http://x/?play=phantasy-star-3&bg=1"), null, two);
    assert.equal(picked.kind === "player" && picked.game?.known.game.id, "phantasy-star-3");
    const none = pageFor(new URL("http://x/?play=no-such-game"), null, two);
    assert.equal(none.kind === "player" && none.game, null);
    const one = pageFor(new URL("http://x/"), null, two.slice(0, 1));
    assert.equal(one.kind === "player" && one.game?.known.game.id, "phantasy-star-2");
    const html = chooserPage(chooserEntries(two));
    assert.ok(html.includes('href="/?play=phantasy-star-2"') && html.includes('href="/?play=phantasy-star-3"'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the first game keeps its folders and settings; the others have their own", () => {
  assert.equal(dataFolder("/tmp/t", "phantasy-star-4"), "/tmp/t");
  assert.ok(dataFolder("/tmp/t", "phantasy-star-2").replace(/\\/g, "/").endsWith("t/phantasy-star-2"));
  assert.equal(storagePrefix("phantasy-star-4"), "");
  assert.equal(storagePrefix("phantasy-star-3"), "phantasy-star-3.");
});

test("the chooser lists every game with a small tag for a wide view or Tweaks, one short note, and starts on the last game played", () => {
  const plain = {
    known: {
      game: {
        id: "plain",
        title: "Plain",
        identify: () => ({
          support: "not-this-game" as const,
          version: null,
          message: "",
          size: 0,
          crc32: "",
          sha1: "",
          checksumValid: false,
        }),
        wideView: undefined,
      },
      path: "invented.ts",
      exported: "game",
    },
    identity: { support: "supported" as const, version: "US", message: "plain", size: 0, crc32: "", sha1: "", checksumValid: true },
    path: "",
    title: "Plain",
  };
  const dir = folder({ "p2.gen": cart("00005501-02", 0xc0000, true) });
  try {
    const both = [...findGamesIn(candidateFiles({ romFolders: [dir] }, dir)), plain];
    const page = pageFor(new URL("http://x/"), "phantasy-star-2", both);
    assert.equal(page.kind, "chooser");
    if (page.kind !== "chooser") return;
    assert.deepEqual(
      page.games.map((g) => g.known.game.id),
      ["phantasy-star-2", "plain"],
      "every game, none hidden",
    );
    assert.equal(page.last, "phantasy-star-2");
    const entries = chooserEntries(page.games);
    assert.equal(entries[0].tag, "Panels", "this invented copy gets no wide view or Tweaks, so only its panels are tagged");
    assert.equal(entries[0].note, "US version, no wide view or Tweaks", "one short note, not the long text");
    assert.equal(entries[1].tag, "");
    const html = chooserPage(entries, page.last);
    assert.match(html, /<span class="g">Panels<\/span>/);
    assert.doesNotMatch(html, /Show every game|all=1|extras|module|reference|not yet verified/i);
    assert.match(html, /let at = 0;/);
    assert.match(chooserPage(entries, "plain"), /a\.dataset\.id === "plain"\)\);/, "the list starts on the last game played");
    assert.equal(
      pageFor(new URL("http://x/"), "no-such-game", both).kind === "chooser" &&
        (pageFor(new URL("http://x/"), "no-such-game", both) as { last: string | null }).last,
      null,
    );
    // A long list scrolls inside its box, and the highlight is kept in view (the top never lost).
    assert.match(html, /main \{ margin: auto;[^}]*max-height: 100vh; overflow: auto;/);
    assert.doesNotMatch(html, /align-items: center/);
    assert.match(html, /scrollIntoView\(\{ block: "nearest" \}\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the chooser offers Hide from list (right click, long press, X, Delete) and a line to bring hidden games back", () => {
  const html = chooserPage([
    { id: "a", title: "A", note: "" },
    { id: "b", title: "B", note: "" },
  ]);
  assert.match(html, /X, Delete or a right click to hide a game/);
  assert.match(html, /addEventListener\("contextmenu"/);
  assert.match(html, /"Hide from list"/);
  assert.match(html, /"Show hidden games \(" \+ n \+ "\)"/);
  assert.ok(html.includes(`menu: b(${MENU_BUTTON})`));
  assert.match(html, new RegExp(`const HIDDEN_KEY = "${HIDDEN_KEY}"`));
  // The hidden list lives in the browser: nothing in the page writes to the server.
  assert.doesNotMatch(html, /fetch\(/);
});
