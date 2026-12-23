// HTTP routes of the browser player, usable by any Node server: the stand-alone one in
// server.ts, or another host that also serves panels.
//
// They hand out the page's scripts (the TypeScript under packages/, with type annotations
// stripped by Node, so those files hold only erasable TypeScript; each at the path it has in the repository), a one-line script naming the
// game module that goes with the ROM, the user's own ROM from the path in local/config.json,
// and the files in the save folder (saved states, autosaves, the cartridge's save memory: all
// game data, gitignored). With a `companion` given, they also accept what the page sends for a
// companion's panels.

import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { listCampaigns } from "../companion-kit/src/store.ts";
import { safeName } from "../companion-kit/src/pagelog.ts";
import { SAVE_FILE, SLOT_COUNT } from "./states.ts";
import { LOG_BODY_MAX, checkLines, isLogRoute, listed, logTarget, newMeta, wholeLines } from "../companion-kit/src/logroutes.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { resolve } from "node:path";
import { GAMES } from "../games/index.ts";
import { byTitle } from "./chooser.ts";
import type { ChooserEntry } from "./chooser.ts";
import { featureTag } from "../games/copies.ts";
import { copyLabel, defaultGame, readConfig, withCopy } from "../games/library.ts";
import { playerGameList, romFileBytes } from "./archives.ts";
import { ARCHIVE_WORDS } from "../archive/index.ts";
import { cartridgeImage } from "../games/romfile.ts";
import type { FoundGame } from "../games/library.ts";
import { decodeState } from "../machine/src/state.ts";
import { AUTOSAVE_FILES, SAVE_LIMITS, SMALL_SAVE_FILES, nextAutoFile, viewFile } from "./autosave.ts";
import { keepFile } from "../companion-kit/src/keep.ts";
import type { AutoInfo } from "./autosave.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const PACKAGES = resolve(ROOT, "packages");

export interface CompanionSink {
  /** Snapshot and events from the page; returns commands for it. */
  deliver(d: {
    frame: number;
    ram: Uint8Array | null;
    events: { frame: number; kind: string; fields: Record<string, string>; data: Uint8Array }[];
  }): string[];
  /** A screen picture the page made for a "shot <path>" command. */
  acceptShot(path: string, png: Uint8Array, frame: number): boolean;
}

/**
 * One sink for every request, or a lookup by the game the request is for. The lookup is how the
 * server keeps a companion on only while that game is playing.
 */
export type CompanionSource = CompanionSink | null | ((game: FoundGame | null) => CompanionSink | null);

function send(res: ServerResponse, status: number, type: string, body: string | Uint8Array): void {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(body);
}

function script(path: string): string {
  // Node removes the type annotations; what is left is plain JavaScript the browser can run.
  return stripTypeScriptTypes(readFileSync(path, "utf8"));
}

export function romPath(): string | null {
  const cfgFile = resolve(ROOT, "local/config.json");
  if (!existsSync(cfgFile)) return null;
  const cfg = JSON.parse(readFileSync(cfgFile, "utf8"));
  return cfg.romPath && existsSync(cfg.romPath) ? cfg.romPath : null;
}

/** The tab's title when no game was found (in place of the plain player's "Genesis"). */
export const NO_GAME_TITLE = "MD Companion";

/**
 * What the page says when no game was found: one plain sentence naming the folders the server
 * looks in (romFolders in local/config.json, then the repository's genesis-roms folder; the same
 * list as library.ts, candidateFiles). The server's console line says the same.
 */
export function noRomMessage(root = ROOT): string {
  const folders = [...(readConfig(root).romFolders ?? []), resolve(root, "genesis-roms")];
  const where = folders.length === 1 ? `the folder ${folders[0]}` : `one of these folders: ${folders.join(", ")}`;
  return `No games found yet. Put your Mega Drive ROM files (.gen, .md, .bin or .smd, or ${ARCHIVE_WORDS} holding one) in ${where}, then reload this page.`;
}

