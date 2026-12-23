// The catalogue: one line of data for each game. It is the whole of a game with no module of its
// own, and the base that a module builds on (`{ ...line, wideView }`): the same id, so the same
// saves and settings, title, identification, save memory and pad.
//
// Every export of this file is a game module (index.ts lists them all by their export names, and
// the page loads one by its name), so nothing else may be exported here. Facts only: product name,
// product code, size, the SHA-1 of the files checked (a Steam collection "Steam", and verified
// dumps "dump"), save memory and pad as the header or a test run gave them, and what the machine
// lacks.
// Product names only: nothing here describes a game's content.

import { catalogued } from "./catalogue.ts";
import type { SaveMemory } from "../../machine/src/cartridge.ts";

/** 8 KB on the odd bytes at $200001, kept by a battery: the usual Genesis save memory. */
const ODD_8K: SaveMemory = { start: 0x200001, end: 0x203fff, lane: "odd", battery: true };

export const aerobizSupersonic = catalogued({
  id: "aerobiz-supersonic",
  title: "Aerobiz Supersonic",
  // Known by the verified file only: the other copies around carry the same serial with altered bytes.
  codes: [],
  size: 0x100000,
  files: { F29B148C052F50A89E3B877CE027A0D5AAA387D1: "US (dump)" },
  save: "ram",
  runs: "runs",
});
export const aladdin = catalogued({
  id: "aladdin",
  title: "Aladdin",
  codes: ["MK-1058"],
  size: 0x200000,
  files: { D21C085B8429EDC2C5092CD74EF3C36D01BF987F: "US (dump)" },
  save: "none",
  runs: "runs",
});
export const alexKidd = catalogued({
  id: "alex-kidd-enchanted-castle",
  title: "Alex Kidd in the Enchanted Castle",
  codes: ["00054004"],
  size: 0x40000,
  files: { BBB204C1EB5CA1B6D180C32722955B2C39D2C17B: "US (Steam)" },
  save: "none",
  runs: "runs",
});
export const alien3 = catalogued({
  id: "alien-3",
  title: "Alien 3",
  // Only revision 01 has been checked against the map and object readers.
  codes: [],
  size: 0x80000,
  files: { "26959752D0683298146C2A89599FA598D009651B": "US/Europe revision 01 (dump)" },
  save: "none",
  runs: "runs",
});
export const alienSoldier = catalogued({
  id: "alien-soldier",
  title: "Alien Soldier",
  codes: ["MK-01186"],
  size: 0x200000,
  files: { FA141778BD6540775194D77318F27D2A934E1AC1: "Europe (Steam)" },
  regions: { FA141778BD6540775194D77318F27D2A934E1AC1: "europe" },
  save: "none",
  runs: "runs",
});
export const alienStorm = catalogued({
  id: "alien-storm",
  title: "Alien Storm",
  codes: ["00001121"],
  size: 0x80000,
  files: { "391300D5359A27A51AA417A5F6796E180B482E99": "US (Steam)" },
  save: "none",
  runs: "runs",
});
export const anotherWorld = catalogued({
  id: "another-world",
  title: "Another World",
  codes: ["T-70106"],
  size: 0x100000,
  files: { "9D98D6817B3E3651837BB2692F7A2A60A608C055": "Europe (dump)" },
  save: "none",
  runs: "runs",
});
export const asterixAndTheGreatRescue = catalogued({
  id: "asterix-and-the-great-rescue",
  title: "Asterix and the Great Rescue",
  codes: ["MK-1532", "MK 1532"],
  size: 0x200000,
  files: {
    "6D73F37FA31DBCC6A8E9E1590F552E084346088C": "US (dump)",
    E6353362BA261F1F8EFB31E624250E74E1CA0DA1: "Europe (dump)",
  },
  regions: {
    E6353362BA261F1F8EFB31E624250E74E1CA0DA1: "europe",
  },
  save: "none",
  runs: "runs",
});
export const theLostVikings = catalogued({
  id: "the-lost-vikings",
  title: "The Lost Vikings",
  codes: ["T-125016", "T-70226"],
  size: 0x100000,
  files: {
    F00464C111B57C8B23698760CBD377C3C8CFE712: "US (dump)",
    C977A21D287187C3931202B3501063D71FCAF714: "Europe (dump)",
  },
  regions: {
    C977A21D287187C3931202B3501063D71FCAF714: "europe",
  },
  save: "none",
  runs: "runs",
});
export const bartVsTheSpaceMutants = catalogued({
  id: "bart-vs-the-space-mutants",
  title: "The Simpsons: Bart vs. the Space Mutants",
  codes: ["T-081026"],
  size: 0x80000,
  files: { "2D42143C83EC3B4167860520EE0A9030EF563333": "US/Europe revision 01 (dump)" },
  save: "none",
  runs: "runs",
});
export const battletech = catalogued({
  id: "battletech",
  title: "BattleTech",
  codes: ["T-22066"],
  size: 0x200000,
  files: { EE22AE12053928B652F9B9F513499181B01C8429: "US (dump)" },
  save: "none",
  runs: "runs",
});
export const beyondOasis = catalogued({
  id: "beyond-oasis",
  title: "Beyond Oasis",
  codes: ["MK-1354", "G-5543"],
  size: 0x300000,
  sixButton: true,
  save: "ram",
  runs: "runs",
  files: {
    "2944910C07C02EACE98C17D78D07BEF7859D386A": "US (Steam, dump)",
    "178EF742DAD227D4128FA81DDDB116BAD0CABE1D": "Europe (Steam)",
    "677E1FBF2F6F90DD5A016F3BD5F305547249205A": "France (Steam)",
    A82FFB7C4BF4B0F89F42A9CDC6600BC5BAC1C854: "Germany (Steam)",
    "0FCC02355176E1C96043F4D827A3FF88D2D272DF": "Spain (Steam)",
    "54296F5CF1917C568BB29B0086641C282B8884BD": "Japan (Steam)",
  },
  regions: {
    "178EF742DAD227D4128FA81DDDB116BAD0CABE1D": "europe",
    "677E1FBF2F6F90DD5A016F3BD5F305547249205A": "europe",
    A82FFB7C4BF4B0F89F42A9CDC6600BC5BAC1C854: "europe",
    "0FCC02355176E1C96043F4D827A3FF88D2D272DF": "europe",
    "54296F5CF1917C568BB29B0086641C282B8884BD": "japan",
  },
});
export const buckRogers = catalogued({
  id: "buck-rogers",
  title: "Buck Rogers: Countdown to Doomsday",
  codes: ["T-50286"],
  size: 0x100000,
  files: { "89C39F00745F2A8798FE985AD8CE28411B977F9E": "US/Europe (dump)" },
  save: "ram",
  undeclaredSave: ODD_8K,
  runs: "runs",
});
export const castleOfIllusion = catalogued({
  id: "castle-of-illusion",
  title: "Castle of Illusion Starring Mickey Mouse",
  codes: ["00001015", "00004042"],
  size: 0x80000,
  files: {
    "4AC3687634A5ACC55AC7F156C6DE9749158713E4": "US/Europe (dump)",
    "0679162757F375751A677FD05195C9248ABC84F0": "Japan (dump)",
  },
  regions: {
    "0679162757F375751A677FD05195C9248ABC84F0": "japan",
  },
  save: "none",
  runs: "runs",
});
export const castlevaniaBloodlines = catalogued({
  id: "castlevania-bloodlines",
  title: "Castlevania: Bloodlines",
  codes: ["T-95076"],
  size: 0x100000,
  files: { "4809CF80CED70E77BC7479BB652A9D9FE22CE7E6": "US (dump)" },
  save: "none",
  runs: "runs",
});
export const columns = catalogued({
  id: "columns",
  title: "Columns",
  codes: ["00054035"],
  size: 0x20000,
  files: { "17AE2595E4D3FB705C9F8F66D5938DECA3F95C4E": "World (Steam)" },
  save: "none",
  runs: "runs",
});
export const crackDown = catalogued({
  id: "crack-down",
  title: "Crack Down",
  codes: ["T-47046"],
  size: 0x80000,
  files: { "949CD961A99E9C35388CF6A4DB5E866102ED27A2": "US (Steam)" },
  save: "none",
  runs: "runs",
});
export const ddWarriors = catalogued({
  id: "dd-warriors-eternal-sun",
  title: "Dungeons & Dragons: Warriors of the Eternal Sun",
  codes: ["MK-1304"],
  size: 0x100000,
  files: { "9135F7FDA03EF7DA92DFADE9C0DF75808214F693": "US/Europe (dump)" },
  save: "ram",
  runs: "runs",
});
export const desertStrike = catalogued({
  id: "desert-strike",
  title: "Desert Strike: Return to the Gulf",
  codes: ["T-50326"],
  size: 0x100000,
  files: { D7E7D8C358EB845B84FB08F904CC0B95D0A4053D: "US/Europe (dump)" },
  save: "none",
  runs: "runs",
});
export const drRobotnik = catalogued({
  id: "dr-robotniks-mean-bean-machine",
  title: "Dr. Robotnik's Mean Bean Machine",
  codes: ["MK-1706"],
  size: 0x100000,
  files: { AA6B60103FA92BC95FCC824BF1675E411627C8D3: "US (Steam)" },
  save: "none",
  runs: "runs",
});
export const dune = catalogued({
  id: "dune",
  title: "Dune: The Battle for Arrakis",
  codes: ["T-70246"],
  size: 0x100000,
  files: { "0F7C1C130CB39ABC97F57545933E1EF6C481783D": "US (dump)" },
  save: "none",
  runs: "runs",
});
export const ecco = catalogued({
  id: "ecco-the-dolphin",
  title: "Ecco the Dolphin",
  codes: ["MK-1042"],
  size: 0x100000,
  files: { "2CAD130F3118C189D39FD1D46C5C31A5060CE894": "US/Europe (dump)" },
  save: "none",
  runs: "runs",
});
// The module in ecco-tides-of-time/ is this line plus a wide view, under the same id.
export const ecco2 = catalogued({
  id: "ecco-tides-of-time",
  title: "Ecco: The Tides of Time",
  codes: ["MK-1553"],
  size: 0x200000,
  files: { "82EC466A81B95942AD849C5E2F88781BEF28ACC8": "US (Steam)" },
  save: "none",
  runs: "runs",
});
export const fantasticDizzy = catalogued({
  id: "fantastic-dizzy",
  title: "Fantastic Dizzy",
  codes: [],
  size: 0x80000,
  files: {
    DDDA3664E0E7E2999815CCE50E3C02170A8FEC52: "US/Europe (dump a1)",
    B320174D3B43F30B477818A27B4DA30462A52003: "US/Europe (dump c)",
  },
  save: "none",
  runs: "runs",
});
export const gods = catalogued({
  id: "gods",
  title: "Gods",
  codes: ["T87016"],
  size: 0x100000,
  files: { BFC84BEBA074C7DC58B0B4FCAC73FFFCF0C6B585: "US (dump)" },
  save: "none",
  runs: "runs",
});
export const goldenAxe = catalogued({
  id: "golden-axe",
  title: "Golden Axe",
  codes: ["00054018"],
  size: 0x80000,
  files: {
    "564E51F6B7FE5281F281D5FCB66767AB83ECF7B9": "World (Rev 00)",
    "2CE17105CA916FBBE3AC9AE3A2086E66B07996DD": "World (Rev 01)",
  },
  save: "none",
  runs: "runs",
});
export const goldenAxe2 = catalogued({
  id: "golden-axe-2",
  title: "Golden Axe II",
  codes: ["00001122"],
  size: 0x80000,
  files: {
    "31F12A21AF018CDF88B3F2170AF5389B84FBA7E7": "World (dump)",
  },
  save: "none",
  runs: "runs",
});
export const goldenAxe3 = catalogued({
  id: "golden-axe-3",
  title: "Golden Axe III",
  codes: ["00004093"],
  size: 0x100000,
  files: {
    CD9ECC1DF4E01D69AF9BEBCF45BBD944F1B17F9F: "Japan (dump)",
  },
  regions: {
    CD9ECC1DF4E01D69AF9BEBCF45BBD944F1B17F9F: "japan",
  },
  save: "none",
  runs: "runs",
});
export const gunstarHeroes = catalogued({
  id: "gunstar-heroes",
  title: "Gunstar Heroes",
  codes: ["MK-01077"],
  size: 0x100000,
  files: { "7721E302555F16E3242AD4A47ED87A1DE1882122": "US (Steam)" },
  save: "none",
  runs: "runs",
});
export const herzogZwei = catalogued({
  id: "herzog-zwei",
  title: "Herzog Zwei",
  // Known by the verified file only: altered copies around carry the same serial.
  codes: [],
  size: 0x80000,
  files: { "8F7262102C2B2334F0BC88EE6FD6B08797919176": "US/Europe (dump)" },
  save: "none",
  runs: "runs",
});
export const jungleStrike = catalogued({
  id: "jungle-strike",
  title: "Jungle Strike",
  codes: ["T-50576"],
  size: 0x200000,
  files: { "7A7568E39341B1BB218280EE05C2B37C273317B5": "US/Europe (dump)" },
  save: "none",
  runs: "runs",
});
// The module in kid-chameleon/ is this line plus a wide view, under the same id.
export const kidChameleon = catalogued({
  id: "kid-chameleon",
  title: "Kid Chameleon",
  codes: ["MK-1010"],
  size: 0x100000,
  files: { "28B904000B2863B6760531807760B571F1A5FC1D": "US/Europe (Steam)" },
  save: "none",
  runs: "runs",
});
// The module in landstalker/ is this line plus a wide view, under the same id.
export const landstalker = catalogued({
  id: "landstalker",
  title: "Landstalker",
  codes: ["MK-1353"],
  size: 0x200000,
  files: { "24345E29427B000B90DF778965DD8834300A9DDE": "US (Steam, dump)" },
  save: "ram",
  runs: "runs",
});
export const mightAndMagic = catalogued({
  id: "might-and-magic-2",
  title: "Might and Magic: Gates to Another World",
  codes: ["T-50166"],
  size: 0xc0000,
  files: { "52E7ADE244D48BC282DB003D87C408E96DCB3D85": "US/Europe revision 01 (dump)" },
  save: "ram",
  undeclaredSave: ODD_8K,
  runs: "runs",
});
export const monsterLair = catalogued({
  id: "wonder-boy-3-monster-lair",
  title: "Wonder Boy III: Monster Lair",
  codes: ["G-4025"],
  size: 0x80000,
  files: { "1FD3F77A2223EBEDA547B81E49F3DFC9D0197439": "World (Steam)" },
  save: "none",
  runs: "runs",
});
export const monsterWorld = catalogued({
  id: "wonder-boy-in-monster-world",
  title: "Wonder Boy in Monster World",
  codes: ["G-4060"],
  size: 0xc0000,
  files: {
    "87A968F773C7E807E647C0737132457B06B78276": "US/Europe (Steam, dump)",
    "1582F159E1969FF0541319A9BD7E6F7A53505D01": "Japan (Steam)",
  },
  save: "eeprom",
  eeprom: "sega",
  runs: "runs",
});
export const princeOfPersia = catalogued({
  id: "prince-of-persia",
  title: "Prince of Persia",
  codes: ["T-048286"],
  size: 0x100000,
  files: { "30080C7A8617BA3AAF67587970F32CD846234611": "US (dump)" },
  save: "none",
  runs: "runs",
});
export const quackShot = catalogued({
  id: "quackshot",
  title: "QuackShot Starring Donald Duck",
  codes: ["00004054"],
  size: 0x80000,
  files: { "3ACACAC6C20D9B5F9DDEACB82B82B3039C4E2485": "World (dump)" },
  save: "none",
  runs: "runs",
});
export const ringsOfPower = catalogued({
  id: "rings-of-power",
  title: "Rings of Power",
  codes: ["T-50176"],
  size: 0x100000,
  files: { "84851CE4527761B8D74CE581C19E15D0DD17F368": "US/Europe (dump)" },
  save: "eeprom",
  eeprom: "ea",
  runs: "runs",
});
export const ristar = catalogued({
  id: "ristar",
  title: "Ristar",
  codes: ["MK-1555"],
  size: 0x200000,
  files: { "1D15FF596DD4F3B2C1212A2E0C6E2B72F62C001E": "US/Europe (Steam)" },
  save: "none",
  runs: "runs",
});
export const revengeOfShinobi = catalogued({
  id: "revenge-of-shinobi",
  title: "The Revenge of Shinobi",
  codes: ["00001105"],
  size: 0x80000,
  files: { B1044E3B782351E69EBA0ABC94A3F08C379C27BC: "World (Steam)" },
  save: "none",
  runs: "runs",
});
export const roloToTheRescue = catalogued({
  id: "rolo-to-the-rescue",
  title: "Rolo to the Rescue",
  codes: ["T-50526"],
  size: 0x80000,
  files: { "8F27907DF777124311B7415CD52775641276CF0D": "US/Europe (dump)" },
  save: "none",
  runs: "runs",
});
export const shadowrun = catalogued({
  id: "shadowrun",
  title: "Shadowrun",
  codes: ["MK-1352"],
  size: 0x200000,
  files: { A06A281D39E845BFF446A541B2FF48E1D93143C2: "US (dump)" },
  save: "ram",
  runs: "runs",
});
export const shiningDarkness = catalogued({
  id: "shining-in-the-darkness",
  title: "Shining in the Darkness",
  codes: ["MK-1310"],
  size: 0x100000,
  files: { "4E10C90199D6EDD2030A4BA1C42C7C166BF309EC": "US/Europe (Steam, dump)" },
  save: "ram",
  runs: "runs",
});
export const shiningForce = catalogued({
  id: "shining-force",
  title: "Shining Force",
  // Known by the verified file only: the panels read addresses checked on that file.
  codes: [],
  size: 0x180000,
  files: { "7CBB3ED31C982750D70A273B9561A9E1B2C04EEA": "US (Steam, dump)" },
  save: "ram",
  runs: "runs",
});
export const shiningForce2 = catalogued({
  id: "shining-force-2",
  title: "Shining Force II",
  codes: ["MK-1315"],
  size: 0x200000,
  files: { "22DEFC2E8E6C1DBB20421B906796538725B3D893": "US (Steam)" },
  save: "ram",
  runs: "runs",
});
export const shinobi3 = catalogued({
  id: "shinobi-3",
  title: "Shinobi III: Return of the Ninja Master",
  codes: ["MK-1136"],
  size: 0x100000,
  files: { "1E07D7998E3048FCFBA4238AE96496460E91B3A5": "US (Steam)" },
  save: "none",
  runs: "runs",
});
export const sonic = catalogued({
  id: "sonic-the-hedgehog",
  title: "Sonic the Hedgehog",
  codes: ["00004049"],
  size: 0x80000,
  files: { "69E102855D4389C3FD1A8F3DC7D193F8EEE5FE5B": "World revision 01 (Steam)" },
  save: "none",
  runs: "runs",
});
export const sonic2 = catalogued({
  id: "sonic-the-hedgehog-2",
  title: "Sonic the Hedgehog 2",
  codes: ["00001051"],
  size: 0x100000,
  files: { "8BCA5DCEF1AF3E00098666FD892DC1C2A76333F9": "World revision 01 (Steam)" },
  save: "none",
  runs: "runs",
});
// Sonic & Knuckles with Sonic 3 locked on, as one 4 MB file: the save memory is Sonic 3's, behind
// the $A130F1 switch, and the header (Sonic & Knuckles') does not declare it.
export const sonic3AndKnuckles = catalogued({
  id: "sonic-3-and-knuckles",
  title: "Sonic 3 & Knuckles",
  codes: ["MK-1563"],
  size: 0x400000,
  files: { B711A909CCE238CA4AF3E517A2EDCA306228EFA5: "World (Steam)" },
  save: "ram",
  undeclaredSave: ODD_8K,
  runs: "runs",
});
export const sonicSpinball = catalogued({
  id: "sonic-spinball",
  title: "Sonic Spinball",
  codes: ["MK-1537"],
  size: 0x100000,
  files: { "24BF6342B98C09775089C9F39CFB2F6FBE7806F7": "US (Steam)" },
  save: "none",
  runs: "runs",
});
export const spaceHarrier2 = catalogued({
  id: "space-harrier-2",
  title: "Space Harrier II",
  codes: ["00004002"],
  size: 0x80000,
  files: { DB4285E4FFB69AA9F1CA68C4103FBFD0843F7B86: "Japan/US (Steam)" },
  save: "none",
  runs: "runs",
});
export const streetsOfRage = catalogued({
  id: "streets-of-rage",
  title: "Streets of Rage",
  codes: ["00001019"],
  size: 0x80000,
  files: {
    "3D74DBC81F3472A5BDE45BF265E636A72A314667": "World revision 00 (dump)",
    "731CDF182FE647E4977477BA4DD2E2B46B9B878A": "World revision 01 (dump)",
  },
  save: "none",
  runs: "runs",
});
export const streetsOfRage2 = catalogued({
  id: "streets-of-rage-2",
  title: "Streets of Rage 2",
  codes: ["MK-1054"],
  size: 0x200000,
  files: {
    "8B656EEC9692D88BBBB84787142AA732B44CE0BE": "US (Steam)",
    A0D3A216278AEF5564DCBED83DF0DD59222812C8: "Japan/Europe (Bare Knuckle II)",
  },
  regions: {
    A0D3A216278AEF5564DCBED83DF0DD59222812C8: "japan",
  },
  save: "none",
  runs: "runs",
});
export const streetsOfRage3 = catalogued({
  id: "streets-of-rage-3",
  title: "Streets of Rage 3",
  codes: ["MK-1539", "G-4116"],
  size: 0x300000,
  files: {
    "40A33DD6F9DAB0AFF26C7525C9B8F342482C7AF6": "US (dump)",
    "5419F5EAF12201A662F03A79298A1B661005F73A": "Europe, Apr 1994 (dump)",
    "8C0BC5B66703EFBDEEF2D6EDE5745AAD89BD8A44": "Europe, May 1994 (dump)",
    B9B2B4A98A9D8F4C49AA1E5395E2279339517FDB: "Japan (Bare Knuckle III)",
  },
  regions: {
    "5419F5EAF12201A662F03A79298A1B661005F73A": "europe",
    "8C0BC5B66703EFBDEEF2D6EDE5745AAD89BD8A44": "europe",
    B9B2B4A98A9D8F4C49AA1E5395E2279339517FDB: "japan",
  },
  sixButton: true,
  save: "none",
  runs: "runs",
});
export const strider = catalogued({
  id: "strider",
  title: "Strider",
  codes: ["00001112"],
  size: 0x100000,
  files: { "26FE42D13A01C8789BBAD722EBAC05B8A829EB37": "US/Europe (dump)" },
  save: "none",
  runs: "runs",
});
// The Steam file is an interleaved SMD file: its SHA-1 here is of the plain image inside it.
export const swordOfVermilion = catalogued({
  id: "sword-of-vermilion",
  title: "Sword of Vermilion",
  codes: ["00005502"],
  size: 0xa0000,
  files: { C18FC75E0C5FA0E98C8664903E978EC4F73EF5D2: "US (Steam, SMD file)" },
  save: "ram",
  runs: "runs",
});
export const tazMania = catalogued({
  id: "taz-mania",
  title: "Taz-Mania",
  codes: ["MK-1032"],
  size: 0x80000,
  files: { "01875BB6484D44A844F3D3E1AE141864664B73B8": "World (dump)" },
  save: "none",
  runs: "runs",
});
export const themePark = catalogued({
  id: "theme-park",
  title: "Theme Park",
  // Modified copies can carry the same serial. Only the verified file gets the park readers.
  codes: [],
  size: 0x200000,
  files: { "03C6504B5D797F10C7C361735D801902E4B00981": "US/Europe (dump)" },
  save: "none",
  runs: "runs",
});
export const thunderForce2 = catalogued({
  id: "thunder-force-2",
  title: "Thunder Force II",
  codes: ["M--8010", "T-18013"],
  size: 0x80000,
  files: {
    B81E7EBC4CEB6C1AE2975D27E0A78BA1E8546B5F: "US (dump)",
    "44B173B74225E5B562CDF3982926A051F05ED98E": "Japan MD (dump)",
  },
  save: "none",
  runs: "runs",
});
export const thunderForce3 = catalogued({
  id: "thunder-force-3",
  title: "Thunder Force III",
  codes: ["T-18033"],
  size: 0x80000,
  files: {
    "9EADEE76EB0509D5A0F16372FC9EAC7A883E5F2D": "Japan/US (dump)",
  },
  save: "none",
  runs: "runs",
});
export const tinyToon = catalogued({
  id: "tiny-toon-busters-hidden-treasure",
  title: "Tiny Toon Adventures: Buster's Hidden Treasure",
  codes: ["T-95036"],
  size: 0x80000,
  files: { "9E63B150CC2EC0EF141E68FFDA862AA8DB604441": "Europe (dump)" },
  regions: { "9E63B150CC2EC0EF141E68FFDA862AA8DB604441": "europe" },
  save: "none",
  runs: "runs",
});
export const toejamAndEarl = catalogued({
  id: "toejam-and-earl",
  title: "ToeJam & Earl",
  // Only US revision 00 has been checked against the level map and player readers.
  codes: [],
  size: 0x100000,
  files: { "7F82D8B57FFF88BDCA5D8AFF85B01E231DC1239A": "US revision 00 (dump)" },
  save: "none",
  runs: "runs",
});
export const worldOfIllusion = catalogued({
  id: "world-of-illusion",
  title: "World of Illusion Starring Mickey Mouse & Donald Duck",
  codes: ["MK-1070", "G-4080"],
  size: 0x100000,
  files: {
    ADB0A2EDEBB6F978C3217075A2F29003A8B025C6: "US (dump)",
    "4B7AA8DE517516EDD9EE5288124F77238FC9BA6B": "Europe (dump)",
    C79935FDEB680A1A2E76DB1AEF2C6897E6EE8E4D: "Japan (dump)",
  },
  regions: {
    "4B7AA8DE517516EDD9EE5288124F77238FC9BA6B": "europe",
    C79935FDEB680A1A2E76DB1AEF2C6897E6EE8E4D: "japan",
  },
  save: "none",
  runs: "runs",
});
export const xMen2 = catalogued({
  id: "x-men-2",
  title: "X-Men 2: Clone Wars",
  // Known by the verified file only (the SHA-1 the public disassembly rebuilds to); other copies with the same serial are altered.
  codes: [],
  size: 0x200000,
  files: { "61409E6CF6065AB67D8952B891D8EDCF47777193": "USA/Europe (dump)" },
  save: "none",
  runs: "runs",
});
export const ys3 = catalogued({
  id: "ys-3",
  title: "Ys III: Wanderers from Ys",
  codes: ["T-49146"],
  size: 0x100000,
  files: { B3331B41A9A5E2C3F4FB3B64C5B005037A3B6FDD: "US (dump)" },
  save: "ram",
  runs: "runs",
});
