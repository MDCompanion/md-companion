// A wide view for the builds whose address table is the supported one.
// A build not named here keeps the console's own picture (its addresses are not the table's).

import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { coreFingerprint, sameLayoutCode } from "../identify.ts";
import type { CartridgeFacts } from "../identify.ts";

function consolePicture(): WideViewRules {
  return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false };
}

/**
 * The supported layout always uses `make`. A named known build uses it too (its table is the
 * supported one). Anything else keeps the console's picture.
 */
export function wideViewForBuilds(
  facts: CartridgeFacts,
  make: (machine: Genesis) => WideViewRules,
  names: readonly string[],
): (machine: Genesis) => WideViewRules {
  return (machine) => {
    const rom = machine.rom;
    if (sameLayoutCode(facts, rom)) return make(machine);
    for (const b of facts.builds ?? []) {
      if (!names.includes(b.name)) continue;
      if (coreFingerprint(rom, b.size) === b.core) return make(machine);
    }
    return consolePicture();
  };
}
