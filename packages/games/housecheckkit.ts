// The few helpers shared by the tools/housecheck.ts of the Phantasy Star games and Shining in the Darkness.
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import type { Genesis } from "../machine/src/genesis.ts";

export const ROOT = resolve(import.meta.dirname, "../..");
export const DEV = resolve(ROOT, "local/runtime/dev");
export const sinkL = new Float32Array(4096);
export const sinkR = new Float32Array(4096);
export const DIRS = ["Up", "Down", "Left", "Right"];
export const w = (m: Genesis, at: number) => (m.ram[at] << 8) | m.ram[at + 1];
export const hash = (m: Genesis) => createHash("sha1").update(m.ram).digest("hex");
