// Spoilers. Reaches game positions only for checks.
import { buttonMask } from "../../../machine/src/genesis.ts";

// A number counts frames. Directions and A/B are held. The two repeated
// inputs start on the first frame of their group, even after another group.
const held: Record<string, string> = { u: "Up", d: "Down", l: "Left", r: "Right", a: "A", b: "B" };

// A count may carry a leading zero (x0360). It reads the same.
export function* laterButtons(inputs: string) {
  for (const group of inputs.trim().split(/\s+/)) {
    const match = /^([udlrabxj]*)(\d+)$/.exec(group);
    if (!match) throw Error("Bad button group " + group);
    const [, keys, frames] = match;
    let mask = 0;
    for (const key of keys) if (held[key]) mask |= buttonMask(held[key]);
    const attack = keys.includes("x") ? buttonMask("A") : 0;
    const jump = keys.includes("j") ? buttonMask("B") : 0;
    for (let i = 0; i < Number(frames); i++) yield mask | (i % 24 < 4 ? attack : 0) | (i % 56 < 20 ? jump : 0);
  }
}

interface Route {
  start: string;
  frame: number;
  area: number;
  end: number;
  wide: number[];
  meters: [number, number][];
  bosses: string[];
  inputs: string;
}

export const later: Record<number, Route> = {
  2: {
    start: "stage2-boomerang.state",
    frame: 2873,
    area: 1,
    end: 3,
    meters: [[3, 14]],
    wide: [1, 2, 3],
    bosses: ["stage2-magician.state"],
    inputs: [
      // Leap above the first charge and hit the minotaur on the way down.
      "b23 a4 r29 r10 rb25 r38 rb24 r28 r30 rb24 r39 r23 rb25 r46 r102 rb25 r38 rb25 r27 rb24 r38",
      "r48 rb24 r39 r90 rb24 r40 rj145 r50 rb24 r66 r110 rb25 r267",
      // Let the screen catch up on the stairs above the rising water.
      "r33 rb26 r24 u94 250 u145 rx246 ur132 u130 152 l20 lb23 l35 l16 lb24 l40 u120 120 r15 rb12",
      "ra4 r16 u80 405 u72 ul120 u200 ur145 u138 ur36 u150 179 36 r32 rb22 r16 rb23 r18 u245 ur45",
      "u250 ul186 u271 r11 u210",
      // Jump and strike as the magician changes sides, then meet the armoured guard.
      "r70 r110 l54 lb7 la4 l33 68 r17 rb7 ra4 r33 68 l40 lb7 la4 l33 46 r36 rb7 ra4 r33 40 l23 lb7",
      "la4 l33 40 r24 rb7 ra4 r33 40 l40 lb7 la4 l33 40 r33 rb7 ra4 r33 l44 rb7 ra4 r33 40 l22 lb7",
      "la4 l33 50 r19 rb7 ra4 r33 54 l42 lb7 la4 l33 85 rjx670 rjx1450 l85 ujx1200 ljx290 ujx1450",
    ].join(" "),
  },
  3: {
    start: "stage3-tower.state",
    frame: 6602,
    area: 2,
    end: 9,
    meters: [[9, 16]],
    wide: [2, 3, 6, 8],
    bosses: ["stage3-gargoyle.state"],
    inputs: [
      // Tower entrance, then Eric's vaults to the high exit.
      "ur600 rx180 ur250 l72 d40 db10 d100 db10 d100 db10 d100 db10 d100 db10 d100 db10 d100 r360",
      "d40 db10 d90 db10 d90",
      // Jump across the swaying shaft, then take the left exit.
      "rx172 l14 lb26 l14 20 95 b30 25 65 r24 rb20 92 b30 98 rb21 107 lb18 110 120 b30 98 20 b25 103",
      "b25 103 r7 rb20 101 rb20 108 rb22 106 lb15 113 lb20 108 b25 103 l22 lb20 86 b24 104 rb22 106",
      "b23 105 lb21 107 lb18 110 rb22 106 r7 rb29 92 b23 105 b23 105 b23 105 lb22 58",
      // Mummies and stairs.
      "lx400 ul490 ul260 u250 lb30 l30 u280 lx150 lb30 l8 u240 lj100 u400 ur650 rx350 rj50 ur340",
      // Circling steps. Wait for each run of platforms, then climb through the centre.
      "l46 lb24 l18 lb24 l18 lb24 l18 lb24 l18 lb24 l18 lb24 l18 lb24 l18 65 lb8 la4 l30 lb8 la4 l30",
      "lb8 la4 l30 lb8 la4 l30 lb8 la4 l30 102 lb8 la4 l30 lb8 la4 l30 lb8 la4 l30 lb8 la4 l30 lb8",
      "la4 l30 105 lb24 l18 lb24 l18 47 95 63 b22 30 rb17 23 b20 20 b20 20 b20 20 b20 20 b20 20 l20",
      "80 j224 l15 j280 rx85 j120 240 rb8 ra4 r30 rb8 ra4 r30 rb8 ra4 r30 rb8 ra4 r30 rb8 ra4 r30",
      "rb8 ra4 r30 rb8 ra4 r30 rb24 r18 rb24 r18 rb24 r18 rb24 r18 rb24 r18 rb24 r18 rb24 r18 rb24",
      "r18 100 rb24 r18 rb24 r18 rb24 r18 rb24 r18 rb24 r18 142 rb24 r18 rb24 r18 rb24 r18 rb24 r18",
      "rb24 r18 rb24 r18 150 rb24 r18 rb24 r18 rb24 r18 rb24 r18",
      // Last gap, then the gargoyle.
      "rb22 r230 rb25 r36 rb24 r150 60 ujx550",
    ].join(" "),
  },
  4: {
    start: "stage4-conveyors.state",
    frame: 4542,
    area: 2,
    end: 4,
    meters: [],
    wide: [2, 3, 4],
    bosses: [],
    inputs: [
      // Climb the belts and go down the two staircases.
      "ur720 d48 db10 d75 ur185 rj490 l41 dl380 r7 d330 r11 d265 rjx640",
      // Cross the upper belts, then pass the mace skeleton.
      "ur251 d44 db10 d70 db10 d58 r16 rb11 ra4 r53 rb24 r32 r128 rb24 r38 rb8 ra4 r44 rx190 r280",
      // Climb to the moving pistons.
      "lb26 17 rb25 r47 rb24 r14 rb16 24 lb27 16 rb26 16 lb26 17 b26 18 d37 db10 d95 db10 d95 lj320",
      "lj46 l25 l16 lb21 l24",
    ].join(" "),
  },
  5: {
    start: "stage5-garden.state",
    frame: 3111,
    area: 1,
    end: 8,
    meters: [
      [7, 0],
      [8, 14],
    ],
    wide: [1, 2, 4, 7, 8],
    bosses: ["stage5-guardians.state", "stage5-moth.state"],
    inputs: [
      // Reverse direction in the pollen. Cross the garden and chandelier hall.
      "r130 l345 lb25 l70 rj560 rj2300 rjx2200 rjx1700 r35 dx660 r310 r240",
      // Vault past the slimes and cross the roof.
      "d38 db10 d84 db10 d84 db10 d84 db10 d84 db10 d84 db10 d84 r15 d35 db10 d84 db10 d84 r16 d35",
      "db10 d72 db10 d78 d45 db10 d58 rb28 r140 rj640 rjx2400 r320 ur580",
      // Spiral stairs, knights, tower guardians and the long descent.
      "l285 r260 rjx2600 lx130 r47 jx1380 ujx1500 r1880 rjx598 r83 ujx1600",
    ].join(" "),
  },
  6: {
    start: "stage6-mirrors.state",
    frame: 4279,
    area: 2,
    end: 6,
    meters: [[6, 17]],
    wide: [3, 4, 5, 6],
    bosses: ["stage6-death.state", "stage6-card-fight.state"],
    inputs: [
      // Mirror hall. Use the ground under Eric's feet to time the gaps.
      "rj490 rjx345 rb28 r32 rb28 r43 r12 rb25 r28 r9 rb12 ra4 r40 r14 rb23 r37 rb23 r37 rb23 r37",
      "rb24 r34 r10 rb24 r36 a4 44 rb24 r37 rb24 r22 rb22 r26 rb24 r240 r139",
      // Inverted hall. Down takes Eric up the stairs here.
      "rx530 dx150 dr165 r43 rb24 r19 rb24 r28 rb24 r23 r62 rb23 r22 rb24 r30 rb24 r30 r8 rb23 r14",
      "rb24 r16 rb24 r45",
      // Mech-knights, stairs and Death's cards.
      "rx560 rjx3000 rjx900 ur690 r70 410 l52 ujx2200 ljx950 rjx1400",
    ].join(" "),
  },
};
