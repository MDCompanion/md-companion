// A Genesis as the runner's host. Sound is drained each frame, as the play tool does, so a
// recording replays in the existing tools.

import { Genesis, type MachineState } from "../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../machine/src/state.ts";
import type { Host } from "./runner.ts";
import { drawWide } from "../../wideview/render.ts";

const left = new Float32Array(4096);
const right = new Float32Array(4096);

export function genesisHost(machine: Genesis): Host {
  return {
    get frame() {
      return machine.frame;
    },
    ram: machine.ram,
    setButtons(mask: number) {
      machine.setButtons(0, mask);
    },
    runFrame() {
      machine.runFrame();
      machine.sound?.drain(left, right);
    },
    take: () => encodeState(machine.snapshot()),
    put(bytes: Uint8Array) {
      machine.restore(decodeState(bytes) as MachineState);
    },
  };
}

/** The machine the tools replay a script on: picture and sound on, so the recording matches. */
export function newMachine(rom: Uint8Array): Genesis {
  return new Genesis(rom, { render: drawWide, sound: true });
}
