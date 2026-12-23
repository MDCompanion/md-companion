// Drives the game by steps from a saved test position (or from power-on) and keeps the button
// presses, so that every position reached can be made again from power-on by a button script.
// Pictures, states and scripts go under local/ (game data).
//
//   node packages/games/shining-force-2/tools/play.ts [--from <position>] [--to <position>] <step> ...
//
// Steps:
//   A:3  Up+A:10     hold those buttons for that many frames (default 3)
//   wait:60          run frames with nothing held
//   shot:name        write local/shots/play_<name>.png
//   save:name        save the position reached so far (state and button script)
//   mark:name        the same, and the frame is listed in the positions file
//   ram:file         write work RAM to local/dumps/<file>.ram
//   vram:file        write video memory and the video registers to local/dumps/<file>.vram / .regs
//   tap:A:8:20       press A eight times, 20 frames apart (3 held)
//   and the steps of macros.ts, which read the game's memory to choose their presses:
//   info, walk:x,y, talk:e, text, idle, watch:n, until:lo-hi, battle[:turns], peek:addr[:n]
// Options:
//   --steps <file>      read steps from a file as well (several per line, # starts a comment)
//   --script <file>     write the whole button script (frames and buttons only) at the end
//   --positions <file>  write the marked positions and their frames at the end
// Without --to nothing is saved unless a save: or mark: step says so.
// Text the game shows while driven goes to local/spoilers/play-text.txt (game content); only
// the number of lines is printed.

import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TextCapture } from "../text.ts";
import { ROOT, Session, hex, loadRom, positionExists, u8, writeOut } from "./harness.ts";
import { MACROS, autoMarks } from "./macros.ts";

const NL = String.fromCharCode(10);
const args = process.argv.slice(2);
const take = (flag: string): string | undefined => {
  const i = args.indexOf(flag);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const from = take("--from");
const to = take("--to");
const stepsFile = take("--steps");
const scriptOut = take("--script");
const positionsOut = take("--positions");
if (stepsFile) {
  for (const line of readFileSync(resolve(ROOT, stepsFile), "utf8").split(NL)) {
    const hash = line.indexOf("#");
    args.push(...(hash >= 0 ? line.slice(0, hash) : line).trim().split(" ").filter(Boolean));
  }
}
const marks: { name: string; frame: number }[] = [];
const session = new Session(loadRom());
if (from) {
  if (!positionExists(from)) throw new Error(`no position "${from}" in local/runtime/dev`);
  session.load(from);
}
const m = session.machine;
const textFile = resolve(ROOT, "local/spoilers/play-text.txt");
mkdirSync(resolve(ROOT, "local/spoilers"), { recursive: true });
let lines = 0;
appendFileSync(textFile, `${NL}=== from ${from ?? "power-on"} frame ${m.frame}: ${args.join(" ").slice(0, 300)}${NL}`);
const capture = new TextCapture(m, (line) => {
  lines++;
  appendFileSync(
    textFile,
    `[${line.frame} msg ${line.message} ${line.kind} speaker ${line.speaker} caller ${line.caller.toString(16)}]${NL}${line.text}${NL}`,
  );
});
if (!capture.attached) console.log("text routine not found in this ROM");
for (const step of args) {
  const [word, ...rest] = step.split(":");
  const value = rest[0];
  if (word === "wait") session.run(Number(value ?? 60));
  else if (word === "shot") session.shot(`play_${value}`);
  else if (word === "save") session.save(value);
  else if (word === "mark") {
    session.save(value);
    marks.push({ name: value, frame: m.frame });
  } else if (word === "ram") writeOut(`local/dumps/${value}.ram`, m.ram.slice());
  else if (word === "vram") {
    writeOut(`local/dumps/${value}.vram`, m.vdp.vram.slice());
    writeOut(`local/dumps/${value}.regs`, m.vdp.reg.slice());
  } else if (word === "tap") {
    for (let i = 0; i < Number(rest[1] ?? 1); i++) {
      session.run(3, value);
      session.run(Number(rest[2] ?? 20));
    }
  } else if (MACROS[word]) {
    const said = MACROS[word](session, rest);
    marks.push(...autoMarks.splice(0));
    if (said) console.log(`${step}: ${said}`);
    // A route is only worth following while every step does what it was written to do.
    if (stepsFile && said && /^(blocked|no way|gave up|could not|stopped|not found|stuck)/.test(said)) {
      console.log(`route stopped at frame ${m.frame}: the step above failed`);
      session.save("route_failed");
      break;
    }
  } else session.run(Number(value ?? 3), word);
}
if (to) session.save(to);
if (scriptOut) writeOut(scriptOut, JSON.stringify(session.script()));
if (positionsOut) writeOut(positionsOut, JSON.stringify({ frames: m.frame, positions: marks }, null, 1) + NL);
console.log(
  `text lines ${lines} (local/spoilers/play-text.txt); frame ${m.frame}; presses ${session.events.length}; map ${u8(m, 0xf711)} battle ${hex(u8(m, 0xf712), 2)} pc ${hex(m.cpu.pc, 6)}${m.cpu.halted ? " HALTED" : ""}`,
);
