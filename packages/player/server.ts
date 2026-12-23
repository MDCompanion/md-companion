// Serves the browser player: the game in our own runtime, drawn on a canvas.
//
//   node packages/player/server.ts [--port 8810] [--data <folder>] [--open] [--no-companion]
//
// --data  keep saved states and save memory in this folder instead of the game's own folder
//         under local/runtime-save (for checks, which must never touch the player's own saves)
// --open  open the page in the default browser once the server listens
// The companion is on by default only while the chosen game has a receiving
//         end. The server builds that game's host from the ROM the library chose (not romPath),
//         keeps the log under local/companion/<game>/ (or <data folder>/companion/<game> with
//         --data), serves that game's page at "/" and its data under /companion/, and a plain
//         developer page at /companion/dev shows the decoded state and the latest events. A game
//         with no receiving end is still the plain player page.
// --no-companion  the game alone: nothing is received or stored (for comparisons and tests).
//
// The runtime itself runs in the browser. This process only hands out files (see routes.ts).
// It listens on 127.0.0.1 only.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { COPY_COOKIE, GAME_COOKIE, chooserEntries, cookieGame, cookiedGame, createPlayRoutes, noRomMessage, pageFor } from "./routes.ts";
import { chooserPage } from "./chooser.ts";
import { withCopy } from "../games/library.ts";
import { archiveFiles, archiveProblems, playerGameList, romFileBytes } from "./archives.ts";
import type { FoundGame } from "../games/library.ts";
import type { CompanionSink } from "./routes.ts";

/**
 * This project's ports are 8810-8819 (8810 play, 8811 tests, 8812 the wide view's tests, 8813-8818
 * spare, 8819 the reference-emulator harness's socket). Without --port, 8810 is tried and then
 * 8815-8818; with --port, only that one.
 */
const DEFAULT_PORT = 8810;
const FALLBACK_PORTS = [8815, 8816, 8817, 8818];

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const port = Number(option("--port") ?? DEFAULT_PORT);
const data = option("--data");
// The game's own receiving end for the companion feed, when asked for and when it has one.
interface FeedHost {
  sink: CompanionSink;
  status(): unknown;
  /** The companion's own routes (under /companion/); true when answered. */
  routes?(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, url: URL): Promise<boolean>;
}
const root = resolve(import.meta.dirname, "../..");
const noCompanion = args.includes("--no-companion");
/** One host per game id, built the first time that game is the one playing. */
const hosts = new Map<string, FeedHost>();
/** That game's own page, when its host file names one. */
const companionPages = new Map<string, string>();
const opening = new Map<string, Promise<FeedHost | null>>();

function openHost(game: FoundGame): Promise<FeedHost | null> {
  if (noCompanion || !game.known.host || game.identity.support === "not-this-game") return Promise.resolve(null);
  const id = game.known.game.id;
  const pending = opening.get(id);
  if (pending) return pending;
  const made = (async () => {
    const loaded = (await import(pathToFileURL(resolve(root, game.known.host!)).href)) as {
      createCompanionHost(o: { rom: Uint8Array; dataDir: string }): FeedHost;
      COMPANION_PAGE?: string;
    };
    if (loaded.COMPANION_PAGE) companionPages.set(id, resolve(root, loaded.COMPANION_PAGE));
    const host = loaded.createCompanionHost({
      rom: romFileBytes(game.path),
      dataDir: data ? resolve(process.cwd(), data, "companion", id) : resolve(root, "local/companion", id),
    });
    hosts.set(id, host);
    return host;
  })();
  opening.set(id, made);
  return made;
}

const routes = createPlayRoutes(
  (game) => (game ? (hosts.get(game.known.game.id)?.sink ?? null) : null),
  data ? resolve(process.cwd(), data) : undefined,
);

/** The game a request is for, once "/" has been answered: ?play=, else the cookie, else the default. */
function playingGame(url: URL, req: IncomingMessage, found: FoundGame[]): FoundGame | null {
  const play = url.searchParams.get("play");
  if (play) {
    const g = found.find((f) => f.known.game.id === play);
    return g ? withCopy(g, Number(url.searchParams.get("copy") ?? 0) || 0) : null;
  }
  return cookiedGame(req, found);
}

/** The developer's view of the feed: the state as data, re-read once a second. Nothing of a panel. */
const DEV_PAGE = `<!doctype html><meta charset="utf-8"><title>Companion feed (developer)</title>
<style>body{font:13px/1.4 ui-monospace,Consolas,monospace;background:#111;color:#ddd;margin:16px}h1{font-size:15px}pre{white-space:pre-wrap}</style>
<h1>Companion feed (developer view)</h1><pre id="out">waiting for the game page...</pre>
<script>
const out = document.getElementById("out");
async function tick() {
  try {
    const s = await (await fetch("/companion/state")).json();
    const head = { playthrough: s.playthrough, frame: s.frame, scene: s.scene, events: s.events, stored: s.stored };
    const nl = String.fromCharCode(10);
    out.textContent = JSON.stringify(head, null, 1) + nl + nl + "latest events (newest last):" + nl + s.recent.slice(-25).map((e) => JSON.stringify(e)).join(nl) + nl + nl + "state:" + nl + JSON.stringify(s.state, null, 1);
  } catch (e) { out.textContent = "no answer from the server: " + e; }
  setTimeout(tick, 1000);
}
tick();
</script>`;

