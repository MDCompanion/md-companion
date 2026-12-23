// brecert/ps3disasm: ps3.constants.asm EventFlag_* and SceneID_*, ps3.asm's
// generation events and chest table. Route order from Hugues Johnson's Complete
// Guide to Phantasy Star III, character walkthroughs and Third Generation Ending.
// Flag n is the byte $BF00 + n (`event_flags`), set to $FF; the generation is the word at $D01E
// (`generation_index`: 0 Rhys, 1 Ayn, 2 Nial, then the four of the third generation).

import { u16 } from "../shared/bytes.ts";

const EVENT_FLAGS = 0xbf00;
const GENERATION = 0xd01e;

const F = {
  landenPrison: 0x04,
  prisonBreakout: 0x07,
  mieuJoined: 0x09,
  meetingLyle: 0x0c,
  wrenJoined: 0x0e,
  lyleJoined: 0x0f,
  weatherFixed: 0x10,
  lenaJoined: 0x12,
  twoMoons: 0x13,
  cilleKingDefeated: 0x14,
  aynStart: 0x20,
  aynQuestStart2: 0x22,
  aynBoat: 0x23,
  aynBoatBack: 0x24,
  lensolGateOpen: 0x25,
  theaJoined: 0x28,
  sariJoined: 0x29,
  lyleDead: 0x2a,
  azura: 0x31,
  aynQuestEnd: 0x34,
  nialStart: 0x40,
  nialQuestStart2: 0x42,
  alairRescue: 0x49,
  ryanJoined: 0x4e,
  layaJoined: 0x4f,
  dahlia: 0x51,
  seanStart: 0x60,
  escape: 0x61,
  seanReady: 0x62,
  crysStart: 0x80,
  crysReady: 0x81,
  warriorKara: 0x88,
  adanStart: 0xa0,
  adanReady: 0xa1,
  princessKara: 0xa8,
  aronStart: 0xc0,
  aronReady: 0xc1,
  sword: 0xe3,
  miun: 0xe4,
  siren: 0xe5,
  word: 0xe6,
  nei: 0xe7,
  rulakir: 0xe8,
  darkForce: 0xea,
} as const;

/** Per generation, (flag, line) latest first: the first flag set gives the line. */
const STEPS: Record<number, readonly [number | null, string][]> = {
  0: [
    [F.cilleKingDefeated, "Choose Maia to follow Ayn or Lena to follow Nial."],
    [F.twoMoons, "Cross from Shusoran castle over the new land bridge to Cille and defeat its king."],
    [F.lenaJoined, "Go to the control tower in Aridia, where Wren can set the Moon Stone and Moon Tear in the satellite control system."],
    [
      F.weatherFixed,
      "Take the boat north of Rysel to Agoe, then go north to Shusoran; enter the castle through the northwest fountain, duel Lyle and talk to Lena.",
    ],
    [F.lyleJoined, "Take Lyle and Wren to the weather controls on the first floor of the tower."],
    [F.wrenJoined, "Take Wren to the weather control tower so he can fix the weather."],
    [
      F.meetingLyle,
      "Open the cave in the mountains east of Yaata with the Sapphire, go through Aquatica to Rysel and Hazatak, and find Wren in the cave west of Hazatak.",
    ],
    [F.mieuJoined, "Sail from Yaata to the Island Cave and talk to Lyle at the back."],
    [F.prisonBreakout, "The Yaata boatman needs a cyborg aboard: go east to Ilan and on to the lake north-east of the forest."],
    [F.landenPrison, "Get out of the dungeon under Landen castle; Lena at the gate lets Rhys out."],
    [null, "Find Maia, your bride, in Landen castle."],
  ],
  1: [
    [F.aynQuestEnd, "Choose Thea to follow Sean or Sari to follow Crys."],
    [F.azura, "Enter the dungeon on the north side of Azura's palace and defeat Siren."],
    [F.lyleDead, "Go through Techna castle's dungeon and take the rocket behind the sage to Azura."],
    [F.sariJoined, "Return to Draconia. Find the dragon on Cape Dragon Spine east of Endora and fly to Techna."],
    [F.theaJoined, "Go to Landen (Thea's Twin's Ruby opens the way) and face its queen, Sari; the way in is through the Technique shop."],
    [F.lensolGateOpen, "Cross Lensol castle's dungeon and garden, then take the second stairs down to free Thea."],
    [F.aynBoatBack, "Check deserted Cille, then cross to Rysel and go south to Aridia. Find Lyle in the cave west of Hazatak."],
    [F.aynBoat, "Hear the news at Rysel and sail back to Cille."],
    [F.aynQuestStart2, "Visit Lyle in Shusoran castle, then sail to Rysel."],
    [F.aynStart, "Speak to Rhys in Cille castle about the cyborg attack."],
  ],
  2: [
    [F.dahlia, "Find Lune in Dahlia's dungeon and defeat him."],
    [
      F.nialQuestStart2,
      "Cross the bridge to Satera. Take the southwest cave to Elysium, then go south to Divisia and free Alair in the castle dungeon.",
    ],
    [F.nialStart, "Speak to Rhys in Landen castle about Satera."],
  ],
};

