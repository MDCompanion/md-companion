// The receiving end of this game's companion feed (Node only): takes what the game page
// reports over the kit's channel (work-RAM snapshots, text lines, scene changes, map copies,
// the game's saves), works out what happened, keeps it in the playthrough's log on disk, and
// serves the companion's panels from that log (panels.ts) under /companion/. The working part is
// session.ts, shared with the page host, which runs the same companion in the page
// (companion/pagepanels.ts); this file adds the files on disk, the routes and the live updates.
//
// The log lives under the folder given (local/companion/<game> by default: game content,
// gitignored). Lines of text and map copies are stored there and nowhere else; `status()` and
// anything printed carry counts and hashes instead of text. The panels are given text and names
// because they are the player's own view of their own game. The log is never part of the
// repository.
//
// Routes (all GET unless said):
//   /companion/events      server-sent events: "view" (PanelView), "lines" (journal lines),
//                          "live" (LiveView), "status"
//   /companion/view        the same as JSON, once (tests, tools)
//   /companion/lines?after=<seq>   journal lines after a sequence number
//   /companion/journal.md  the journal as Markdown, for keeping
//   /companion/map/<n>.png the map's picture, only the squares seen, cut to what was seen
//   /companion/field/<n>.png       a battlefield's picture
//   /companion/art/<name>.png      a picture of the game's own art, as the panels ask for it
//   /companion/seen?map=<n>        the squares seen of a map (seen.ts encoding; for the wide view)
//   POST /companion/label  {what: "map" | "speaker" | "playthrough", index, label}: the player's own names

