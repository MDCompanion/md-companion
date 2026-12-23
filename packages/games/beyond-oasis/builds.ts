// Beyond Oasis (The Story of Thor outside North America) was released in six builds. They keep
// the same work RAM; the code is the same but lies at other addresses, and the four European
// ones draw 240 lines. This table says where each build has what the module uses.
//
// The US addresses come from the public disassembly (github.com/tylerphotos/beyondoasis-disasm).
// The others were found by matching the US routines instruction by instruction, then checked on
// the running game. A build is known by what its
// own code says at those addresses, so a Tweak does not hide it and any other ROM fits none.

import { u16, u32 } from "../shared/bytes.ts";

export interface Build {
  version: string;
  sha1: string;
  /** The button that chooses in the menus and on the name screen. Where it is A, C does the same and
   *  B goes back; where it is B, the other two go back. In play the buttons are the same. */
  confirm: "A" | "B";
  /** Lines the game draws. */
  lines: 224 | 240;
  /** The routine that builds a frame's sprite list. The bars' pieces lie $2A2 after it. */
  sprites: number;
  /** The item names: the `lea` operand that names the table, and the table. */
  names: [operand: number, table: number];
  /** The packed letters, likewise, and the routine that unpacks them. */
  font: [operand: number, packed: number];
  unpack: number;
  /** Palette line 0 as the game sets it in play. */
  palette: number;
  /** The pause menu's weapon loop, its item loop, and where that ends. */
  weaponMenu: number;
  itemMenu: number;
  itemMenuEnd: number;
  /** The health and spirit point recovery routines. */
  recover: number;
  /** The subtraction of a hit from Ali's health. */
  hit: number;
  /** Each spirit's drain: water, fire, shadow, plant. */
  drains: [number, number, number, number];
  /** On the name screen: the return address on the stack, and what A2 holds. */
  nameWait: number;
  nameText: number;
}

const US: Build = {
  version: "US",
  sha1: "2944910C07C02EACE98C17D78D07BEF7859D386A",
  confirm: "B",
  lines: 224,
  sprites: 0xa196,
  names: [0x41a8, 0x5cc16],
  font: [0x194a, 0x16943c],
  unpack: 0x3820,
  palette: 0x474,
  weaponMenu: 0x4416,
  itemMenu: 0x4708,
  itemMenuEnd: 0x494c,
  recover: 0x53a2,
  hit: 0x5884,
  drains: [0x11b80, 0x12582, 0x12f60, 0x138ae],
  nameWait: 0x1432,
  nameText: 0xff6f0a,
};
export const BUILDS: readonly [Build, ...Build[]] = [
  US,
  {
    version: "Europe",
    sha1: "178EF742DAD227D4128FA81DDDB116BAD0CABE1D",
    confirm: "B",
    lines: 240,
    sprites: 0xa3dc,
    names: [0x433c, 0x5cc16],
    font: [0x194a, 0x16943c],
    unpack: 0x39b4,
    palette: 0x474,
    weaponMenu: 0x45aa,
    itemMenu: 0x489c,
    itemMenuEnd: 0x4ae0,
    recover: 0x5536,
    hit: 0x5a18,
    drains: [0x11dc6, 0x127c8, 0x131a6, 0x13af4],
    nameWait: 0x1432,
    nameText: 0xff6f0a,
  },
  {
    version: "France",
    sha1: "677E1FBF2F6F90DD5A016F3BD5F305547249205A",
    confirm: "B",
    lines: 240,
    sprites: 0xa336,
    names: [0x4348, 0x5cc1a],
    font: [0x1944, 0x169994],
    unpack: 0x39c0,
    palette: 0x474,
    weaponMenu: 0x45b6,
    itemMenu: 0x48a8,
    itemMenuEnd: 0x4aec,
    recover: 0x5542,
    hit: 0x5a24,
    drains: [0x11d28, 0x1272a, 0x13108, 0x13a56],
    nameWait: 0x142c,
    nameText: 0xff6e6a,
  },
  {
    version: "Germany",
    sha1: "A82FFB7C4BF4B0F89F42A9CDC6600BC5BAC1C854",
    confirm: "B",
    lines: 240,
    sprites: 0xa322,
    names: [0x4334, 0x5cc18],
    font: [0x1942, 0x1693fe],
    unpack: 0x39ac,
    palette: 0x474,
    weaponMenu: 0x45a2,
    itemMenu: 0x4894,
    itemMenuEnd: 0x4ad8,
    recover: 0x552e,
    hit: 0x5a10,
    drains: [0x11c4c, 0x1264e, 0x1302c, 0x1397a],
    nameWait: 0x142a,
    nameText: 0xff6e0a,
  },
  {
    version: "Spain",
    sha1: "0FCC02355176E1C96043F4D827A3FF88D2D272DF",
    confirm: "B",
    lines: 240,
    sprites: 0xa32a,
    names: [0x433c, 0x5cc16],
    font: [0x194a, 0x169db2],
    unpack: 0x39b4,
    palette: 0x474,
    weaponMenu: 0x45aa,
    itemMenu: 0x489c,
    itemMenuEnd: 0x4ae0,
    recover: 0x5536,
    hit: 0x5a18,
    drains: [0x11d14, 0x12716, 0x130f4, 0x13a42],
    nameWait: 0x1432,
    nameText: 0xff6f0a,
  },
  {
    version: "Japan",
    sha1: "54296F5CF1917C568BB29B0086641C282B8884BD",
    confirm: "A",
    lines: 224,
    sprites: 0xa1c8,
    names: [0x42e2, 0x5cc16],
    font: [0x1938, 0x16cc3c],
    unpack: 0x39c4,
    palette: 0x46a,
    weaponMenu: 0x4550,
    itemMenu: 0x47f0,
    itemMenuEnd: 0x49e8,
    recover: 0x53cc,
    hit: 0x58ae,
    drains: [0x11a96, 0x12498, 0x12e76, 0x137c4],
    nameWait: 0x1420,
    nameText: 0xff6f0a,
  },
];

/** What a build's own code holds where the module relies on it: [address, bytes in it, value]. */
export function signature(b: Build): [at: number, size: 2 | 4, value: number][] {
  return [
    [b.sprites, 4, 0x51f900ff],
    [b.sprites + 4, 2, 0x1651],
    [b.names[0], 4, b.names[1]],
    [b.font[0], 4, b.font[1]],
    // The cursors of the two menus.
    [b.weaponMenu + 0x6c, 4, 0xff0e50],
    [b.itemMenu + 0x48, 4, 0xff0e51],
    // The shifts that make a quarter and a half, and the call that fills a bar.
    [b.recover + 0x06, 2, 0xe448],
    [b.recover + 0x76, 2, 0xe248],
    [b.recover + 0x7a, 2, 0xe248],
    [b.recover + 0xb0, 2, 0x6100],
  ];
}

/** The build a ROM is, or null for any other ROM. */
export function buildOf(rom: Uint8Array | null): Build | null {
  if (!rom) return null;
  return (
    BUILDS.find(
      (b) => rom.length >= b.font[1] && signature(b).every(([at, size, value]) => (size === 4 ? u32(rom, at) : u16(rom, at)) === value),
    ) ?? null
  );
}