export function storyFlag(ram: Uint8Array, n: number): boolean {
  return ram[EVENT_FLAGS + n] !== 0;
}

// Chest numbers in ps3.asm's treasure table (treasure_chest_flags).
// Obj_EventTreasureChest increments the event number for the actual pickup.
const CHEST = { sapphire: 3, lyleGift: 0x55, pendant: 0x2c, aqua: 0x2e, sub: 0x3a, aero: 0x42, tear: 0x56, claw: 0x58, shot: 0x5a };
function opened(ram: Uint8Array, chest: number): boolean {
  return ram[0xbca0 + chest] !== 0;
}

function layaGoal(ram: Uint8Array, scene: number): string | undefined {
  if (opened(ram, CHEST.pendant)) return undefined;
  if (storyFlag(ram, F.layaJoined)) return "Use Laya's Mystery Star in the southwest cave to Frigidia. Find her Pendant in Mystoke castle.";
  if (opened(ram, CHEST.sub))
    return "Take the passage south of Ilan to Aridia. Follow the river southeast of Hazatak and dive into the whirlpool to awaken Laya.";
  if (scene === 0x246 || storyFlag(ram, F.ryanJoined)) return "Collect Wren's Sub Parts from the chest in the rebel cave.";
  return undefined;
}

const shuttle = "Use the palace northwest of Mystoke to reach Elysium, then take Aerone's shuttle to Dahlia.";

