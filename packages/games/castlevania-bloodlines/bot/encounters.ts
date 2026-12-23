// Spoilers. Reaches game positions only for checks.
import { buttonMask, type Genesis } from "../../../machine/src/genesis.ts";
import { later, laterButtons } from "./later.ts";

export interface Encounter {
  stage: number;
  start?: string; // Without a saved start, use John's password.
  inputs: (string | { frames: number; jump?: boolean; up?: boolean })[];
  // Area, room and the view observed while the enemy meter is lit.
  enemyViews: [number, number, "fixed" | "left" | "right" | "both"][];
  // File stem, frame, area, room, Enemy segments.
  checkpoints: [string, number, number, number, number][];
}

// Use two pieces of the live sprite list as aiming cues, following the
// links as in tools/farpixels.ts. On the guard and golem walks, tile $10
// moves with Eric and $200 with his opponent. Keep the last x through flashes.
// These are timing aids for these fights only, not general object identities.
function* fight(m: Genesis, count: number, attack: string, underneath: boolean) {
  const { reg, vram } = m.vdp;
  const word = (at: number) => (vram[at] << 8) | vram[at + 1];
  let hunter = 152,
    target = 155,
    frame = 0;
  for (const key of laterButtons(attack + count)) {
    let slot = 0;
    for (let j = 0; j < 80; j++) {
      const at = ((reg[5] & 126) << 9) + slot * 8;
      const tile = word(at + 4) & 2047;
      const x = (word(at + 6) & 511) - 128;
      if (x >= -16 && x <= 320) {
        if (tile === 0x10) hunter = x;
        if (tile === 0x200) target = x;
      }
      slot = vram[at + 3] & 127;
      if (!slot) break;
    }
    const distance = Math.abs(target - hunter);
    const face = target > hunter ? buttonMask("Right") : buttonMask("Left");
    // Aim up when directly below. For a side attack, close to reach
    // and tap towards the target every 32 frames to keep facing it.
    const direction = underneath ? (distance > 14 ? face : buttonMask("Up")) : distance > 58 || frame % 32 === 0 ? face : 0;
    yield key | direction;
    frame++;
  }
}

export function* encounterButtons(m: Genesis, encounter: Encounter) {
  for (const part of encounter.inputs) {
    if (typeof part === "string") yield* laterButtons(part);
    else yield* fight(m, part.frames, part.jump ? "jx" : "x", !!part.up);
  }
}

