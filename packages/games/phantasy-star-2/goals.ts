// Read story progress from jon13doe/SEGA_ps2_disasm (ps2.asm and ps2.constants.asm).
// Story bytes: one per event from $C710 (`event_flags`; event n is $C710 + n). Towns seen: $C700 +
// the town's map number holds that number once visited (the map loader, `cmpi.w #MapID_Ryuon`).
// Items: 16 bytes from +$28 in each 64-byte member record at $C000 (`character_stats+items`), the
// item number in the low 7 bits; members from `party_member_id` ($C608), `party_members_num` + 1
// of them ($C600), as `CheckItemExistInventory` walks them.

import { u16 } from "../shared/bytes.ts";

const ARIMA_SEEN = 0xc705;
const AUKBA_SEEN = 0xc70a;
const PLANET = 0xc658; // Map_LoadData copies bit 7 of the map header into planet_index.
/** Event 5: the North Bridge scene with Darum ends with this set (ROM `$EAB0`). */
const DARUM_DONE = 0xc715;
/** Set with the Jet Scooter at Roron ("events after Roron" in ps2.asm). */
const SCOOTER = 0xc716;
/** Event $1B, bit 0: the Key Tube put in the bridge south of the lab (`ItemAction_KeyTube`). */
const BRIDGE_OPEN = 0xc72b;
/** Events $1D, $1F, $21, $23, bit 0: a card in each dam's console (Green, Blue, Yellow, Red); each drains part of the flooded field (ROM `$9258`). */
const DAMS: readonly [number, string][] = [
  [0xc733, "Red"],
  [0xc731, "Yellow"],
  [0xc72f, "Blue"],
  [0xc72d, "Green"],
];
/** Musik played in the Dam Control Tower (event 7; `TechEffect_Musik`). */
const MUSIK_PLAYED = 0xc734;
/** The Commander's talk after Climatrol (ROM `$CA58`). */
const DAM_MISSION = 0xc736;
/** Past Climatrol (ps2.asm: "past Climatrol events"). */
const CLIMATROL_DONE = 0xc737;

const ITEM = { keyTube: 0x03, gum: 0x04, letter: 0x09, recorder: 0x0a, leaf: 0x0b, teim: 0x7c } as const;

export function hasItem(ram: Uint8Array, item: number): boolean {
  const members = u16(ram, 0xc600) + 1;
  for (let m = 0; m < members && m < 8; m++) {
    const id = u16(ram, 0xc608 + m * 2) & 7;
    const at = 0xc000 + id * 64 + 0x28;
    for (let k = 0; k < 16; k++) if ((ram[at + k] & 0x7f) === item) return true;
  }
  return false;
}

// ItemID_* from ps2.constants.asm. The treasure list in ps2.asm pairs the pieces
// with their dungeons. Lutz checks the active party, including equipped items
// (equipment check at $CF38, NeiEquipmentArray). The four dungeons can be visited in any order.
const NEI: readonly [string, number, number][] = [
  ["Menobe", 0x27, 0x28],
  ["Guaron", 0x3d, 0x3e],
  ["Ikuto", 0x6d, 0x7a],
  ["Naval", 0x54, 0x55],
];

