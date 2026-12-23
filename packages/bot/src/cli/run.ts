// One command starts a run.
//
//   node packages/bot/src/cli/run.ts --game phantasy-star-4 --route opening [--wait N] [--from <checkpoint>]
//
// --wait is how many extra frames to stand at the title before the first button, so two runs
// can meet different battles. --from is a checkpoint written by an earlier run (the .state
// or the .json beside it); a file whose name starts with "goal-" continues at the next goal.
// Checkpoints and the recording go under local/bot/<game>/.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { romForTool } from "../../../games/library.ts";
import { newMachine, genesisHost } from "../host.ts";
import { run } from "../runner.ts";

const args = process.argv.slice(2);
const take = (flag: string): string | undefined => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};

const game = take("--game");
const route = take("--route");
const from = take("--from");
const wait = Number(take("--wait") ?? 0);
// --weak: no healing until the first reload after a lost battle (a pilot that supports it).
const weak = args.includes("--weak");
if (!game || !route) {
  console.log("usage: node packages/bot/src/cli/run.ts --game <id> --route <name> [--wait N] [--from <checkpoint>] [--weak]");
  process.exit(2);
}

const rom = new Uint8Array(readFileSync(romForTool(["--game", game])));
const session = await import(`../../../games/${game}/bot/session.ts`);
const machine = newMachine(rom);
const host = genesisHost(machine);
let startGoal = 0;
let initialEvents: { at: number; hold: number; buttons: string }[] | undefined;
if (from) {
  const statePath = from.endsWith(".json") ? from.replace(/\.json$/, ".state") : from;
  const jsonPath = from.endsWith(".state") ? from.replace(/\.state$/, ".json") : from;
  const meta = JSON.parse(readFileSync(jsonPath, "utf8")) as {
    goal: number;
    script: { events: { at: number; hold: number; buttons: string }[] };
  };
  const completed = statePath.replace(/\\/g, "/").split("/").pop()!.startsWith("goal-");
  startGoal = completed ? meta.goal + 1 : meta.goal;
  initialEvents = meta.script.events;
  host.put(new Uint8Array(readFileSync(statePath)));
}
const pilot = session.createPilot(rom, machine.ram, wait, { startGoal, weakUntilWipe: weak }) as ReturnType<typeof session.createPilot>;
const dir = resolve("local/bot", game);
mkdirSync(dir, { recursive: true });
const t0 = Date.now();
const result = run(host, pilot, {
  dir,
  stuckFrames: 9000,
  maxFrames: 400000,
  wipeWait: 30,
  wipeTries: 3,
  initialEvents,
  onWipe(frame, back, facts) {
    console.log(`lost at frame ${frame}, reloaded the checkpoint of frame ${back}  ${facts}`);
  },
  onGoal(goal, frame, facts) {
    console.log(`goal ${goal} done at frame ${frame}  ${facts}`);
  },
});
const script = result.script;
const scriptName = from ? `${route}-resume.script.json` : `${route}.script.json`;
writeFileSync(resolve(dir, scriptName), JSON.stringify(script));
const ms = Date.now() - t0;
console.log(
  `stop ${result.stop.reason} goal ${result.stop.goal} frame ${result.stop.frame} wipes ${result.stop.wipes} heals ${pilot.heals} blocks ${pilot.blocks} battles ${pilot.battles}  ${result.stop.facts}`,
);
console.log(`checkpoints ${result.checkpoints} script frames ${script.frames} events ${script.events.length} ms ${ms}`);
if (result.stop.reason !== "done") process.exitCode = 1;
