// Spoilers. Run with --out <folder> only to remake saved positions for checks.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { encodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { RAM, sceneName, xmenView } from "../status.ts";

/** Player 1's box in level pixels: left, right, top, bottom (object +$4E, +$52, +$4C, +$50). */
export function box(ram: Uint8Array): { left: number; right: number; top: number; bottom: number } {
  const w = (at: number) => {
    const v = (ram[RAM.player1 + at] << 8) | ram[RAM.player1 + at + 1];
    return v & 0x8000 ? v - 0x10000 : v;
  };
  return { left: w(0x4e), right: w(0x52), top: w(0x4c), bottom: w(0x50) };
}

export class Driver {
  readonly m: Genesis;
  constructor(m: Genesis) {
    this.m = m;
  }
  /** Holds `buttons` ("" for none, "Left+C") for `frames` frames. */
  hold(buttons: string, frames: number): void {
    this.m.setButtons(0, buttons ? buttonMask(buttons) : 0);
    for (let i = 0; i < frames; i++) this.m.runFrame();
  }
  /** Plays "buttons:frames" steps in turn. */
  play(script: string): void {
    for (const step of script.split(" ")) {
      const [b, n] = step.split(":");
      this.hold(b === "." ? "" : b, +n);
    }
  }
  get box() {
    return box(this.m.ram);
  }
}

/** Right along the ground, a short attack every `every` frames counted from frame `from`, a double jump wherever the walk stalls. */
function walkRight(d: Driver, untilLeft: number, maxFrames: number, every = 32, from = 0): void {
  const seen: number[] = [];
  const start = d.m.frame;
  while (d.box.left < untilLeft && d.m.frame - start < maxFrames) {
    seen.push(d.box.left);
    if (seen.length > 30) seen.shift();
    if (seen.length === 30 && seen[29] - seen[0] < 6) {
      d.play("Right+C:14 Right:6 Right+C:12 Right:20");
      seen.length = 0;
      continue;
    }
    d.hold((d.m.frame - from) % every < 2 ? "Right+B" : "Right", 1);
  }
}

