// Menu structure: jon13doe/SEGA_ps2_disasm, Win_MapTechList, Win_MapTechList2,
// Win_BattleTechList and CommandAction_Technique. Descriptions in our words from
// https://www.neoseeker.com/phantasy-star-ii/faqs/3084634-tech.html and
// https://www.pscave.com/pspages/psii/psiispells.html . The cartridge decides the price.
import { u16, u32 } from "../shared/bytes.ts";
import { PARTY_IDS, RECORDS, RECORD_BYTES } from "./panels.ts";
import type { MemberView } from "../phantasy-star-4/panels.ts";

const effects = [
  "",
  "Fire against one enemy.",
  "Stronger fire against one enemy.",
  "Strongest fire against one enemy.",
  "Wind against one enemy group.",
  "Stronger wind against one group.",
  "Strongest wind against one group.",
  "Gravity against all enemies.",
  "Stronger gravity against all enemies.",
  "Strongest gravity against all enemies.",
  "Light against one enemy.",
  "Stronger light against one enemy.",
  "Strongest light against one enemy.",
  "Raises the caster's attack power.",
  "Drains health from one enemy.",
  "Corrodes one group of robots.",
  "May destroy one robot.",
  "Blocks special attacks by one robot.",
  "Damages one robot.",
  "Heavy damage to one robot.",
  "Strongest attack on one robot.",
  "Damages all robots.",
  "Heavy damage to all robots.",
  "Strongest attack on all robots.",
  "Ages one bio-monster, causing damage.",
  "Ages all bio-monsters, causing damage.",
  "May kill one bio-monster.",
  "May kill a group of bio-monsters.",
  "Stops one bio-monster using special attacks.",
  "Disrupts one bio-monster's attacks.",
  "May paralyse one bio-monster.",
  "May frighten bio-monsters into fleeing.",
  "Disrupts attacks by a group of robots.",
  "May paralyse one robot.",
  "Raises one ally's defence.",
  "Raises the whole party's defence.",
  "Shields the party from enemy techniques.",
  "Raises one ally's agility.",
  "Raises the whole party's agility.",
  "Heals one ally by up to 20 HP.",
  "Heals one ally by up to 60 HP.",
  "Fully heals one ally.",
  "Heals up to 20 HP per ally.",
  "Heals up to 60 HP per ally.",
  "Fully heals the party.",
  "The caster dies to fully heal one ally.",
  "The caster dies to fully heal the party.",
  "Cures poison in one ally.",
  "Revives one fallen ally.",
  "Returns the party to town.",
  "Takes the party out of a dungeon.",
  "Plays music.",
  "Uses your companions' HP to attack all enemies.",
];

export function techniqueView(ram: Uint8Array, rom: Uint8Array | null, party: MemberView[]) {
  // The selection byte for the spell itself is updated only on confirmation.
  // While browsing, use the same paged list and red cursor as the game.
  const window = u16(ram, 0xde54);
  const battle = window === 0x66;
  if (
    !rom ||
    (!battle && window !== 0x12 && window !== 0x13) ||
    u16(ram, 0xde56) !== 2 ||
    u16(ram, 0xde10) !== 0 ||
    ram[0xf600] !== (battle ? 0x14 : 0x0c)
  )
    return null;
  const caster = u16(ram, 0xde60);
  const member = party.find((_, i) => u16(ram, PARTY_IDS + i * 2) === caster);
  if (!member || caster >= 8) return null;
  const row = ram[0xde50];
  const offset = battle ? u16(ram, 0xdeec) : window === 0x13 ? 8 : 0;
  const paged = offset !== 0 || ram[0xde51] === (battle ? 4 : 8);
  if (row > ram[0xde51] || (paged && row === 0)) return null;
  const index = offset + row - Number(paged);
  const count = ram[RECORDS + caster * RECORD_BYTES + (battle ? 0x25 : 0x26)] & 31;
  if (index < 0 || index >= count || index >= 16) return null;
  const id = ram[0xc800 + 32 * caster + (battle ? 16 : 0) + index] & 63;
  if (!effects[id]) return null;
  // $FF1C loads the table after masking and scaling the technique number.
  if (u16(rom, 0xff22) !== 0x47f9) return null;
  const entry = u32(rom, 0xff24) + id * 8;
  if (entry + 8 > rom.length) return null;
  let name = "";
  for (const code of rom.subarray(entry, entry + 5)) {
    if (code < 11 || code > 36) break;
    name += String.fromCharCode(54 + code);
  }
  const cost = rom[entry + 5];
  if (!name || !cost) return null;
  const sacrifice = id === 45 || id === 46;
  const healing = id >= 39 && id <= 44;
  const targets =
    healing || id === 47 || id === 48
      ? party.map((m) => {
          const missing = m.hpMax - m.hp;
          let result = "";
          if (id === 48) result = m.down ? "Revive" : "Alive";
          else if (m.down) result = "Fallen";
          else if (id === 47) result = m.poisoned ? "Cure poison" : "No poison";
          else if (!missing) result = "Full";
          else result = "+" + Math.min(missing, rom[entry + 7] === 255 ? missing : rom[entry + 7]) + " HP";
          return { name: m.name, hp: m.hp, max: m.hpMax, result };
        })
      : [];
  return {
    caster: member.name,
    name,
    cost,
    tp: member.tp,
    casts: Math.min(sacrifice ? 1 : Infinity, Math.floor(member.tp / cost)),
    effect: effects[id],
    danger: sacrifice || id === 52,
    targets,
  };
}
export type TechniqueView = NonNullable<ReturnType<typeof techniqueView>>;
