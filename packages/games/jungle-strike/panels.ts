// Jungle Strike's status words, for Desert Strike's status panel and level map (../desert-strike/
// panels.ts). Pure: the Node host (host.ts) and the page host (companion/pagepanels.ts) both read
// them from here.

import type { StatusFacts } from "../desert-strike/panels.ts";

/**
 * The public Action Replay list's words (almarsguides, cited), checked in the code: fuel taken
 * from $FF10C6 at $3C62C, a life from $FF10CE at $3C7A0, load counted at $FF10CA at $45350, the
 * campaign word $FF10B2 read at $3D8EA. Armour is word $2C of the helicopter object, whose
 * address is the long at $FF29E8 (read with the pause facts: ../desert-strike/pause.ts readArmour).
 */
export const JUNGLE_STATUS: StatusFacts = { fuel: 0x10c6, armour: -1, lives: 0x10ce, load: 0x10ca, campaign: 0x10b2, started: 0x10c6 };
