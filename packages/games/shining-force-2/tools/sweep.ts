// Replays this game's button scripts from power-on, buttons only, and on the way:
//   1. makes every test position again (local/runtime/dev/sf2_<name>.state) and says whether each
//      equals the one made when the route was first driven (same work RAM);
//   2. names the scene after every frame and logs each change, counting the frames it could
//      not name ("unknown") and where;
//   3. captures every line of text and, each time the game waits for a button with the text
//      box open, reads the box back from its pixels and compares the two;
//   4. notes what the wide view needs to know: the plane size per scene, and whether the map's
//      layout and blocks in work RAM change during the side-view battle scene.
// Captured text goes to local/spoilers/ (game content); the log and what is printed hold frames,
// scene names, counts and hashes only.
//
//   node packages/games/shining-force-2/tools/sweep.ts [opening] [lost] [retreat] [shop]

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { MachineState } from "../../../machine/src/genesis.ts";
import type { InputScript } from "../../../machine/src/script.ts";
import { decodeState as decodeFile } from "../../../machine/src/state.ts";
import { scene, sceneText } from "../scene.ts";
import { boxMatchesCapture, readBox, readFont } from "../screen-text.ts";
import { chainText, stackChain } from "../stack.ts";
import { hashBytes } from "../../shared/fog.ts";
import { TextCapture } from "../text.ts";
import type { CapturedLine } from "../text.ts";
import { DEV, ROOT, Session, loadRom, positionName, writeOut } from "./harness.ts";

const SCRIPTS = resolve(ROOT, "packages/games/shining-force-2/scripts");
const NL = String.fromCharCode(10);
const names = process.argv.slice(2).length ? process.argv.slice(2) : ["opening", "lost", "retreat", "shop"];
const rom = loadRom();

function hash(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0;
  return h;
}