import { existsSync, readFileSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { CampaignStore, listCampaigns } from "../../companion-kit/src/store.ts";
import { safeName } from "../../companion-kit/src/pagelog.ts";
import { encodePng } from "../../machine/src/cli/png.ts";
import type { GameState } from "./decode.ts";
import { cropSquares, drawField, drawMapCopy } from "./mapimage.ts";
import { readPicture } from "./art.ts";
import { battleArea } from "./romdata.ts";
import type { JournalLine, LiveView, PanelView } from "./panels.ts";
import { CompanionSession, PICTURE_FILE, journalMarkdown } from "./session.ts";
import type { LogShelf } from "./session.ts";
import type { GameEvent } from "./tracker.ts";
import { keepFile } from "../../companion-kit/src/keep.ts";

export interface CompanionHost {
  /** Give this to the player's routes (createPlayRoutes): the page delivers into it. */
  sink: NativeSource;
  /** The decoded state and recent events, free of game content apart from member names. */
  status(): {
    playthrough: string;
    frame: number;
    scene: string;
    state: GameState | null;
    events: number;
    stored: number;
    recent: Record<string, unknown>[];
  };
  /** Called with every event as it is worked out (after it was stored). */
  onEvent: ((event: GameEvent, stored: boolean) => void) | null;
  /** Answers the companion's routes; true when it did. */
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  /** The panels' view and the live view, as the page receives them. */
  view(): PanelView;
  live(): LiveView;
  lines(after?: number): JournalLine[];
  /** Stops the timers (tests). */
  close(): void;
}

const LIVE_MS = 200;
const VIEW_MS = 500;

/** The playthrough whose log was written to last, if any (shown until the game says which). */
function latestPlaythrough(dataDir: string): string | null {
  let best: { key: string; time: number } | null = null;
  for (const c of listCampaigns(dataDir)) {
    const f = join(dataDir, safeName(c.key), "events.jsonl");
    const time = existsSync(f) ? statSync(f).mtimeMs : 0;
    if (!best || time > best.time) best = { key: c.key, time };
  }
  return best ? best.key : null;
}

/** The logs as files under the data folder (store.ts), map copies in each log's maps folder. */
function fileShelf(dataDir: string): LogShelf<CampaignStore> {
  return {
    open: (key) => new CampaignStore(dataDir, key, key, true),
    latest: () => latestPlaythrough(dataDir),
    keepFile: (log, name, bytes) => {
      const file = join(log.dir, name);
      if (existsSync(file)) return;
      // written once and never again, so a half-written copy would stay broken
      if (!keepFile(file, bytes)) throw new Error(`map copy not kept: ${name}`);
    },
  };
}

export function createCompanionHost(options: { rom: Uint8Array; dataDir: string; session?: string }): CompanionHost {
  const sink = new NativeSource();
  const companion = new CompanionSession(options.rom, fileShelf(options.dataDir), { session: options.session });
  const clients = new Set<ServerResponse>();
  const pictures = new Map<string, { key: string; png: Uint8Array }>();
  let openSeen = companion.openSerial;

  const host: CompanionHost = {
    sink,
    onEvent: null,
    status: () => companion.status(),
    routes: (req, res, url) => routes(req, res, url),
    view: () => companion.view(),
    live: () => companion.live(),
    lines: (after = -1) => companion.lines(after),
    close: () => {
      clearInterval(timer);
      for (const c of clients) c.end();
      clients.clear();
    },
  };
  companion.onEvent = (e, stored) => {
    if (host.onEvent) host.onEvent(e, stored);
  };
  sink.onHook((e) => companion.hook(e));
  sink.onSnapshot((f, snapshot) => companion.snapshot(f, snapshot));

  let viewSent = -1;
  let linesSent = -1;
  const sse = (res: ServerResponse, event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const broadcast = (event: string, data: unknown) => {
    for (const c of clients) sse(c, event, data);
  };
  let lastLive = "";
  let lastViewAt = 0;
  const sendLines = () => {
    const journal = companion.journal;
    if (openSeen !== companion.openSerial) {
      openSeen = companion.openSerial;
      pictures.clear();
      broadcast("lines", { reset: true, lines: journal });
    } else {
      const fresh = journal.filter((l) => l.seq > linesSent);
      if (fresh.length) broadcast("lines", { reset: false, lines: fresh });
    }
    linesSent = journal.length ? journal[journal.length - 1].seq : -1;
  };
  const timer = setInterval(() => {
    if (!clients.size) return;
    const live = JSON.stringify(companion.live());
    if (live !== lastLive) {
      lastLive = live;
      for (const c of clients) c.write(`event: live\ndata: ${live}\n\n`);
    }
    if (viewSent !== companion.viewSerial && Date.now() - lastViewAt >= VIEW_MS) {
      viewSent = companion.viewSerial;
      lastViewAt = Date.now();
      broadcast("view", companion.view());
      sendLines();
    }
  }, LIVE_MS);
  if (typeof timer === "object" && timer && "unref" in timer) (timer as { unref(): void }).unref();

  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const readJson = (req: IncomingMessage): Promise<unknown> =>
    new Promise((done) => {
      let body = "";
      req.on("data", (c: Buffer) => {
        body += c;
        if (body.length > 4096) req.destroy();
      });
      req.on("end", () => {
        try {
          done(JSON.parse(body));
        } catch {
          done(null);
        }
      });
      req.on("error", () => done(null));
    });

  const mapPng = (map: number): Uint8Array | null => {
    const grid = companion.seenGrid(map);
    const rec = companion.view().maps.find((m) => m.map === map);
    const source = companion.picture(map);
    const log = companion.current;
    if (!grid || !rec || !rec.bounds || !source || !log) return null;
    const key = `${source.file}|${rec.squares}`;
    const cached = pictures.get(String(map));
    if (cached && cached.key === key) return cached.png;
    const file = join(log.dir, "maps", source.file);
    if (!PICTURE_FILE.test(source.file) || !existsSync(file)) return null;
    const rgba = drawMapCopy(new Uint8Array(readFileSync(file)), grid, source.backdrop, undefined, source.roof);
    if (!rgba) return null;
    const png = encodePng(cropSquares(rgba, rec.bounds));
    pictures.set(String(map), { key, png });
    return png;
  };

  /** A battle's whole field, as the map copies are drawn. */
  const fieldPng = (battle: number): Uint8Array | null => {
    const source = companion.allFields()[battle];
    const area = battleArea(options.rom, battle);
    const file = source && companion.current ? join(companion.current.dir, "maps", source.file) : "";
    if (!source || !area || !PICTURE_FILE.test(source.file) || !existsSync(file)) return null;
    const field = drawField(new Uint8Array(readFileSync(file)), area, source.backdrop, source.roof);
    return field && encodePng(field);
  };

  /** One of the cartridge's pictures (art.ts). */
  const artPng = (name: string): Uint8Array | null => {
    const bytes = companion.keepArt(name);
    const p = bytes && readPicture(bytes);
    if (!p) return null;
    const rgba = new Uint8Array(p.width * p.height * 4);
    p.pixels.forEach((c, i) => {
      if (c) rgba.set([p.colours[c * 3], p.colours[c * 3 + 1], p.colours[c * 3 + 2], 255], i * 4);
    });
    return encodePng({ width: p.width, height: p.height, rgba });
  };

  const routes = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> => {
    const path = url.pathname;
    if (!path.startsWith("/companion/")) return false;
    if (path === "/companion/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      clients.add(res);
      req.on("close", () => clients.delete(res));
      sse(res, "view", companion.view());
      sse(res, "lines", { reset: true, lines: companion.journal });
      sse(res, "live", companion.live());
      return true;
    }
    if (path === "/companion/view") {
      json(res, 200, { view: companion.view(), live: companion.live(), lines: companion.journal.length });
      return true;
    }
    if (path === "/companion/lines") {
      json(res, 200, host.lines(Number(url.searchParams.get("after") ?? -1)));
      return true;
    }
    if (path === "/companion/journal.md") {
      res.writeHead(200, {
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": `attachment; filename="journal-${companion.playthrough || "none"}.md"`,
        "cache-control": "no-store",
      });
      res.end(journalMarkdown(companion.view(), companion.journal));
      return true;
    }
    const pic = /^\/companion\/(map|field|art)\/([a-z]?\d{1,3})\.png$/.exec(path);
    if (pic) {
      let png: Uint8Array | null = null;
      try {
        png = pic[1] === "art" ? artPng(pic[2]) : pic[1] === "field" ? fieldPng(Number(pic[2])) : mapPng(Number(pic[2]));
      } catch {
        png = null;
      }
      if (!png) {
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("no such picture yet");
      } else {
        res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" });
        res.end(png);
      }
      return true;
    }
    if (path === "/companion/seen") {
      const map = Number(url.searchParams.get("map"));
      json(res, 200, { map, squares: companion.seen(map) });
      return true;
    }
    if (path === "/companion/label" && req.method === "POST") {
      const said = companion.label(await readJson(req));
      if (said === "bad") json(res, 400, { error: "what, index and label are needed" });
      else if (said === "none") json(res, 409, { error: "no playthrough to name things in yet" });
      else json(res, 200, { ok: true });
      return true;
    }
    return false;
  };

  return host;
}

/** The companion's page (served at "/" by packages/player/server.ts in place of the plain player). */
export const COMPANION_PAGE = "packages/games/shining-force-2/companion/index.html";