/**
 * The one-line script /game.js answers: the game module that goes with the ROM (else the plain
 * player) and the page's place among the games. With no game, the tab's title and the
 * first-start sentence (noRomMessage, `root` being the folder whose local/config.json is read).
 */
export function gameScript(g: FoundGame | null, canChangeGame: boolean, root = ROOT): string {
  const known = g ? g.known : { path: "packages/machine/src/game.ts", exported: "NO_GAME" };
  // How the page keeps this game's settings apart, and whether it offers "Change game".
  // A copy played with the plain player names itself by its header's title.
  const place = {
    gameId: g?.known.game.id,
    storagePrefix: g ? storagePrefix(g.known.game.id) : "",
    canChangeGame,
    ...(g?.plain ? { title: g.title } : {}),
    ...(g ? {} : { title: NO_GAME_TITLE, noRom: noRomMessage(root) }),
  };
  return `export { ${known.exported} as game } from "/${known.path}";\nexport const place = ${JSON.stringify(place)};\n`;
}

/** Where a game's saved states and save memory are kept: one folder per game. */
export function saveFolder(gameId: string): string {
  return resolve(ROOT, "local/runtime-save", gameId);
}

/**
 * Where a game's companion keeps its playthrough logs: local/companion/<game>, or
 * <data folder>/companion/<game> with --data (as server.ts gives a game's Node host).
 */
export function companionFolder(gameId: string, dataDir?: string): string {
  return dataDir ? resolve(dataDir, "companion", gameId) : resolve(ROOT, "local/companion", gameId);
}

/**
 * A game's folder inside a folder given with --data. The project's first game (GAMES[0]) keeps
 * the folder itself; every other game has a folder of its own inside it.
 */
export function dataFolder(dataDir: string, gameId: string): string {
  return GAMES[0] && GAMES[0].game.id === gameId ? dataDir : resolve(dataDir, gameId);
}

/**
 * The prefix of a game's remembered settings in the page's storage: none for the project's first
 * game, the game's id for the others.
 */
export function storagePrefix(gameId: string): string {
  return GAMES[0] && GAMES[0].game.id === gameId ? "" : `${gameId}.`;
}

/** The name of the cookie that carries the chosen game from the page to these routes. */
export const GAME_COOKIE = "psc-game";

export function cookieGame(req: IncomingMessage): string | null {
  const m = /(?:^|;\s*)psc-game=([a-z0-9-]+)/.exec(String(req.headers.cookie ?? ""));
  return m ? m[1] : null;
}

/** The cookie that carries which copy of the chosen game is played (0, the best, when absent). */
export const COPY_COOKIE = "psc-copy";

export function cookieCopy(req: IncomingMessage): number {
  const m = /(?:^|;\s*)psc-copy=([0-9]{1,2})/.exec(String(req.headers.cookie ?? ""));
  return m ? Number(m[1]) : 0;
}

/**
 * What "/" should show. `play` (?play=<id>) picks that game, and `copy` (?copy=<n>) one of its
 * copies (0, the best, by default). With no query and more than one game found, or `choose=1`,
 * the chooser, which lists every game found (a game the player has is
 * never hidden; a small tag marks the games with a wide view or Tweaks), in alphabetical order
 * (chooser.ts, byTitle; `found` keeps the project's order), with `last` the game the cookie names
 * (the last one played), which the list starts on. Otherwise the default (romPath, else the first
 * found).
 */