export const encounters: Encounter[] = [
  {
    stage: 2,
    start: "stage2-magician",
    enemyViews: [[7, 0x10, "fixed"]],
    inputs: [
      // Resume the magician route on the first swing, then face each guard as it turns.
      later[2].inputs.split(" ").slice(81, 143).join(" "),
      { frames: 1090 },
      "330",
      { frames: 1262 },
      // Go down the staircase and ride the logs as the water falls.
      "rx435 r55 d315 r127 1200 rjx2600 rjx520",
      "rjx475 ra4 r24 rb25 r58 rjx450 dx340 rx70 x0360",
      "r10 rb26 r20 rb26 r32 rb26 r38 rx210 dx520 rx340 rjx580 r20 rb7 ra4 r50",
      "rj50 r30 rb9 ra4 r60 dx590 rx260 rj65 rb24 r24 rb10 ra4 r48 rx120 rjx750 rjx310",
      "r10 rb26 r25 rb25 r47 rx220",
      "rjx440 rjx272 d315 r31 d460 l278 r72 d435",
      // As the water recedes, close in under the golem, then hit its middle from the side.
      { frames: 9000, jump: true, up: true },
      { frames: 4400, jump: true },
      "ujx60",
    ],
    checkpoints: [
      ["", 14007, 3, 0x0d, 0],
      ["", 15599, 3, 0x0d, 0],
      ["", 16259, 4, 0x0e, 0],
      ["", 20707, 5, 0x0f, 0],
      ["", 28477, 6, 0x19, 0],
      ["stage2-golem", 29335, 7, 0x10, 20],
      ["", 41398, 7, 0x10, 17],
      ["", 43038, 7, 0x10, 0],
    ],
  },
  {
    stage: 3,
    enemyViews: [[4, 0x35, "right"]],
    inputs: [
      "r4000 u94 ur600 rx180 ur250 r600 ur700 rx180 ur250 r420 r130",
      // Swing at both gaps on the lower path.
      "r20 rb15 ura68 r240 rj335 rj280 rb16 ura75 r45 rb22 r140",
      "rjx130 ujx2600 rjx650 rx1200",
      "lx100 rx140 lx100 rx140 lx100 rx140 lx100 rx140",
      "ljx180 rjx260 ljx180 rjx260 ljx180 rjx260 ljx180 rjx260",
      "ljx190 rjx215 ljx190 rjx215 ljx190 rjx215 rjx1250",
      "ljx160 rjx260 ljx145 rjx340 ljx140 rjx485",
    ],
    checkpoints: [
      ["stage3-john", 10020, 4, 0x24, 0],
      ["stage3-dragon", 14822, 4, 0x35, 20],
      ["", 22268, 4, 0x35, 0],
      ["", 22571, 5, 0x13, 0],
    ],
  },
  {
    stage: 3,
    start: "stage3-gargoyle",
    enemyViews: [[9, 0x14, "fixed"]],
    inputs: ["ujx860"],
    checkpoints: [["stage3-gargoyle-hit", 22552, 9, 0x14, 15]],
  },
  {
    stage: 4,
    start: "stage4-conveyors",
    enemyViews: [[11, 0x23, "fixed"]],
    inputs: [
      // On the piston, charge the vault before the upper piston withdraws.
      later[4].inputs.split(" ").slice(0, 55).join(" "),
      "lj46 l33 d34 db12 dl58 lb25 l55 lj185 d40 db10 d82 db10 d70",
      // Jump to the gear and climb the stairs.
      "rj304 r46 rb26 r48 rb26 r45 ur320 rb24 r25 u400 ul129 rb26 r38 ur280",
      "ul208 lb27 l24 ul400 lb26 l26 ul300 r50 d38 db10 d90 db10 d90",
      "d45 db10 d94 db10 d94 r15 rb26 r19 rb25 r24 ur174 ur700",
      "l52 lb26 l18 lb26 l25 l8 lb25 l20 ul280 d42 db10 d86 db10 d90 d41 db10 d90 ur300",
      // Vault onto the high pan and wait for the other to rise.
      "r6 d42 db10 d104 r8 rb25 r11 rb25 r22 37",
      "rb25 r4 11 rb25 r18 38 rb25 r4 11 rb25 r9 47 l9 rb23 r13 rb25 r18 40",
      "rb25 r15 rb25 r35 rb25 r20 115 r260 rjx1900",
      "rjx1090 r42 74 rb18 ra4 r18 dx335 r26 dx220",
      "63 r43 rb26 r54 rb25 r27 x0390 40 r60 rb18 ra4 r20 dx190",
      // Ride both girders. Stay on each long enough to clear the skeleton.
      "r35 rb25 r30 70 r7 rb26 r27 76 r7 rb25 r66 70 rb26 r28 x0435",
      "r47 rb26 r50 x0300 r62 rb26 r43 rb26 r215 rjx1000",
      // Turn back to hit the centre as the machine passes overhead.
      ...Array<string>(12).fill("ljx220 rjx170 ljx175 rjx180 ljx215 rjx240 ljx220 rjx230"),
    ],
    checkpoints: [
      ["", 10910, 5, 0x1f, 0],
      ["", 15977, 6, 0x20, 0],
      ["", 17142, 8, 0x2b, 0],
      ["", 19407, 9, 0x21, 0],
      ["", 21933, 9, 0x21, 0],
      ["", 23656, 10, 0x22, 0],
      ["stage4-machine", 24126, 11, 0x23, 20],
      ["", 25973, 11, 0x23, 18],
      ["", 43579, 11, 0x23, 0],
    ],
  },
  {
    stage: 5,
    enemyViews: [[6, 0x3c, "fixed"]],
    inputs: [
      // Through the pollen, then kneel to break the bone tower.
      "1 rj510 lj680 rj2210 rj2100 rjx2200 rjx1700 r250 rjx1900 r140",
      "dx245 r21 dx300 r22 dx300 rx420 dx650 r380",
      // Swing across the gap and take the lower entrance to the spiral.
      "r87 rb11 ura74 r180 rj2900 ul135 ur700 lb22 l12 24 lb25 l8 25 lb19 l10 24",
      ...Array<string>(3).fill("rb23 r14 rb23 r14 b23 14 b23 14 b23 14 b23 14"),
      ...Array<string>(7).fill("b23 14 b23 14 b23 14 rb23 r14"),
      "rj210 rx420 lx110 rx430 lx110 rx470 lx110 rx850 rx550 r148",
    ],
    checkpoints: [
      ["stage5-john", 22676, 6, 0x3c, 20],
      ["", 25168, 6, 0x3c, 0],
      ["", 25885, 7, 0x31, 0],
    ],
  },
  {
    stage: 5,
    start: "stage5-moth",
    enemyViews: [[8, 0x32, "left"]],
    inputs: ["ujx6000"],
    checkpoints: [
      ["stage5-moth-final", 29827, 8, 0x32, 6],
      ["", 31466, 8, 0x32, 0],
    ],
  },
  {
    stage: 6,
    start: "stage6-card-fight",
    enemyViews: [
      [6, 0x40, "fixed"],
      [6, 0x3e, "fixed"],
      [6, 0x3f, "fixed"],
      [6, 0x43, "right"],
      [8, 0x34, "left"],
      [11, 0x26, "both"],
    ],
    inputs: [
      // Finish the first summon. Move in from the left to select the next card.
      "ujx4500 ujx8000 rjx140 ujx2300 rjx76 ujx2800",
      { frames: 4502, jump: true, up: true },
      "ujx1400 rjx120 ujx1650 rjx240 ljx205 rjx188 ujx1600",
      // Last summon, then Death, the stairs and Bartley.
      "ujx4500 ujx4600 rx620 ur600 rjx1060 ljx95 ujx3800 r28 dx2600 rx70 dx1650",
      "r22 dx2500 rjx140 ujx2300 rx400 ur700",
      // Jump and strike as Dracula appears, then from underneath.
      "rjx1800 ljx90 ujx2800 ujx6600 ujx5800 ujx3000",
    ],
    checkpoints: [
      ["", 23170, 6, 0x40, 0],
      ["stage6-second-card", 28937, 6, 0x3e, 20],
      ["", 37902, 6, 0x3e, 0],
      ["", 44854, 6, 0x3f, 0],
      ["stage6-death-duel", 45623, 6, 0x43, 20],
      ["", 46363, 6, 0x43, 17],
      ["", 51391, 6, 0x43, 0],
      ["stage6-medusa", 53790, 8, 0x34, 20],
      ["", 62928, 8, 0x34, 3],
      ["", 63299, 8, 0x34, 0],
      ["stage6-dracula", 69789, 11, 0x26, 20],
      ["", 79957, 11, 0x26, 0],
      ["", 83483, 11, 0x26, 0],
      ["stage6-dracula-final", 84003, 11, 0x26, 20],
      ["", 89054, 11, 0x26, 0],
    ],
  },
];