// Route order from fantasyanime.com/phantasystar2/walkthrough, Gaira through Noah.
function lateGoal(ram: Uint8Array): string | undefined {
  const map = u16(ram, 0xc640);
  if (map === 0x63 || map === 0x64) {
    // SkipDarumTeimEvent tests $C745 before spawning the trap chest on Noah.
    if (ram[0xc747]) return "Continue past Mother Brain to the Earthmen beyond her.";
    if (ram[0xc745]) return "Go north past the chest site, then east and upstairs. Face Mother Brain and refuse to turn back.";
    return "Climb through Noah and open the chest blocking the way north. Defeat Dark Force.";
  }
  if (map === 0x41 || map === 0x42) {
    return ram[0xc73e]
      ? "Follow the passage south and east, then turn north and check Gaira's control panel."
      : "Cross Gaira's damage zones going north, then head east and south to reach the control panel.";
  }

  // Both mansion chests start closed off (flags 1). Lutz clears each flag to
  // make its chest appear. Opening it sets the flag again (ROM $CF0A and $CF58).
  if (hasItem(ram, 0x6c)) return "Equip the Nei Sword on Rolf and ask Lutz to send you to Noah.";
  if (ram[0xc744] && !ram[0xc78f]) return "Take the Nei Sword from the chest upstairs in Esper Mansion.";
  if (ram[0xc744]) return "Bring the Nei Sword back to Lutz.";
  if (hasItem(ram, 0x0d)) {
    const missing = NEI.filter(([, a, b]) => !hasItem(ram, a) || !hasItem(ram, b)).map(([name]) => name);
    if (missing.length) return `Carry both Nei pieces from each dungeon. Still needed: ${missing.join(", ")}.`;
    return "Bring all eight Nei pieces to Lutz in Esper Mansion.";
  }
  if (ram[0xc743] && !ram[0xc78e]) return "Open the chest upstairs in Esper Mansion for the Aeroprism.";
  if (ram[0xc743] >= 2) return "Bring the Aeroprism along to reveal the four dungeons on Dezolis.";
  if (map === 0x10 || map === 0x11) return "Go downstairs in Esper Mansion and speak to Lutz.";
  if (map >= 0x14 && map <= 0x16) return "Cross the Crevice by the northern route to Esper Mansion. Keep Rolf alive.";
  if (ram[AUKBA_SEEN] === 0x0a || map === 0x0a) return "Go southwest from Aukba through the Crevice to Esper Mansion.";
  if (u16(ram, PLANET) === 1 || (map >= 1 && map <= 3) || map === 0x0b || map === 0x0c) return "Travel from Skure to Aukba on Dezolis.";
  if (ram[0xc73f]) return "Take the spaceship on the roof of Paseo's Central Tower to Skure on Dezolis.";
  // The check at $81E6 reads both bytes of every dam before starting the Army Eye fight.
  if (DAMS.every(([at]) => u16(ram, at - 1) === 0x0101)) return "Survive the Army Eyes until they capture the party and take you to Gaira.";
  return undefined;
}

/** The goal line for this work RAM, or undefined where the story bytes cannot tell it. */
export function goalOf(ram: Uint8Array): string | undefined {
  const late = lateGoal(ram);
  if (late) return late;
  if (ram[MUSIK_PLAYED]) {
    const shut = DAMS.filter(([at]) => !(ram[at] & 1)).map(([, name]) => name);
    return shut.length ? `Open the dams: put each card in its dam's console (${shut.join(", ")} still shut).` : undefined;
  }
  if (ram[DAM_MISSION])
    return "Learn Musik from Ustvestia, outside Oputa, and play it in the Dam Control Tower across the river from Piata to free the dam cards.";
  if (ram[CLIMATROL_DONE]) return "Go back to the Commander in Paseo's Central Tower.";
  // ItemAction_MruraGum loads UnderwaterPassage, then ClimatrolGroundF through F7.
  const map = u16(ram, 0xc640);
  if (map === 0x13) return "Follow the underwater passage into Climatrol.";
  if (map >= 0x36 && map <= 0x3d) return "Climb to the top of Climatrol and confront Neifirst.";
  if (ram[SCOOTER]) {
    if (hasItem(ram, ITEM.gum)) return "Chew the Maruera Gum at the discoloured water south of Uzo and go down into Climatrol.";
    if (hasItem(ram, ITEM.leaf)) return "Take the Maruera Leaf to the inventor in Kueri.";
    return "The inventor in Kueri wants a Maruera Leaf from the tree on Uzo island, east of Piata.";
  }
  if (ram[BRIDGE_OPEN] & 1) return "Cross to Zema; the Jet Scooter is at Roron, the dump south-east of Zema.";
  if (hasItem(ram, ITEM.keyTube)) return "Put the Key Tube in the bridge south of the Biosystems Lab and cross to Zema.";
  if (hasItem(ram, ITEM.recorder)) return "Take the Recorder to the Commander in Paseo's Central Tower.";
  if (ram[DARUM_DONE]) return "Get the Recorder from the basement of the Biosystems Lab, just south of Oputa (Dynamite opens its door).";
  if (hasItem(ram, ITEM.teim)) return "Take Teim to her father Darum at the North Bridge.";
  if (hasItem(ram, ITEM.letter))
    return "Free Darum's daughter Teim from Nido Tower, past the bridge south of Shure (Dynamite opens its door).";
  if (ram[ARIMA_SEEN]) return "Search Shure, the thieves' tower north-east of Arima.";
  return "Go to Arima, the town the thieves raided.";
}