export function pageFor(
  url: URL,
  cookie: string | null,
  found: FoundGame[] = playerGameList(),
): { kind: "chooser"; games: FoundGame[]; last: string | null } | { kind: "player"; game: FoundGame | null; copy: number } {
  const play = url.searchParams.get("play");
  if (play) {
    const game = found.find((g) => g.known.game.id === play) ?? null;
    const asked = Number(url.searchParams.get("copy") ?? 0);
    const copy = game && Number.isInteger(asked) && asked > 0 && asked < (game.copies?.length ?? 1) ? asked : 0;
    return { kind: "player", game: game ? withCopy(game, copy) : null, copy };
  }
  if (url.searchParams.get("choose") === "1" || (url.search === "" && found.length > 1)) {
    const last = cookie && found.some((g) => g.known.game.id === cookie) ? cookie : null;
    return {
      kind: "chooser",
      games: byTitle(
        found,
        (g) => g.title,
        (g) => g.known.game.id,
      ),
      last,
    };
  }
  // The companion's own window keeps the game its page chose.
  const byCookie = cookie ? found.find((g) => g.known.game.id === cookie) : undefined;
  if (byCookie && url.searchParams.get("panels") === "1") return { kind: "player", game: byCookie, copy: 0 };
  return { kind: "player", game: defaultGame(found), copy: 0 };
}

/** The chooser's entries for the games found (already in the chooser's order). */
export function chooserEntries(games: FoundGame[]): ChooserEntry[] {
  return games.map((g) => {
    const id = g.known.game.id;
    const copies =
      g.copies && g.copies.length > 1 ? g.copies.map((c, i) => ({ label: copyLabel(c), href: `/?play=${id}&copy=${i}` })) : undefined;
    return {
      id,
      title: g.title,
      note: g.note ?? "",
      tag: g.plain ? "" : featureTag(g.known, g.extras !== false, true),
      ...(copies ? { copies } : {}),
    };
  });
}

/** The game a request is for: the one the cookie names (with its copy), else the default. */
export function cookiedGame(req: IncomingMessage, found: FoundGame[]): FoundGame | null {
  const id = cookieGame(req);
  const g = id ? found.find((f) => f.known.game.id === id) : undefined;
  return g ? withCopy(g, cookieCopy(req)) : defaultGame(found);
}

/** Writes a save safely (a temporary file renamed over the old one: keep.ts) and answers; a failed write keeps the old file and answers 500. */
function keep(res: ServerResponse, file: string, body: Uint8Array): void {
  if (keepFile(file, body)) send(res, 200, "text/plain", "saved");
  else send(res, 500, "text/plain", "could not save");
}

function readBody(req: IncomingMessage, limit: number): Promise<Uint8Array> {
  return new Promise((done, fail) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    req.on("data", (c: Uint8Array) => {
      size += c.length;
      if (size > limit) {
        fail(new Error("too large"));
        req.destroy();
      } else {
        chunks.push(c);
      }
    });
    req.on("end", () => {
      const out = new Uint8Array(size);
      let at = 0;
      for (const c of chunks) {
        out.set(c, at);
        at += c.length;
      }
      done(out);
    });
    req.on("error", fail);
  });
}

/** A script of the page: any TypeScript file under packages/, by its own path (never tests or command-line tools). */
const PAGE_SCRIPT = /^\/packages\/((?:[a-z0-9-]+\/)+[a-z0-9-]+\.ts)$/;

/** The autosave files and when each was written (null: not there). */
function listAutos(saveDir: string): AutoInfo[] {
  const out: AutoInfo[] = [];
  for (let auto = 0; auto < AUTOSAVE_FILES; auto++) {
    const file = resolve(saveDir, `auto${auto}.bin`);
    const used = existsSync(file);
    out.push({
      auto,
      savedAt: used ? Math.round(statSync(file).mtimeMs) : null,
      thumb: used && existsSync(resolve(saveDir, `autothumb${auto}.png`)),
    });
  }
  return out;
}

/**
 * Returns a handler that answers the player's requests and reports whether it did.
 * `saveDir` is where saved states live; by default the configured game's own folder under
 * local/runtime-save (tests give a folder of their own).
 */