// Sean and Crys follow Ayn, Adan and Aron follow Nial. The latter two
// inherit his travel gear. Aron starts with Kara but has to recruit Laya again.
function thirdGoal(ram: Uint8Array, generation: number, scene: number): string | undefined {
  const flag = (n: number) => storyFlag(ram, n);
  if (flag(F.darkForce)) return "Defeat Dark Force to finish the journey.";
  if (flag(F.rulakir)) return "Enter LaShute's dungeon and open the chest on the east wall to face Dark Force.";
  if (flag(F.nei)) return "Equip the Nei weapons and fly east to Terminus. Defeat Rulakir at the back of LaShute.";
  if (flag(F.word)) return "Return to Skyhaven's elders to turn the five legendary weapons into Nei weapons.";
  if (flag(F.sword)) {
    if (!opened(ram, CHEST.claw))
      return flag(F.miun) ? "Pick up Miun's Claw north of Hazatak." : "Show Orakio's Sword to Miun north of Hazatak in Aridia.";
    if (!opened(ram, CHEST.shot))
      return flag(F.siren)
        ? "Pick up Siren's Shot on Sage Isle."
        : "Sail east from Rysel to Sage Isle and find Siren in the east of the cave.";
    return "Bring all five legendary weapons to the elders on the west side of Sage Isle to learn the word of power.";
  }
  if (opened(ram, CHEST.aqua)) return "Sail from Landen's dock and dive into the sunken palace near Yaata for Orakio's Sword.";

  if (generation === 6) {
    if (!flag(F.aronStart) && !flag(F.aronReady)) return undefined;
    if (!opened(ram, CHEST.aero)) return "Aron and Kara can find Wren's Aero Parts in Dahlia's dungeon before leaving.";
    if (!flag(F.layaJoined)) return "Return to Aridia and dive into the whirlpool southeast of Hazatak to recruit Laya again.";
  } else if (!flag(F.warriorKara) && !flag(F.princessKara)) {
    if (scene === 0x26e || scene === 0x272) return "Speak to Lune, Alair and Kara on Dahlia to recruit Kara.";
    if (generation === 5) {
      if (flag(F.adanReady)) return "Take Adan and Gwyn through Elysium to Aerone. Ride the shuttle to Dahlia to meet Lune and Kara.";
      if (flag(F.adanStart)) return "Ask Nial and Laya in Landen castle about the earthquake.";
      return undefined;
    }
    const step = layaGoal(ram, scene);
    if (step) return step;
    if (opened(ram, CHEST.pendant)) return shuttle;
    if (scene === 0x244 || scene === 0x262 || scene === 0x27a)
      return "Cross Divisia's dungeon to South Divisia and go west to the rebel cave for Wren's Sub Parts.";
    if (generation === 3) {
      if (scene === 0x1a8) return "Ask Sari about Satera, then go southwest from Landen to the cave leading to Elysium.";
      if (flag(F.seanReady) || flag(F.escape))
        return "Go northwest across Aridia to Landen. Visit Sari, then take the southwest cave to Elysium and go south to North Divisia.";
      if (flag(F.seanStart)) return "Escape Azura on the shuttle with Wren and Mieu.";
    } else if (flag(F.crysStart) || flag(F.crysReady)) {
      return "Investigate the attacks on Landen. Take the southwest cave to Elysium and cross Divisia to the rebel cave.";
    }
    return undefined;
  }
  if (!opened(ram, CHEST.aero)) return "Take Wren's Aero Parts from Dahlia's dungeon.";
  return "Fly to Skyhaven in Frigidia. Speak to the elders and collect Wren's Aqua Parts from the dungeon.";
}

export function goalOf(ram: Uint8Array): string | undefined {
  const generation = u16(ram, GENERATION);
  const scene = u16(ram, 0xd022);
  if (generation >= 3 && generation <= 6) return thirdGoal(ram, generation, scene);
  if (generation === 0 && storyFlag(ram, F.meetingLyle) && !opened(ram, CHEST.sapphire) && !storyFlag(ram, F.wrenJoined))
    return "Open Lyle's chest in the Island Cave for the Sapphire.";
  if (generation === 1 && opened(ram, CHEST.lyleGift) && !opened(ram, CHEST.tear))
    return "Take the Dragon's Tear from Lyle's chest in Wren's cave.";
  if (generation === 1 && opened(ram, CHEST.tear) && !storyFlag(ram, F.lensolGateOpen) && !storyFlag(ram, F.theaJoined))
    return "Use the Dragon's Tear to reach Draconia. Visit Lensol, then speak to the rescuer in Endora to open the castle.";
  if (generation === 2) {
    if (ram[0xd007] & 8) return "Choose Laya to follow Adan or Alair to follow Aron.";
    if (!storyFlag(ram, F.dahlia)) {
      if (!storyFlag(ram, F.ryanJoined) && storyFlag(ram, F.alairRescue))
        return "Leave through South Divisia and meet Ryan in the rebel cave to the west.";
      if (opened(ram, CHEST.pendant)) return shuttle;
      const step = layaGoal(ram, scene);
      if (step) return step;
    }
  }
  for (const [flag, line] of STEPS[generation] ?? []) {
    if (flag === null || storyFlag(ram, flag)) return line;
  }
  return undefined;
}
