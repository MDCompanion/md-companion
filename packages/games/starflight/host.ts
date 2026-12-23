// The receiving end of Starflight's companion feed on the PC (Node only): the same session the
// standalone page runs (session.ts), here over files. The player page delivers work RAM and the
// watchers' events (companion.ts) to the sink; the companion page beside the game
// (companion/page.ts) reads one view at /companion/view and posts the panels' actions to
// /companion/act. The playthroughs' logs are the kit's files (store.ts): <data
// folder>/<playthrough>/events.jsonl and campaign.json, append-only; "splits.json" beside them is
// the list of untagged playthroughs the player split.
//
// The view is sent in parts: the page says which state and which playthrough view it has, and
// gets only what changed (the journal and the star table are long and change seldom).

import { existsSync, readFileSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { CampaignStore, listCampaigns } from "../../companion-kit/src/store.ts";
import { validateObjectives, workForEngine } from "./core/index.ts";
import type { WorkFile } from "./core/index.ts";
import { journalMarkdown, StarflightSession } from "./session.ts";
import type { ObjectiveData, PlayShelf, SessionAction } from "./session.ts";
import { keepFile, readKept } from "../../companion-kit/src/keep.ts";
import { safeName } from "../../companion-kit/src/pagelog.ts";

const SPLITS = "splits.json";
/**
 * A goals file in plain text in the data folder takes the place of the game's own: only for
 * invented data in tests and page checks.
 */
const WORK_GOALS = "objectives.work.json";
const ACTIONS = new Set(["leads", "plan", "objectives", "split"]);

export function createCompanionHost(options: { rom: Uint8Array; dataDir: string; now?: () => number }): {
  sink: NativeSource;
  session: StarflightSession;
  status(): unknown;
  routes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
} {
  const dir = options.dataDir;
  const now = options.now ?? (() => Date.now());
  const sink = new NativeSource();
  const shelf: PlayShelf = {
    open: (key, label, tagged) => new CampaignStore(dir, key, label, tagged) as unknown as ReturnType<PlayShelf["open"]>,
    list: () => listCampaigns(dir),
  };
  // Unreadable: start with none, and never write over it this session.
  const keptSplits = readKept(join(dir, SPLITS));
  const splits = (keptSplits.value ?? {}) as Record<string, number>;
  let invented: ObjectiveData | undefined;
  try {
    if (existsSync(join(dir, WORK_GOALS))) {
      const { file, phrases } = workForEngine(JSON.parse(readFileSync(join(dir, WORK_GOALS), "utf8")) as WorkFile);
      if (!validateObjectives(file).length) invented = { defs: file.objectives, phrases };
    }
  } catch {
    // unreadable: the game's own goals
  }
  const session = new StarflightSession(options.rom, shelf, {
    now,
    ...(invented ? { objectives: invented } : {}),
    source: "native",
    splits,
    keepSplits(s) {
      if (keptSplits.writable) keepFile(join(dir, SPLITS), JSON.stringify(s, null, 2) + "\n");
    },
  });
  // With no game running yet, the playthrough written to last is on show (its journal, leads and "Last time").
  const written = (key: string) => {
    try {
      return statSync(join(dir, safeName(key), "events.jsonl")).mtimeMs;
    } catch {
      return 0;
    }
  };
  const latest = shelf
    .list()
    .sort((a, b) => written(a.key) - written(b.key))
    .pop();
  if (latest) session.openLog(latest.key);
  sink.onSnapshot((frame, ram) => session.snapshot(frame, ram));
  sink.onHook((ev) => session.hook(ev));

  const json = (res: ServerResponse, value: unknown, code = 200) => {
    res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(value));
  };
  const body = (req: IncomingMessage) =>
    new Promise<string>((done) => {
      const parts: Buffer[] = [];
      let size = 0;
      req.on("data", (b: Buffer) => {
        size += b.length;
        if (size <= 65536) parts.push(b);
      });
      req.on("end", () => done(Buffer.concat(parts).toString("utf8")));
      req.on("error", () => done(""));
    });
  const status = () => ({ ...session.status(), connected: sink.status().connected, detail: sink.status().detail });
  return {
    sink,
    session,
    status,
    async routes(req, res, url) {
      if (url.pathname === "/companion/view") {
        const s = String(session.stateSerial),
          c = `${session.campaignSerial}|${Math.floor(now() / 60_000)}`;
        const state = session.state;
        json(res, {
          status: status(),
          s,
          c,
          ...(url.searchParams.get("s") === s ? {} : { state: state && { ...state, screenText: null } }),
          ...(url.searchParams.get("c") === c ? {} : { campaign: session.campaign(now()) }),
          ...(url.searchParams.get("stars") === "1" ? {} : { stars: session.stars }),
        });
      } else if (url.pathname === "/companion/act" && req.method === "POST") {
        let action: Partial<SessionAction> | null = null;
        try {
          action = JSON.parse(await body(req)) as Partial<SessionAction>;
        } catch {
          // not JSON: refused below
        }
        if (!action || typeof action.on !== "string" || !ACTIONS.has(action.on)) json(res, { error: "unknown request" }, 400);
        else {
          const out = session.act(action as SessionAction);
          json(res, out, "error" in out ? 400 : 200);
        }
      } else if (url.pathname === "/companion/journal.md") {
        const log = session.current;
        res.writeHead(log ? 200 : 404, {
          "content-type": "text/markdown; charset=utf-8",
          "cache-control": "no-store",
          ...(log ? { "content-disposition": 'attachment; filename="starflight-journal.md"' } : {}),
        });
        res.end(log ? journalMarkdown(log) : "no playthrough open\n");
      } else return false;
      return true;
    },
  };
}

export const COMPANION_PAGE = "packages/games/starflight/companion/index.html";