/** The route's steps: each plays, then names the place it must end in. */
const STEPS: { n: number; run(d: Driver): void; done(d: Driver): boolean }[] = [
  {
    n: 1,
    run: (d) => d.hold("", 200),
    done: (d) => xmenView(d.m.ram).stage === "Siberia" && xmenView(d.m.ram).character !== "",
  },
  {
    n: 2,
    run: (d) => (walkRight(d, 1540, 2400), d.hold("", 30)),
    done: (d) => d.box.left >= 1536 && d.box.bottom === 736,
  },
  {
    n: 3,
    run: (d) => d.play("Left:6 .:10 Left+C:14 Left:6 Left+C:12 Left:30 .:20"),
    done: (d) => d.box.bottom === 672 && d.box.left >= 1344 && d.box.left < 1400,
  },
  {
    n: 4,
    run: (d) => d.play("Left+B:4 .:10 Left+B:4 .:10 Left+B:4 .:10 Left+B:4 .:10 Left:60 .:10"),
    done: (d) => d.box.bottom === 672 && d.box.left < 1248,
  },
  {
    n: 5,
    run: (d) => d.play("Left:20 Left+C:14 Left:8 Left+B:3 Left:10 Up:420"),
    done: (d) => d.box.top === 288 && d.box.left < 1184,
  },
  {
    n: 6,
    run: (d) => d.play("Up+Right:40 Up+Right+C:12 Up+Right:6 Up+Right+C:10 Up+Right:16 .:20"),
    done: (d) => d.box.bottom === 512 && d.box.left >= 1200,
  },
  {
    n: 7,
    run: (d) => d.play("Right:60 Right+C:14 Right:6 Right+C:10 Right:20 .:20 Right+C:14 Right:6 Right+B:3 Right:6 Up:200"),
    done: (d) => d.box.top === 192,
  },
  {
    n: 8,
    run: (d) => d.play("Up+Left:240"),
    done: (d) => d.box.top === 192 && d.box.left < 1240,
  },
  {
    n: 9,
    run: (d) => d.play("C:14 Right:30 .:20 Left:30 .:6"),
    done: (d) => d.box.bottom === 352 && d.box.left < 1260,
  },
  {
    n: 10,
    run: (d) => d.play("Left+C:14 Left:6 Left+C:12 Left:30 .:20"),
    done: (d) => d.box.bottom === 256 && d.box.left < 1184,
  },
  {
    n: 11,
    run: (d) => d.play("Right:4 Left+C:10 Left:6 Left+B:3 Left:8 Up:300"),
    done: (d) => d.box.top === 8,
  },
  {
    n: 12,
    run: (d) => d.play("Right+C:8 Right:2 Right+C:10 Right:20 .:10 Right+C:14 Right:6 Right+C:12 Right:30 .:10"),
    done: (d) => d.box.bottom === 160 && d.box.left > 1360,
  },
  {
    n: 13,
    run: (d) => (walkRight(d, Infinity, 3000), d.hold("", 30)),
    done: (d) => d.box.left >= 4640 && d.box.left < 4768,
  },
  {
    n: 14,
    run: (d) => d.play("Left:22 .:10 Left:8 Left+C:8 Left:1 Left+C:8 Left:20 .:20"),
    done: (d) => d.box.bottom === 512,
  },
  {
    n: 15,
    run: (d) => d.play(".:10 Right+C:6 Right:2 Right+C:8 Right:20 .:20"),
    done: (d) => d.box.bottom === 384 && d.box.left >= 4600,
  },
  {
    n: 16,
    run: (d) =>
      d.play("Right:60 Right+C:10 Right:6 Right+B:3 Right:6 Up:200 Up+Right:40 Up+Right+C:12 Up+Right:6 Up+Right+C:10 Up+Right:16 .:20"),
    done: (d) => d.box.bottom === 160 && d.box.left >= 4832,
  },
  {
    n: 17,
    run: (d) => (walkRight(d, 6440, 3000, 4, d.m.frame), d.hold("", 20)),
    done: (d) => d.box.left >= 6440 && d.box.right <= 6531,
  },
  {
    n: 18,
    run: (d) => d.play("Left:10 .:10 Right:8 Right+C:12 Right:2 Right+C:8 Right:20 .:20"),
    done: (d) => d.box.bottom === 674,
  },
  {
    n: 19,
    run: (d) => d.play(".:6 Right+C:4 Right:2 Right+C:14 Right:20 .:20"),
    done: (d) => d.box.bottom === 672,
  },
  {
    n: 20,
    run: (d) => d.play(".:6 Right+C:16 Right:6 Right+C:14 Right:20 .:20"),
    done: (d) => d.box.bottom === 544,
  },
  {
    n: 21,
    run: (d) => (walkRight(d, 8200, 3000, 4, d.m.frame), d.hold("", 30)),
    done: (d) => d.box.left >= 8200 && d.box.bottom === 608,
  },
  {
    n: 22,
    run: (d) => d.play("Right+B:4 .:8 ".repeat(10) + "Right:60 .:60"),
    done: (d) => sceneName(d.m.ram) === "",
  },
];

interface RunResult {
  /** The last step that ended where the route says. */
  reached: number;
  /** The first step that did not, or 0 when every step did. */
  failed: number;
}

/** Plays the steps in order on a machine at power-on. */
export function runRoute(m: Genesis, save?: (name: string) => void): RunResult {
  const d = new Driver(m);
  let reached = 0;
  for (const step of STEPS) {
    step.run(d);
    if (!step.done(d)) return { reached, failed: step.n };
    reached = step.n;
  }
  save?.("siberia-end");
  return { reached, failed: 0 };
}

if (import.meta.main) {
  const at = process.argv.indexOf("--out");
  const out = at > 0 && process.argv[at + 1];
  if (!out) throw Error("Pass --out <folder> for the test positions");
  mkdirSync(out, { recursive: true });
  const file = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.path;
  if (!file) throw new Error("no X-Men 2: Clone Wars ROM in the game folders");
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(file))), { sound: true });
  const result = runRoute(m, (name) => writeFileSync(join(out, name + ".state"), encodeState(m.snapshot()), { flag: "wx" }));
  if (result.failed) throw Error("Siberia stopped at step " + result.failed);
}
