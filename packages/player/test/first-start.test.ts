// The first start with no game found: a plain sentence naming the folder to put ROM files in,
// and a proper tab title. An empty config of its own under the
// project's gitignored local/ folder; no game data.

import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { NO_GAME_TITLE, gameScript, noRomMessage } from "../routes.ts";

const PROJECT = resolve(import.meta.dirname, "../../..");

/** A stand-in project root whose local/config.json holds `config`. */
function rootWith(name: string, config: object): string {
  const root = resolve(PROJECT, "local/test-first-start", name);
  mkdirSync(resolve(root, "local"), { recursive: true });
  writeFileSync(resolve(root, "local/config.json"), JSON.stringify(config));
  return root;
}

test("with an empty config the page names the genesis-roms folder and says what to do, with no developer words", () => {
  const root = rootWith("empty", {});
  const text = noRomMessage(root);
  assert.ok(text.includes(resolve(root, "genesis-roms")), text);
  assert.match(text, /^No games found yet\. Put your Mega Drive ROM files .* then reload this page\.$/);
  assert.doesNotMatch(text, /romPath|config\.json|local\//);
});

test("folders named by romFolders come first, then genesis-roms", () => {
  const root = rootWith("folders", { romFolders: ["E:/My Games/Mega Drive"] });
  const text = noRomMessage(root);
  assert.ok(text.indexOf("E:/My Games/Mega Drive") < text.indexOf(resolve(root, "genesis-roms")), text);
  assert.match(text, /one of these folders: /);
});

test("/game.js with no game gives the page a proper title and the sentence; with a game, neither", () => {
  const root = rootWith("empty", {});
  const script = gameScript(null, false, root);
  assert.match(script, /^export \{ NO_GAME as game \} from "\/packages\/machine\/src\/game\.ts";\n/);
  const place = JSON.parse(/export const place = (.*);\n$/.exec(script)![1]);
  assert.equal(place.title, NO_GAME_TITLE);
  assert.notEqual(place.title, "Genesis");
  assert.equal(place.noRom, noRomMessage(root));

  const found = { known: { path: "packages/games/x/index.ts", exported: "X", game: { id: "x" } }, plain: false } as unknown as Parameters<
    typeof gameScript
  >[0];
  const withGame = JSON.parse(/export const place = (.*);\n$/.exec(gameScript(found, true, root))![1]);
  assert.equal(withGame.noRom, undefined);
  assert.equal(withGame.title, undefined);
  assert.equal(withGame.canChangeGame, true);
  const plain = {
    plain: true,
    known: { path: "packages/machine/src/game.ts", exported: "NO_GAME", game: { id: "rom-12345678" } },
  } as unknown as Parameters<typeof gameScript>[0];
  assert.match(gameScript(plain, true, root), /"gameId":"rom-12345678"/);
});

test("the page's tab is titled before its script runs, and the player shows the server's sentence", () => {
  assert.match(readFileSync(resolve(import.meta.dirname, "../index.html"), "utf8"), new RegExp(`<title>${NO_GAME_TITLE}</title>`));
  // Power-on (poweron.ts) says it when there is no game.
  const player = readFileSync(resolve(import.meta.dirname, "../poweron.ts"), "utf8");
  assert.ok(player.includes("notice(place.noRom ||"), "the notice uses the sentence from /game.js");
  assert.ok(!player.includes("Set romPath in local/config.json"), "the developer's message is gone");
});
