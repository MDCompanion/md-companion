// The receiving end of Shadowrun's companion feed (Node only): work-RAM snapshots become the
// party's status and the area map (panels.ts); the page reads them at /companion/panels. The
// map's picture is a long text that changes only with the area, so it is left out there and
// read at /companion/picture when its stamp changes. What has been seen is kept in the game's
// companion folder ("seen.json": cell numbers only), as the standalone page keeps it.

import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { AreaTracker, panelViews } from "./panels.ts";
import type { PanelViews } from "./panels.ts";
import { RunLog } from "./runs.ts";
import { Notebook } from "./notebook.ts";
import { GoalTracker, parseGoalAction } from "./goals.ts";
import { keepFile, readKept, sendJson } from "../../companion-kit/src/keep.ts";

const KEPT = "seen.json";
/** The run log (runs.ts), kept beside it. */
const KEPT_LOG = "runs.json";
/** The notebook of people (notebook.ts), kept beside them. */
const KEPT_NOTEBOOK = "notebook.json";
/** Manual goal ticks and revealed hints (goals.ts), one record for the game. */
const KEPT_GOALS = "goals.json";
/** The record is written again after this many snapshots with something new in it. */
const KEEP_EVERY = 40;

async function readBody(req: IncomingMessage): Promise<string> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 4096) break;
  }
  return text;
}

export function createCompanionHost(options: { rom: Uint8Array; dataDir: string }): {
  sink: NativeSource;
  status(): unknown;
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
  close(): void;
} {
  const sink = new NativeSource();
  const file = join(options.dataDir, KEPT);
  const seen = readKept(file);
  const tracker = new AreaTracker(options.rom, typeof seen.value === "string" ? seen.value : null);
  const logFile = join(options.dataDir, KEPT_LOG);
  const keptLog = readKept(logFile);
  const log = new RunLog(keptLog.value);
  let logVersion = log.version;
  const keepLog = () => {
    logVersion = log.version;
    if (keptLog.writable) keepFile(logFile, JSON.stringify(log.record()));
  };
  const bookFile = join(options.dataDir, KEPT_NOTEBOOK);
  const keptBook = readKept(bookFile);
  const book = new Notebook(keptBook.value);
  let bookVersion = book.version;
  const keepBook = () => {
    bookVersion = book.version;
    if (keptBook.writable) keepFile(bookFile, JSON.stringify(book.record()));
  };
  const goalsFile = join(options.dataDir, KEPT_GOALS);
  const keptGoals = readKept(goalsFile);
  const goals = new GoalTracker(keptGoals.value);
  let goalsVersion = goals.version;
  const keepGoals = () => {
    goalsVersion = goals.version;
    if (keptGoals.writable) keepFile(goalsFile, JSON.stringify(goals.record()));
  };
  let lastRam: Uint8Array = new Uint8Array(0x10000);
  let views: PanelViews = panelViews(tracker, lastRam, log, book, goals);
  let version = tracker.explored.version;
  let due = 0;
  const keep = () => {
    version = tracker.explored.version;
    due = 0;
    if (seen.writable) keepFile(file, JSON.stringify(tracker.record()));
  };
  sink.onSnapshot((frame, ram) => {
    lastRam = ram;
    views = panelViews(tracker, ram, log, book, goals, frame);
    if (tracker.explored.version !== version && ++due >= KEEP_EVERY) keep();
    if (log.version !== logVersion) keepLog();
    if (book.version !== bookVersion) keepBook();
    if (goals.version !== goalsVersion) keepGoals();
  });
  const json = (res: ServerResponse, value: unknown) => {
    sendJson(res, value);
  };
  return {
    sink,
    status: () => ({
      ...sink.status(),
      status: views.status,
      party: views.party,
      map: { ...views.map, picture: "" },
      run: views.run,
      goals: views.goals,
    }),
    async routes(req, res, url) {
      if (url.pathname === "/companion/panels") json(res, { ...views, map: { ...views.map, picture: "" } });
      else if (url.pathname === "/companion/picture") json(res, { stamp: views.map.stamp, picture: views.map.picture });
      else if (url.pathname === "/companion/forget" && req.method === "POST") {
        tracker.forget();
        keep();
        json(res, { ok: true });
      } else if (url.pathname === "/companion/clearlog" && req.method === "POST") {
        log.forget();
        book.forget();
        keepLog();
        keepBook();
        json(res, { ok: true });
      } else if (url.pathname === "/companion/goals" && req.method === "POST") {
        try {
          const act = parseGoalAction(JSON.parse(await readBody(req)));
          if (act && goals.apply(act)) {
            keepGoals();
            views = panelViews(tracker, lastRam, log, book, goals);
            json(res, { ok: true, goals: views.goals });
          } else json(res, { ok: false });
        } catch {
          json(res, { ok: false });
        }
      } else return false;
      return true;
    },
    close() {
      if (tracker.explored.version !== version) keep();
      if (goals.version !== goalsVersion) keepGoals();
    },
  };
}

export const COMPANION_PAGE = "packages/games/shadowrun/companion/index.html";
