// Full hashes separate verified cartridges from compatible releases. The region
// follows the tested program even when a changed header claims other hardware.
import type { ConsoleRegion, GameIdentity } from "../../machine/src/game.ts";
import { headerSaveMemory } from "../../machine/src/cartridge.ts";
import { coreFingerprint, identifyCartridge, type CartridgeFacts } from "../identify.ts";
export const ROM_SIZE = 0x200000;
export const SHA1_US = "BF2E8D122F4670865BEDBC305EF991EE5F52D647";
export const SHA1_EU = "110A61671B83FE17FBA768AB85B535CA1CC6D7EA";
const versions: [string, ConsoleRegion, string][] = [
  ["US", "overseas", "76C7180FF5D95C105E86B0964E040C0F85668DD1"],
  ["Europe", "europe", "F077E39CDF20AAD0B00036C9FFCA705BF1E4E5F9"],
  ["France", "europe", "EE62E7F80994C2310346B5604E4E0DBE70DF562F"],
  ["Germany", "europe", "842C8E0DB6DFA8D37C8D6D7AD88533643B6B0649"],
  ["Japan", "japan", "80412ABE2A2AF610C14B06DADCCFB0B3DE1D7B61"],
  ["Korea", "japan", "54EB93DB0B86AA8ADA2AA00E1D852EE01EC9442E"],
  ["Spanish", "europe", "134BC0883CBF3B7E307EADBFBA9FF94B754C9D85"],
  ["US region patch", "overseas", "9EE62290E9E6F6C45C68AE0A38771FB2E711A657"],
  ["Portuguese translation", "overseas", "E8337878F10DC3ED0179B8C95CCA8EEB441D6548"],
  ["Portuguese revision", "overseas", "D30B28DF52D78BF883E6CAFE3985430D83976269"],
  ["Japanese region patch", "japan", "E6485164E582C611EC9EC46689A1A16B76B7B363"],
  ["European region patch", "europe", "A403199E896839C779A9402CD27501A828DC3CA5"],
  ["Italian translation", "europe", "7EA2EB19F242B92A18E1D2E7DD4091178E98E7BA"],
  ["French region patch", "europe", "7525C17DC1894DB314AE15694285EE101202774D"],
  ["French translation", "europe", "31FF0D87100EDA0B961F4D2499D27CFF29051B4B"],
];
export const FACTS: CartridgeFacts = {
  title: "Crusader of Centy / Soleil",
  productCodes: ["T-144026", "MK-01182", "G-005536"],
  romSize: ROM_SIZE,
  verified: {
    BF2E8D122F4670865BEDBC305EF991EE5F52D647: { version: "US", crc32: "41858F6F" },
    "110A61671B83FE17FBA768AB85B535CA1CC6D7EA": { version: "Europe", crc32: "A30EBDB1" },
    "7890074018F165EEB1281D81039FB07CCDE7D197": { version: "France", crc32: "08DC1EAD" },
    "65C8B7AB94B05812D009B4BEBDA3C49891A6BFBE": { version: "Germany", crc32: "332B9ECD" },
    E0DF9F3CB64BEB3EA921653ECCDD45ACA6ABC0AA: { version: "Japan", crc32: "6A3F5AE2" },
    "40265AAE1B43F004434194038D32CA6B4841707D": { version: "Korea", crc32: "77B5B10B" },
  },
  builds: versions.map(([name, , core]) => ({ name, core, size: ROM_SIZE, layout: "same" })),
};
export function region(rom: Uint8Array): ConsoleRegion | undefined {
  if (rom.length !== ROM_SIZE) return undefined;
  const hash = coreFingerprint(rom.constructor === Uint8Array ? rom : new Uint8Array(rom), ROM_SIZE);
  return versions.find((v) => v[2] === hash)?.[1];
}
export function identify(rom: Uint8Array): GameIdentity {
  // Node Buffers implement slice as a shared view. Never blank their original header.
  const bytes = rom.constructor === Uint8Array ? rom : new Uint8Array(rom);
  const id = identifyCartridge(FACTS, bytes);
  if (id.support === "not-this-game" || id.support === "supported") return id;
  const save = headerSaveMemory(bytes);
  const checked =
    id.support === "known-unverified" &&
    versions.some(([name, , core]) => name === id.version && core === coreFingerprint(bytes, ROM_SIZE));
  if (checked && rom.length === ROM_SIZE && save?.start === 0x200001 && save.end === 0x203fff && save.lane === "odd" && save.battery)
    return { ...id, message: FACTS.title + ", " + id.version + ". Compatible cartridge with wide view." };
  return { ...id, version: null, support: "not-this-game", message: "This copy has not been checked for the wide view." };
}