function loopbackHost(req: IncomingMessage): boolean {
  const listenPort = req.socket?.localPort;
  const host = String(req.headers.host ?? "")
    .trim()
    .toLowerCase();
  return listenPort !== undefined && (host === `127.0.0.1:${listenPort}` || host === `localhost:${listenPort}`);
}

function sameOriginRequest(req: IncomingMessage): boolean {
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = req.headers.origin;
  if (origin === undefined) return req.method === "GET" || req.method === "HEAD";
  return origin === `http://${req.headers.host?.toLowerCase()}`;
}

/** Answers one request. A page load lists the ROM folders again; every other path uses the list kept. */
export async function handlePlayerRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
  const icon = req.method === "GET" && req.url === "/favicon.ico";
  if (!loopbackHost(req) || (!icon && !sameOriginRequest(req))) {
    res.writeHead(403, { "content-type": "text/plain" });
    res.end("forbidden");
    return;
  }
  if (icon) {
    res.writeHead(204);
    res.end();
    return;
  }
  try {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const pageLoad = url.pathname === "/" || url.pathname === "/index.html";
    const found = pageLoad ? playerGameList(true) : playerGameList();
    const cookie = cookieGame(req);
    if (url.pathname === "/" || url.pathname === "/index.html") {
      // Several games found: the chooser, or the game chosen (?play=<id>), whose id the page's
      // later requests carry in a cookie (routes.ts, pageFor).
      const page = pageFor(url, cookie, found);
      if (page.kind === "chooser") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(chooserPage(chooserEntries(page.games), page.last));
        return;
      }
      const headers: Record<string, string | string[]> = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" };
      // The game and which of its copies: the page's later requests (the ROM, its saves) carry both.
      if (page.game)
        headers["set-cookie"] = [
          `${GAME_COOKIE}=${page.game.known.game.id}; Path=/; SameSite=Strict`,
          `${COPY_COOKIE}=${page.copy}; Path=/; SameSite=Strict`,
        ];
      const host = page.game ? await openHost(page.game) : null;
      const companionPage = page.game ? companionPages.get(page.game.known.game.id) : undefined;
      res.writeHead(200, headers);
      res.end(readFileSync(host && companionPage ? companionPage : resolve(import.meta.dirname, "index.html")));
      return;
    }
    const playing = playingGame(url, req, found);
    const feedHost =
      playing && (url.pathname.startsWith("/companion") || url.pathname.startsWith("/native")) ? await openHost(playing) : null;
    if (feedHost && feedHost.routes && (await feedHost.routes(req, res, url))) return;
    if (feedHost && url.pathname === "/companion/state") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(feedHost.status()));
      return;
    }
    if (feedHost && url.pathname === "/companion/dev") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(DEV_PAGE);
      return;
    }
    if (await routes(req, res, url)) return;
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  } catch (e) {
    console.error(e);
    if (!res.headersSent) {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end("server error");
    }
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename);
if (isMain) {
  const server = createServer((req, res) => {
    void handlePlayerRequest(req, res);
  });

  // If the play port is taken, try the spare ones of this project's block instead of failing.
  const candidates = option("--port") ? [port] : [port, ...FALLBACK_PORTS];
  let tried = 0;
  let listenPort = candidates[0];
  server.on("error", (e: NodeJS.ErrnoException) => {
    if (e.code === "EADDRINUSE" && tried + 1 < candidates.length) {
      listenPort = candidates[++tried];
      server.listen(listenPort, "127.0.0.1");
    } else {
      console.error(String(e));
      process.exit(1);
    }
  });
  server.listen(listenPort, "127.0.0.1");
  server.on("listening", () => {
    const address = `http://127.0.0.1:${listenPort}/`;
    const games = playerGameList(true);
    console.log(`${games.length === 1 ? games[0].known.game.title : "The player"} in our own runtime: ${address}`);
    for (const g of games) console.log(`ROM: ${g.identity.message} (${g.path})`);
    for (const p of archiveProblems(archiveFiles())) console.log(`Archive passed over: ${p}`);
    if (!games.length) console.log(noRomMessage());
    if (games.length > 1) console.log("Several games found: the page opens on a chooser; Esc > Change game goes back to it.");
    console.log("Keys: arrows = D-pad, Z X C = A B C, Enter = Start, Esc = menu. Close this window to stop.");
    console.log(
      noCompanion
        ? "Companion: off."
        : "Companion: on only while the chosen game has one (M shows it beside the game; Esc > Companion for its own window).",
    );
    if (args.includes("--open")) {
      if (process.platform === "win32") spawn("cmd", ["/c", "start", "", address], { detached: true, stdio: "ignore" }).unref();
      else spawn(process.platform === "darwin" ? "open" : "xdg-open", [address], { detached: true, stdio: "ignore" }).unref();
    }
  });
}
