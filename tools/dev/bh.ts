// DEV TOOLING ONLY: drives a BizHawk instance running tools/bizhawk/dev_agent.lua.
//
//   node tools/dev/bh.ts start            launch EmuHawk with the dev agent (paused, muted, unthrottled)
//   node tools/dev/bh.ts run [file.lua]   run a Lua snippet (from the file, or stdin) and print its log()
//   node tools/dev/bh.ts stop             close that EmuHawk
//
//   start --wav out.wav 1800   also records the sound of the first 1800 frames from power-on to
//                              out.wav with EmuHawk's own WAV writer (--dump-type=wave); then run
//                              "wait(1800)" and stop. Muting the speakers does not silence the dump.
//
// Snippets can call: press, seq, wait, shot, dump, save, load_state, trace_start, trace_stop,
// watch, unwatch, dis, r8, r16, r32, log. See dev_agent.lua.
//
// Each start makes a new folder local/bizhawk/run-*/ (its command files, settings and Genesis
// folder) and names it in local/bizhawk/current.txt; nothing is deleted. Old run folders can go.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const cfg = JSON.parse(readFileSync(resolve(ROOT, "local/config.json"), "utf8"));
const BIZHAWK = resolve(ROOT, "local/bizhawk");
const CURRENT = resolve(BIZHAWK, "current.txt");
for (const d of [
  BIZHAWK,
  resolve(ROOT, "local/shots"),
  resolve(ROOT, "local/dumps"),
  resolve(ROOT, "local/analysis"),
  resolve(ROOT, "fixtures/states"),
  resolve(ROOT, "local/runtime"),
])
  mkdirSync(d, { recursive: true });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(path: string, timeoutMs: number): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (existsSync(path)) return true;
    await sleep(25);
  }
  return false;
}

/** The current run's folder, or null before the first start. */
function runDir(): string | null {
  const dir = existsSync(CURRENT) ? readFileSync(CURRENT, "utf8").trim() : "";
  return dir && existsSync(dir) ? dir : null;
}

/** The pid of the current run's EmuHawk while it is still running (checked by name, so a reused pid is never taken for it). */
function livePid(): number | null {
  const dir = runDir();
  const pid = dir && existsSync(resolve(dir, "pid.txt")) ? Number(readFileSync(resolve(dir, "pid.txt"), "utf8")) : 0;
  if (!Number.isInteger(pid) || pid <= 0) return null;
  const list = spawnSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8" }).stdout ?? "";
  return /emuhawk/i.test(list) ? pid : null;
}

const [cmd, ...rest] = process.argv.slice(2);

if (cmd === "start") {
  const running = livePid();
  if (running) {
    console.log(`the dev agent is already running (pid ${running}): one user at a time; run "bh.ts stop" first`);
    process.exit(1);
  }
  const exe = cfg.bizhawk.exe as string;
  const lua = resolve(ROOT, "tools/bizhawk/dev_agent.lua");
  const run = mkdtempSync(resolve(BIZHAWK, "run-"));
  const IPC = resolve(run, "ipc");
  mkdirSync(IPC);
  writeFileSync(CURRENT, run);
  // The dev instance runs on a copy of the user's BizHawk settings in which the Genesis folder
  // (saved states, screenshots and above all the cartridge's save memory) is this run's own, new
  // folder. So it never reads or writes a save of the user's, and every start finds a cartridge
  // whose save memory is blank, which a comparison from power-on needs.
  const ownGenesis = resolve(run, "genesis");
  mkdirSync(ownGenesis);
  const settings = JSON.parse(readFileSync(resolve(dirname(exe), "config.ini"), "utf8"));
  for (const entry of settings.PathEntries?.Paths ?? []) if (entry.System === "GEN" && entry.Type === "Base") entry.Path = ownGenesis;
  const ownConfig = resolve(run, "config.ini");
  writeFileSync(ownConfig, JSON.stringify(settings, null, 2));
  const extra: string[] = [`--config=${ownConfig}`];
  // --rom <path> loads another cartridge image instead of the configured one (used for the
  // machine's own CPU test cartridge).
  const romIdx = rest.indexOf("--rom");
  const romPath = romIdx >= 0 ? resolve(ROOT, rest[romIdx + 1]) : cfg.romPath;
  const wavIdx = rest.indexOf("--wav");
  if (wavIdx >= 0) {
    const frames = Number(rest[wavIdx + 2]);
    if (!(Number.isInteger(frames) && frames > 0)) {
      console.log("--wav needs a file and a number of frames");
      process.exit(2);
    }
    const out = resolve(ROOT, rest[wavIdx + 1]);
    mkdirSync(dirname(out), { recursive: true });
    extra.push("--dump-type=wave", `--dump-name=${out}`, `--dump-length=${frames}`);
  }
  const child = spawn(exe, [...extra, `--lua=${lua}`, romPath], {
    cwd: dirname(exe),
    detached: true,
    stdio: "ignore",
    env: { ...process.env, SFC_ROOT: ROOT, SFC_IPC: `${IPC}\\` },
  });
  child.unref();
  writeFileSync(resolve(run, "pid.txt"), String(child.pid));
  const ok = await waitFor(resolve(IPC, "ready.txt"), 40000);
  console.log(ok ? `dev agent ready (pid ${child.pid})` : "dev agent did not report ready within 40 s");
  process.exit(ok ? 0 : 1);
} else if (cmd === "run") {
  const dir = runDir();
  if (!dir) {
    console.log('no dev agent: run "bh.ts start" first');
    process.exit(1);
  }
  const IPC = resolve(dir, "ipc");
  const timeoutIdx = rest.indexOf("--timeout");
  const seconds = timeoutIdx >= 0 ? Number(rest.splice(timeoutIdx, 2)[1]) : 120;
  if (!(seconds > 0)) {
    console.log("--timeout needs a number of seconds");
    process.exit(2);
  }
  const code = rest[0] ? readFileSync(rest[0], "utf8") : readFileSync(0, "utf8");
  // The agent echoes this number: a late answer to an older snippet (one that timed out) is not this one's.
  const id = String(Date.now());
  writeFileSync(resolve(IPC, "cmd.tmp"), `-- run ${id}\n${code}`);
  renameSync(resolve(IPC, "cmd.tmp"), resolve(IPC, "cmd.lua"));
  const end = Date.now() + seconds * 1000;
  let out = "";
  while (Date.now() < end) {
    out = existsSync(resolve(IPC, "result.txt")) ? readFileSync(resolve(IPC, "result.txt"), "utf8") : "";
    if (out.includes(`\nrun=${id}\n`)) break;
    out = "";
    await sleep(25);
  }
  if (!out) {
    console.log("TIMEOUT waiting for the dev agent");
    process.exit(1);
  }
  process.stdout.write(out);
  process.exit(out.startsWith("OK") ? 0 : 1);
} else if (cmd === "stop") {
  const dir = runDir();
  const pid = livePid();
  if (!dir || !pid) {
    console.log("no dev agent running");
    process.exit(0);
  }
  writeFileSync(resolve(dir, "ipc", "cmd.lua"), "client.exit()");
  const end = Date.now() + 5000;
  while (Date.now() < end && livePid()) await sleep(250);
  if (livePid()) {
    process.kill(pid);
    console.log(`the dev agent did not close; ended pid ${pid}`);
  } else console.log("stopped");
} else {
  console.log("usage: bh.ts start [--rom file] [--wav out.wav frames] | run [file.lua] [--timeout seconds] | stop");
  process.exit(2);
}