export function createPlayRoutes(
  companion: CompanionSource = null,
  saveDir?: string,
  listGames: () => FoundGame[] = playerGameList,
): (req: IncomingMessage, res: ServerResponse, url: URL) => Promise<boolean> {
  // One game at a time: each page that starts is given a token, and requests carrying an older
  // token are refused, so a forgotten tab cannot overwrite saves or mix into the companion's log.
  let owner = "";
  let ownerGame: string | undefined;
  return async (req, res, url) => {
    const path = url.pathname;
    // Taken once, so a save still goes to the game this request began with after its body is read.
    const games = listGames();
    const playing = cookiedGame(req, games);
    const sinkNow = (): CompanionSink | null => (typeof companion === "function" ? companion(playing) : companion);
    const saves = (): string => {
      const id = playing?.known.game.id ?? "unknown";
      return saveDir ? dataFolder(saveDir, id) : saveFolder(id);
    };
    const claimed = req.headers["x-sf-owner"];
    const token = typeof claimed === "string" ? claimed : "";
    const gameId = playing?.known.game.id;
    const expected = req.headers["x-sf-game"] ?? cookieGame(req);
    // Another tab can take ownership while a save is still uploading.
    const rejectStale = () => {
      if (token === owner && (!token || ownerGame === gameId)) return false;
      send(res, 409, "text/plain", "another page has the game now");
      return true;
    };
    const listing = req.method === "GET" && path === "/save/slots";
    if (!listing && token && rejectStale()) return true;
    if ((path.startsWith("/save/") || path === "/native/hello" || path === "/rom") && expected && gameId && expected !== gameId) {
      send(res, 409, "text/plain", "another page has the game now");
      return true;
    }
    if (req.method !== "GET" && owner !== "" && token === "" && (path.startsWith("/save/") || isLogRoute(path))) {
      send(res, 403, "text/plain", "missing owner");
      return true;
    }
    if (path === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return true;
    }
    const page = PAGE_SCRIPT.exec(path);
    if (page && !/\/(test|cli)\//.test(path)) {
      const file = resolve(PACKAGES, page[1]);
      if (file.startsWith(PACKAGES) && existsSync(file)) send(res, 200, "text/javascript; charset=utf-8", script(file));
      else send(res, 404, "text/plain", "no such script");
      return true;
    }
    // Which game module the page is to use: the one that recognises the ROM, else the plain player.
    if (path === "/game.js") {
      send(res, 200, "text/javascript; charset=utf-8", gameScript(playing, games.length > 1));
      return true;
    }
    if (path === "/rom") {
      const rom = playing?.path ?? romPath();
      if (!rom) send(res, 404, "text/plain", noRomMessage());
      // The plain image: an interleaved SMD file is put back in order in memory; a ROM in
      // an archive is taken out in memory first (archives.ts).
      else send(res, 200, "application/octet-stream", cartridgeImage(romFileBytes(rom)));
      return true;
    }
    // Which of the state slots are used and when each was saved, for the menu's Save and
    // Load pages.
    if (path === "/save/slots") {
      const slots = [];
      for (let slot = 0; slot < SLOT_COUNT; slot++) {
        const file = resolve(saves(), `state${slot}.bin`);
        const used = existsSync(file);
        slots.push({
          slot,
          savedAt: used ? Math.round(statSync(file).mtimeMs) : null,
          thumb: used && existsSync(resolve(saves(), `thumb${slot}.png`)),
        });
      }
      send(res, 200, "application/json", JSON.stringify(slots));
      return true;
    }
    // Autosaves: the player's own saved states, in three files of their own (auto0-2, each with
    // its picture autothumb0-2), apart from the twelve slots. The list is separate from the slots'
    // so that the twelve slots stay exactly as they were. A new autosave is sent to /save/auto and
    // the server puts it in an unused file or over the oldest, so the last three are kept; the
    // answer says which, for the picture that follows. The picture of the autosave it replaces
    // is removed first, so a state never shows another one's picture.
    if (path === "/save/autos") {
      send(res, 200, "application/json", JSON.stringify(listAutos(saves())));
      return true;
    }
    if (path === "/save/auto" && req.method === "PUT") {
      const body = await readBody(req, SAVE_LIMITS.state);
      if (rejectStale()) return true;
      const n = nextAutoFile(listAutos(saves()).map((a) => a.savedAt));
      rmSync(resolve(saves(), `autothumb${n}.png`), { force: true });
      if (keepFile(resolve(saves(), `auto${n}.bin`), body)) send(res, 200, "application/json", JSON.stringify({ auto: n }));
      else send(res, 500, "text/plain", "could not save");
      return true;
    }
    const auto = /^\/save\/(auto|autothumb)([0-9])$/.exec(path);
    if (auto && Number(auto[2]) < AUTOSAVE_FILES) {
      const picture = auto[1] === "autothumb";
      const file = resolve(saves(), `${auto[1]}${auto[2]}.${picture ? "png" : "bin"}`);
      if (req.method === "PUT" && picture) {
        // Only the picture of an autosave that exists.
        if (!existsSync(resolve(saves(), `auto${auto[2]}.bin`))) send(res, 404, "text/plain", "no such autosave");
        else {
          const bytes = await readBody(req, SAVE_LIMITS.state);
          if (!rejectStale()) keep(res, file, bytes);
        }
      } else if (req.method === "PUT") {
        send(res, 405, "text/plain", "autosaves are written through /save/auto");
      } else if (existsSync(file)) {
        send(res, 200, picture ? "image/png" : "application/octet-stream", readFileSync(file));
      } else {
        res.writeHead(204, { "cache-control": "no-store" });
        res.end();
      }
      return true;
    }
    // The small JSON files kept beside the cartridge's save memory: which playthrough each of the
    // game's own save slots belongs to (/save/tags), and what a game's wide view remembers, per
    // playthrough tag (/save/view) and per save slot (/save/viewcart); square numbers only (records.ts).
    let small: [string, number] | null | undefined = SMALL_SAVE_FILES[path];
    if (path === "/save/view") {
      small = viewFile(url.searchParams.get("tag") ?? "");
      if (!small) {
        send(res, 400, "text/plain", "bad tag");
        return true;
      }
    }
    if (small) {
      const file = resolve(saves(), small[0]);
      if (req.method === "PUT") {
        const bytes = await readBody(req, small[1]);
        if (!rejectStale()) keep(res, file, bytes);
      } else if (existsSync(file)) send(res, 200, "application/json", readFileSync(file));
      else {
        res.writeHead(204, { "cache-control": "no-store" });
        res.end();
      }
      return true;
    }
    // The Exit state (saves.ts): when it was saved, for the All states page.
    if (path === "/save/exitinfo") {
      const file = resolve(saves(), "exit.bin");
      const used = existsSync(file);
      const info = {
        savedAt: used ? Math.round(statSync(file).mtimeMs) : null,
        thumb: used && existsSync(resolve(saves(), "exitthumb.png")),
      };
      send(res, 200, "application/json", JSON.stringify(info));
      return true;
    }
    // Saved states (slots 0-11, and the Exit state in a file of its own) and the cartridge's save
    // memory ("battery"), kept as files so they survive the browser. Each state may have a small
    // picture of the screen with it (thumb0-11, exitthumb; a PNG), which the menu shows beside it.
    const save = SAVE_FILE.exec(path);
    if (save) {
      const picture = save[1].includes("thumb");
      const file = resolve(saves(), picture ? `${save[1]}.png` : `${save[1]}.bin`);
      if (req.method === "PUT") {
        const bytes = await readBody(req, SAVE_LIMITS.state);
        if (!rejectStale()) keep(res, file, bytes);
      } else if (existsSync(file)) {
        send(res, 200, picture ? "image/png" : "application/octet-stream", readFileSync(file));
      } else {
        // Nothing saved here yet: an empty answer, which the page treats as "none".
        res.writeHead(204, { "cache-control": "no-store" });
        res.end();
      }
      return true;
    }
    // A companion's playthrough logs, for a companion running in the page (companion-kit/src/logroutes.ts):
    // <companion folder>/<playthrough>/events.jsonl and campaign.json, append-only.
    if (path === "/companion/playthroughs" && req.method === "GET") {
      send(
        res,
        200,
        "application/json",
        JSON.stringify(listCampaigns(companionFolder(playing?.known.game.id ?? "unknown", saveDir)).map(listed)),
      );
      return true;
    }
    if (path === "/companion/log" && (req.method === "GET" || req.method === "POST")) {
      const target = logTarget(url.searchParams);
      if ("error" in target) {
        send(res, 400, "text/plain", target.error);
        return true;
      }
      const dir = resolve(companionFolder(playing?.known.game.id ?? "unknown", saveDir), safeName(target.key));
      const metaFile = resolve(dir, "campaign.json");
      const logFile = resolve(dir, "events.jsonl");
      if (req.method === "GET") {
        if (!existsSync(metaFile)) send(res, 404, "text/plain", "no such playthrough");
        else send(res, 200, "application/x-ndjson", existsSync(logFile) ? wholeLines(readFileSync(logFile, "utf8")) : "");
        return true;
      }
      const body = await readBody(req, LOG_BODY_MAX);
      const now = Date.now();
      const checked = checkLines(body, now);
      if ("error" in checked) {
        send(res, 400, "text/plain", checked.error);
        return true;
      }
      mkdirSync(dir, { recursive: true });
      if (!existsSync(metaFile)) writeFileSync(metaFile, JSON.stringify(newMeta(target, now), null, 2) + "\n");
      appendFileSync(logFile, checked.lines.join("\n") + "\n");
      send(res, 200, "application/json", JSON.stringify({ added: checked.lines.length }));
      return true;
    }
    // The page's own log (keys, controllers, focus, sizes, errors), appended to a file per day so a
    // problem can be looked into afterwards. Structure only; the page never logs game text.
    if (path === "/log" && req.method === "POST") {
      const dir = resolve(ROOT, "local/logs");
      mkdirSync(dir, { recursive: true });
      const d = new Date(); // the file is named by the local date
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      appendFileSync(resolve(dir, `player-${day}.log`), await readBody(req, SAVE_LIMITS.log));
      send(res, 200, "text/plain", "ok");
      return true;
    }
    // Developer only (?dev=<name> on the page): a saved state made by a tool, for example
    // `drive.ts ... save:local/runtime/dev/<name>.state`. Such states can show parts of the
    // game the player has not reached; the page never lists or links to them.
    const dev = /^\/dev-state\/([a-z0-9_]+)$/.exec(path);
    if (dev) {
      const file = resolve(ROOT, "local/runtime/dev", `${dev[1]}.state`);
      if (existsSync(file)) send(res, 200, "application/octet-stream", readFileSync(file));
      else send(res, 404, "text/plain", "no such state");
      return true;
    }
    // The companion's side: is there one, what the game page reports, pictures it was asked for.
    if (path === "/native/hello") {
      ownerGame = gameId;
      owner = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
      send(res, 200, "application/json", JSON.stringify({ companion: sinkNow() !== null, owner }));
      return true;
    }
    if (path === "/native/push" && req.method === "POST") {
      const sink = sinkNow();
      if (!sink) {
        send(res, 404, "text/plain", "no companion here");
        return true;
      }
      const message = decodeState(await readBody(req, 4 << 20)) as {
        frame: number;
        ram: Uint8Array | null;
        events: { frame: number; kind: string; fields: Record<string, string>; data: Uint8Array }[];
      };
      const commands = sink.deliver({ frame: message.frame, ram: message.ram, events: message.events ?? [] });
      send(res, 200, "application/json", JSON.stringify({ commands }));
      return true;
    }
    if (path === "/native/shot" && req.method === "POST") {
      const sink = sinkNow();
      const target = url.searchParams.get("path") ?? "";
      const ok = sink !== null && sink.acceptShot(target, await readBody(req, 4 << 20), Number(url.searchParams.get("frame") ?? 0));
      send(res, ok ? 200 : 403, "text/plain", ok ? "saved" : "not asked for");
      return true;
    }
    return false;
  };
}