for (const name of names) {
  const script = JSON.parse(readFileSync(resolve(SCRIPTS, `${name}.script.json`), "utf8")) as InputScript;
  const listed = JSON.parse(readFileSync(resolve(SCRIPTS, `${name}.positions.json`), "utf8")) as {
    positions: { name: string; frame: number }[];
  };
  const session = new Session(rom, false);
  const m = session.machine;
  const log: string[] = [];
  const captured: CapturedLine[] = [];
  const capture = new TextCapture(m, (line) => captured.push(line));
  const font = capture.hooks ? readFont(rom, capture.hooks.font) : null;
  const blank = (s: number) => capture.letters[s] === " " || s >= 0xee;

  let last = "";
  let unknown = 0;
  const unknownAt = new Map<string, number>();
  const frames = new Map<string, number>();
  const planes = new Map<string, Set<string>>();
  let shown: number[] = []; // symbols printed since the box last opened
  let seenLines = 0;
  let openSymbols = 0;
  let waits = 0;
  let agreed = 0;
  let unreadable = 0;
  let waiting = false;
  const disagreed: number[] = [];
  // Layout and blocks around the side-view scene.
  let inScene = false;
  let sceneVisits = 0;
  let sceneFrameCount = 0;
  let controlFrames = 0;
  let layoutChangedInScene = 0;
  let blocksChangedInScene = 0;
  let layoutHash = 0;
  let blocksHash = 0;
  const layoutAtControl = new Set<number>();
  const blocksAtControl = new Set<number>();
  let mapNow = -1;
  let loading = false;
  let settled = 0;
  let loadHash = 0;
  const loads: string[] = [];
  let made = 0;
  let equal = 0;
  const different: string[] = [];

  session.afterFrame = () => {
    const sc = scene(m);
    const text = sceneText(sc);
    frames.set(sc.kind, (frames.get(sc.kind) ?? 0) + 1);
    if (sc.kind === "unknown") {
      unknown++;
      const key = `${sc.detail}: ${chainText(stackChain(m.ram, m.rom, m.cpu.r[15]).slice(0, 4))}`;
      unknownAt.set(key, (unknownAt.get(key) ?? 0) + 1);
    }
    if (text !== last) log.push(`${m.frame} ${text}`);
    last = text;
    const size = `${32 << (m.vdp.reg[16] & 3)}x${32 << ((m.vdp.reg[16] >> 4) & 3)} cells, ${m.vdp.reg[12] & 1 ? 320 : 256} wide`;
    if (!planes.has(sc.kind)) planes.set(sc.kind, new Set());
    planes.get(sc.kind)!.add(size);

    // Text: everything printed since the box opened, against the box's pixels at each wait.
    const boxOpen = ((m.ram[0xaf6c] << 8) | m.ram[0xaf6d]) !== 0;
    if (!boxOpen) shown = [];
    while (seenLines < captured.length) {
      // A finished line: its symbols replace whatever part of it was already counted.
      shown.length -= Math.min(shown.length, openSymbols);
      shown.push(...captured[seenLines++].symbols);
      openSymbols = 0;
    }
    if (capture.open && capture.open.symbols.length > openSymbols) {
      shown.push(...capture.open.symbols.slice(openSymbols));
      openSymbols = capture.open.symbols.length;
    }
    if (!capture.open) openSymbols = 0;
    const chain = stackChain(m.ram, m.rom, m.cpu.r[15]);
    const tail = chain.length ? chain[chain.length - 1] : 0;
    const nowWaiting = boxOpen && tail >= 0x6400 && tail < 0x6600;
    if (nowWaiting && !waiting && font) {
      waits++;
      const box = readBox(m.ram, font);
      unreadable += box.unreadable;
      // A cleared box starts again: only what came after the last clear can be in it.
      const sinceClear = shown.slice(shown.lastIndexOf(0xfb) + 1);
      if (box.unreadable === 0 && boxMatchesCapture(box.lines, sinceClear, blank)) agreed++;
      else if (disagreed.length < 20) disagreed.push(m.frame);
    }
    waiting = nowWaiting;

    // The map's layout and block definitions: as they are whenever the player has control on
    // the battle map, and whether the side-view scene in between leaves them alone.
    // In a battle only the battle area's squares are compared (and the blocks they name): the
    // rest of the two areas is spare room that other code may scribble on.
    let lh = hash(m.ram.subarray(0x0000, 0x2000));
    let bh = hash(m.ram.subarray(0x2000, 0x4400));
    if (m.ram[0xf712] !== 0xff) {
      const ax = m.ram[0xf706];
      const ay = m.ram[0xf707];
      const words: number[] = [];
      const defs: number[] = [];
      for (let y = ay; y < ay + m.ram[0xf709] && y < 64; y++) {
        for (let x = ax; x < ax + m.ram[0xf708] && x < 64; x++) {
          const at = (64 * y + x) * 2;
          words.push(m.ram[at] & 0x03, m.ram[at + 1]); // the block number; the flag bits above it change as units move
          const block = ((m.ram[at] << 8) | m.ram[at + 1]) & 0x3ff;
          for (let i = 0; i < 18; i++) defs.push(m.ram[0x2000 + block * 18 + i]);
        }
      }
      lh = hash(Uint8Array.from(words));
      bh = hash(Uint8Array.from(defs));
    }
    if (sc.kind === "battle-map" && sc.detail === "moving") {
      controlFrames++;
      layoutAtControl.add(lh);
      blocksAtControl.add(bh);
      layoutHash = lh;
      blocksHash = bh;
    }
    if (sc.kind === "battle-scene") {
      if (!inScene) sceneVisits++;
      sceneFrameCount++;
      if (lh !== layoutHash) layoutChangedInScene++;
      if (bh !== blocksHash) blocksChangedInScene++;
    }
    inScene = sc.kind === "battle-scene";
    // When a map's layout is complete: the last frame it changed before the player got control.
    if (m.ram[0xf711] !== mapNow) {
      mapNow = m.ram[0xf711];
      loading = true;
      settled = m.frame;
    }
    if (loading) {
      if (lh !== loadHash) settled = m.frame;
      loadHash = lh;
      if (sc.kind === "exploring" || (sc.kind === "battle-map" && sc.detail === "moving")) {
        loading = false;
        loads.push(`map ${mapNow}: layout last changed ${m.frame - settled} frames before control`);
      }
    }
  };

  const at = new Map<number, string[]>();
  for (const p of listed.positions) at.set(p.frame, [...(at.get(p.frame) ?? []), p.name]);
  const started = performance.now();
  session.play(script, script.frames, (frame) => {
    for (const position of at.get(frame) ?? []) {
      const file = resolve(DEV, `${positionName(position)}.state`);
      if (existsSync(file)) {
        const old = decodeFile(new Uint8Array(readFileSync(file))) as MachineState;
        const same = old.frame === m.frame && hash(old.ram) === hash(m.ram);
        if (same) equal++;
        else different.push(position);
      }
      session.save(position);
      made++;
    }
  });
  const seconds = (performance.now() - started) / 1000;

  // Report (structure only) and the private text file.
  const kinds = [...frames.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ${n}`)
    .join(", ");
  const lineKinds = new Map<string, number>();
  for (const l of captured) lineKinds.set(l.kind, (lineKinds.get(l.kind) ?? 0) + 1);
  const report = [
    `script ${name}: ${script.frames} frames, ${script.events.length} presses, replayed in ${seconds.toFixed(0)} s`,
    `positions: ${made} made again; ${equal} equal to the ones first driven${different.length ? `; DIFFERENT: ${different.join(" ")}` : ""}`,
    `scenes: ${log.length} changes; frames per kind: ${kinds}`,
    `unknown: ${unknown} of ${script.frames} frames (${((unknown * 100) / script.frames).toFixed(2)}%)`,
    ...[...unknownAt.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([k, n]) => `  ${n} frames: ${k}`),
    `plane sizes seen: ${[...planes.entries()].map(([k, v]) => `${k}: ${[...v].join(" | ")}`).join("; ")}`,
    `text: ${captured.length} lines captured (${[...lineKinds.entries()].map(([k, n]) => `${k} ${n}`).join(", ")}); started ${capture.started}, finished ${capture.finished}`,
    `text box read back at ${waits} waits: ${agreed} agree with the capture, ${waits - agreed} do not (${unreadable} lines unreadable)${disagreed.length ? `; first frames that do not: ${disagreed.join(" ")}` : ""}`,
    `side-view scene: entered ${sceneVisits} times, ${sceneFrameCount} frames; the map's layout in work RAM differed from the battle map's on ${layoutChangedInScene} of them, its blocks on ${blocksChangedInScene}`,
    `battle map with the player in control: ${controlFrames} frames, ${layoutAtControl.size} different layouts (block numbers of the battle area), ${blocksAtControl.size} different sets of blocks`,
    `map loads: ${loads.join("; ")}`,
    `captured text hash (all lines, in order): ${hashBytes(captured.flatMap((l) => [l.message & 255, l.message >> 8, ...l.symbols]))}`,
  ];
  console.log(report.join(NL));
  writeOut(`local/logs/sweep_${name}.txt`, report.join(NL) + NL + NL + log.join(NL) + NL);
  writeOut(
    `local/spoilers/sweep_${name}_text.txt`,
    captured
      .map(
        (l) =>
          `[${l.frame} msg ${l.message} ${l.kind} speaker ${l.speaker} caller ${l.caller.toString(16)} hash ${hashBytes(l.symbols)}]${NL}${l.text}${NL}`,
      )
      .join(""),
  );
  writeOut(
    `local/logs/sweep_${name}_lines.txt`,
    captured
      .map((l) => `${l.frame} msg ${l.message} ${l.kind} speaker ${l.speaker} symbols ${l.symbols.length} hash ${hashBytes(l.symbols)}`)
      .join(NL) + NL,
  );
}
