// Spoilers for Alien 3. The full button sweep and state writer are in tools/passages.ts.
import { test } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide } from "../../../wideview/render.ts";
import { localPath } from "../../shared/localdata.ts";
import { cartridge, press, rescue } from "../bot/play.ts";
import { checkpoints, verify } from "../tools/passages.ts";

const rom = cartridge();
for (const [key, [name, frame]] of Object.entries(checkpoints)) {
  const level = Number(key);
  const path = localPath("states/alien-3/" + name + ".state");
  const saved = existsSync(path);
  const skip = !rom ? "no verified Alien 3 revision 01" : !saved && level !== 1 ? "missing " + name : false;
  test("duct margins and live sprites on level " + level, { skip, timeout: 60000 }, () => {
    const m = new Genesis(rom!, { sound: true, render: drawWide });
    if (saved) m.restore(decodeState(new Uint8Array(readFileSync(path))) as MachineState);
    else press(m, rescue[0][1]);
    verify(m, level, frame);
  });
}
