// Shows the companion feed working without a browser: runs a button script (or continues from
// a test position) in the headless machine, reports exactly as the game page does (the module's
// watchers, the kit's feed, a work-RAM snapshot every fourth frame), receives it with the
// game's host, and prints the stream of events and the decoded state at the end.
// The playthrough's log is written in a new folder under local/companion-dev/ each run (game
// content; old runs are kept, never deleted); what is printed holds indexes, counts and hashes,
// never the text of a line.
//
//   node packages/games/shining-force-2/tools/feed.ts [opening|lost|retreat] [--from <position>] [--frames N] [--quiet]
//
// With --from, starts at that position and runs N frames with nothing held (default 600).

import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CompanionFeed } from "../../../companion-kit/src/feed.ts";
import type { InputScript } from "../../../machine/src/script.ts";
import { watch } from "../companion.ts";
import { createCompanionHost } from "../host.ts";
import { atTitle } from "../scene.ts";
import { withoutContent } from "../tracker.ts";
import { ROOT, Session, loadRom } from "./harness.ts";

/** How often the page sends work RAM (packages/player/player.ts). */
const SNAPSHOT_EVERY = 4;

const args = process.argv.slice(2);
const take = (flag: string): string | undefined => {
  const i = args.indexOf(flag);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const from = take("--from");
const frames = Number(take("--frames") ?? 600);
const quiet = args.includes("--quiet");
const name = args.find((a) => !a.startsWith("--")) ?? "opening";

const rom = loadRom();
// A fresh folder each run, so the counts below are this run's.
mkdirSync(resolve(ROOT, "local/companion-dev"), { recursive: true });
const dataDir = mkdtempSync(resolve(ROOT, "local/companion-dev/run-"));
const host = createCompanionHost({ rom, dataDir, session: "feed-tool" });
const session = new Session(rom, false);
const m = session.machine;
const feed = new CompanionFeed(m, () => "devfeed0001", atTitle);
const watchers = watch(m, feed);
const counts = new Map<string, number>();
host.onEvent = (e, stored) => {
  counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
  if (!quiet && e.type !== "text_line")
    console.log(`${String(e.frame).padStart(6)} ${stored ? "+" : " "} ${JSON.stringify(withoutContent(e))}`);
};
session.afterFrame = () => {
  watchers.afterFrame();
  const events = feed.afterFrame();
  const ram = m.frame % SNAPSHOT_EVERY === 0 && !feed.settling ? m.ram.slice() : null;
  if (events.length || ram) host.sink.deliver({ frame: m.frame, ram, events });
};
if (from) {
  session.load(from);
  watchers.reset();
  feed.loaded("devfeed0001");
  session.run(frames);
} else {
  const script = JSON.parse(
    readFileSync(resolve(ROOT, `packages/games/shining-force-2/scripts/${name}.script.json`), "utf8"),
  ) as InputScript;
  session.play(script);
}
const s = host.status();
console.log(`events by type: ${[...counts.entries()].map(([k, n]) => `${k} ${n}`).join(", ")}`);
console.log(`playthrough "${s.playthrough}": ${s.events} events, ${s.stored} stored in ${dataDir}`);
if (s.state) {
  const st = s.state;
  console.log(
    `state at frame ${s.frame}: scene ${s.scene}; map ${st.map}; money ${st.money}; party ${st.party.map((p) => `#${p.index} class ${p.class} level ${p.level} hp ${p.hp}/${p.hpMax} items [${p.items.map((i) => i.index + (i.equipped ? "e" : "")).join(",")}] spells [${p.spells.map((x) => `${x.index}:${x.level}`).join(",")}]`).join("; ")}`,
  );
  console.log(
    `battle: ${st.battle ? `index ${st.battle.index}, ${st.battle.units.length} units, turn ${st.battle.turn ? st.battle.turn.combatant.toString(16) : "none"}` : "none"}; battles done [${st.battlesDone.join(",")}]`,
  );
}
