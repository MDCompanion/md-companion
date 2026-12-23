// The receiving end of Might and Magic II's companion feed (Node only): work-RAM snapshots become
// the automap and the party (panels.ts) and the world map, skills check, place notes and calendar
// (world.ts), and the foes of the fight, the bestiary and the item compare (foes.ts, whose tables
// are read from the player's own ROM here). The page reads them at
// /companion/panels?automap=<mode>&notes=<level> and writes a square's note with a POST to
// /companion/note. The squares stood on and the notes
// are kept in automap.json in the game's companion folder, so they stay with the saved game; the
// foes met are kept beside it in bestiary.json. The page adds &foes=<level>&compare=on&item=<number>.
// The journal (every message the game showed) is kept in journal.json and where the party was last in
// lasttime.json (for the "Last time" card); the page adds &quests=<level>&journal=all|area&q=<words>.
// The page adds &layout=on for the Full layout; who walked where is kept in visits.json (visits.ts).
// The hirelings met are kept in hirelings.json; the page adds &spells=<level>&hirelings=<level>.
// Records from before the map read the right row are mended into automap-2.json and hirelings-2.json (mend.ts).

import type { IncomingMessage, ServerResponse } from "node:http";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { NativeSource } from "../../companion-kit/src/sources/native.ts";
import { isWalksFile } from "./walks.ts";
import { AUTOMAP_FILE, BESTIARY_FILE, Companion, HIRELINGS_FILE, settingsFrom } from "./views.ts";
import { JOURNAL_FILE, LAST_TIME_FILE } from "./story.ts";
import { mendedName } from "./mend.ts";
import { keepFile, readKept, sendJson } from "../../companion-kit/src/keep.ts";

async function body(req: IncomingMessage): Promise<string> {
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
  // The records of earlier sessions: an unreadable one starts empty and is not written over this session.
  const kept: Record<string, unknown> = {};
  const unreadable = new Set<string>();
  const walks = existsSync(options.dataDir) ? readdirSync(options.dataDir).filter(isWalksFile) : [];
  const names = [AUTOMAP_FILE, ...walks, BESTIARY_FILE, JOURNAL_FILE, LAST_TIME_FILE, HIRELINGS_FILE];
  for (const name of [...names, mendedName(AUTOMAP_FILE), mendedName(HIRELINGS_FILE)]) {
    const r = readKept(join(options.dataDir, name));
    if (r.value !== null) kept[name] = r.value;
    // The panel says so when its record of walked squares is there and cannot be read.
    else if (isWalksFile(name)) kept[name] = null;
    if (!r.writable) unreadable.add(name);
  }
  // The logic is views.ts, the same as the page host's (companion/pagepanels.ts); here it is kept in files.
  const companion = new Companion(options.rom, kept);
  const write = (name: string, value: unknown) => {
    if (!unreadable.has(name)) keepFile(join(options.dataDir, name), JSON.stringify(value));
  };
  const keep = () => companion.flush(write);
  sink.onHook((ev) => {
    companion.visits.event(ev.kind, ev.fields);
    if (companion.visits.watching) companion.keepWalks(write);
  });
  sink.onSnapshot((_frame, ram) => {
    companion.observe(ram);
    keep();
  });
  const json = (res: ServerResponse, value: unknown) => {
    sendJson(res, value);
  };
  return {
    sink,
    status: () => ({ ...sink.status(), party: companion.party, automap: companion.automap.view("always") }),
    async routes(req, res, url) {
      if (url.pathname === "/companion/panels") {
        // The page sends its settings with each request (it keeps them in its own storage).
        const q = url.searchParams;
        json(
          res,
          companion.views(
            settingsFrom({
              automap: q.get("automap"),
              layout: q.get("layout"),
              notes: q.get("notes"),
              foes: q.get("foes"),
              compare: q.get("compare"),
              item: Number(q.get("item")) || 0,
              quests: q.get("quests"),
              journal: q.get("journal"),
              search: q.get("q"),
              spells: q.get("spells"),
              hirelings: q.get("hirelings"),
              walk: q.get("walk"),
              codex: q.get("codex"),
              codexSection: q.get("cs"),
              codexQuery: q.get("cq"),
              codexEntry: q.get("ce") === null ? -1 : Number(q.get("ce")),
            }),
          ),
        );
        return true;
      }
      if (url.pathname === "/companion/note" && req.method === "POST") {
        try {
          const n = JSON.parse(await body(req)) as { area: number; x: number; y: number; text: string };
          companion.note(n.area, n.x, n.y, n.text);
          keep();
          json(res, { ok: true });
        } catch {
          json(res, { ok: false });
        }
        return true;
      }
      return false;
    },
    close() {
      companion.flush(write, true);
      companion.keepLastTime(write);
    },
  };
}

export const COMPANION_PAGE = "packages/games/might-and-magic-2/companion/index.html";
