// Button gestures from Sega's instruction manual. The stated command costs are
// from the US cartridge's spirit update routines, with Spirit_TrySpendAliSP
// requiring a positive remainder. The ongoing drain is separate.
import { SPIRITS } from "./panels.ts";
import type { StatusView } from "./panels.ts";

interface Command {
  gesture: string;
  effect: string;
  cost?: number;
}

const actions: { source: string; commands: Command[] }[] = [
  {
    source: "Water/steam",
    commands: [
      { gesture: "A", effect: "Stun/douse", cost: 5 },
      { gesture: "A x2", effect: "Heal Ali", cost: 20 },
      { gesture: "Hold A", effect: "Water storm" },
    ],
  },
  {
    source: "Fire",
    commands: [
      { gesture: "A", effect: "Fire breath", cost: 6 },
      { gesture: "A x2", effect: "Fireball", cost: 8 },
      { gesture: "Hold A", effect: "Firestorm", cost: 25 },
    ],
  },
  {
    source: "Mirrors/ice",
    commands: [
      { gesture: "A", effect: "Claw/hook", cost: 7 },
      { gesture: "Hold A", effect: "Scout safely" },
    ],
  },
  {
    source: "Plants",
    commands: [
      { gesture: "A", effect: "Bite foes", cost: 4 },
      { gesture: "A x2", effect: "Recall Bow", cost: 9 },
      { gesture: "Hold A", effect: "Stun pollen", cost: 28 },
    ],
  },
];

export function spiritCards(status: StatusView) {
  return SPIRITS.flatMap((name, index) => {
    if (!status.met.includes(name)) return [];
    const active = status.spirit === name;
    const { source, commands } = actions[index];
    return [
      {
        name,
        active,
        source,
        stone: status.stones[index] ?? 0,
        commands: commands.map((command) => ({
          ...command,
          low: active && command.cost !== undefined && status.sp <= command.cost,
        })),
      },
    ];
  });
}
