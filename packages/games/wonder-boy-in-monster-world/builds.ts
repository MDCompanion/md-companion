// Wonder Boy in Monster World came out in two builds, one for the US and Europe and one for Japan
// (Wonder Boy V: Monster World III). The code is the same but lies at other addresses, and one block
// of the Japanese build's work RAM lies $2E bytes higher. This table says where each has what the
// module uses. The US/Europe addresses are explained where they are used; the Japanese ones were
// found by matching the code instruction by instruction, then checked on the running game.
//
// A build is known by its own code, so a Tweak does not hide it and any other ROM is neither.

import { u16, u32 } from "../shared/bytes.ts";

export interface Build {
  version: "US/Europe" | "Japan";
  /** How much higher the block of work RAM from MOVED_FROM to MOVED_TO lies than in the US/Europe build. */
  moved: number;
  /** The routine that builds a frame's sprite list, and where the main loop's call of it returns. */
  sprites: number;
  spritesDone: number;
  /** Signed chunk-base words, one per map byte. */
  chunkOffsets: number;
  /** The `movea.l` operand that names the directory of names, and that directory's long. */
  names: [operand: number, directory: number];
  /** Whether the names are plain ASCII or the Japanese font's codes. */
  text: "ascii" | "kana";
  prices: number;
  stats: number;
  /** The picture reference of each thing, and the table of tile pages. */
  icons: [references: number, pages: number];
  /** Where the Start menu waits: the first page, a gear list, Item and Magic. */
  menuWaits: [page: number, gear: number, item: number, magic: number];
  /** True when the small form counts every thing worn as its eighth. */
  smallGear: boolean;
  /** For the Tweaks: a hit's subtraction, the coins' table, the boots' rows, the letter delay. */
  hit: number;
  gold: number;
  boots: number;
  letterDelay: number;
  /** The last eight bytes of the ROM's $FF padding. */
  padding: number;
}

export const WESTERN: Build = {
  version: "US/Europe",
  moved: 0,
  sprites: 0x53aa,
  spritesDone: 0x4bf0,
  chunkOffsets: 0x25ca,
  names: [0x1ed8, 0x1cc10],
  text: "ascii",
  prices: 0x1dae,
  stats: 0x77a2,
  icons: [0x13ad0, 0x41000],
  menuWaits: [0x759e, 0x764a, 0x79b8, 0x7694],
  smallGear: true,
  hit: 0xe0a4,
  gold: 0xf226,
  boots: 0x8726,
  letterDelay: 0x1546,
  padding: 0xbfff8,
};

export const JAPANESE: Build = {
  version: "Japan",
  moved: 0x2e,
  sprites: 0x5326,
  spritesDone: 0x4b46,
  chunkOffsets: 0x2576,
  names: [0x1eb0, 0x1c410],
  text: "kana",
  prices: 0x1d86,
  stats: 0x73be,
  icons: [0x13668, 0x3f000],
  menuWaits: [0x71cc, 0x7278, 0x75d4, 0x72c2],
  smallGear: false,
  hit: 0xdc44,
  gold: 0xedc0,
  boots: 0x8342,
  letterDelay: 0x1546,
  padding: 0x9fff8,
};

export const BUILDS: readonly Build[] = [WESTERN, JAPANESE];

/** The block of work RAM that moves, by its US/Europe addresses. */
const MOVED_FROM = 0x8a8c;
const MOVED_TO = 0xa340;
/** The byte below it: the towns with cheaper prices, which the Japanese build does not have. */
const CHEAPER = 0x8a8b;
/** The two layers' chunk-map pointers, which point into the block. */
const MAP_POINTERS = [0x9754 + 0x22, 0x97d4 + 0x22];

function is(rom: Uint8Array, b: Build): boolean {
  return (
    rom.length > b.padding + 7 &&
    // lea ($8AE8).w,a0 opens the sprite routine.
    u16(rom, b.sprites) === 0x41f8 &&
    u16(rom, b.sprites + 2) === 0x8ae8 + b.moved &&
    // move.l 4(pc,d0.w),d0; rts: the price table follows it.
    u16(rom, b.prices - 6) === 0x203b &&
    u16(rom, b.prices - 4) === 0x0004 &&
    u16(rom, b.prices - 2) === 0x4e75 &&
    u32(rom, b.names[0]) === b.names[1]
  );
}

const known = new WeakMap<Uint8Array, Build | null>();

/** The build a ROM is, or null for any other ROM. Looked up once a ROM: the wide view asks for every cell. */
export function buildOf(rom: Uint8Array | null): Build | null {
  if (!rom) return null;
  let build = known.get(rom);
  if (build === undefined) {
    build = BUILDS.find((b) => is(rom, b)) ?? null;
    known.set(rom, build);
  }
  return build;
}

/** How much higher this ROM's block of work RAM lies. */
export const movedBy = (rom: Uint8Array | null): number => buildOf(rom)?.moved ?? 0;

/** Work RAM with everything where the US/Europe build has it, for the panels: a copy in the Japanese build. */
export function westernRam(rom: Uint8Array | null, ram: Uint8Array): Uint8Array {
  const moved = movedBy(rom);
  if (!moved) return ram;
  const out = ram.slice();
  out.copyWithin(MOVED_FROM, MOVED_FROM + moved, MOVED_TO + moved);
  out[CHEAPER] = 0;
  for (const at of MAP_POINTERS) {
    const to = u16(out, at);
    if (to < MOVED_FROM + moved || to >= MOVED_TO + moved) continue;
    out[at] = (to - moved) >> 8;
    out[at + 1] = (to - moved) & 0xff;
  }
  return out;
}

// The Japanese font: codes $80 to $BF are hiragana, $C0 to $FF katakana.
const KANA =
  "　。「」、・をぁぃぅぇぉゃゅょっーあいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわん゛゜" +
  "      ヲァィゥェォャュョッ゛アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン";

/**
 * A name in the Japanese font's codes, or null when it is not one. $FE and $FF put the sound marks
 * on the letter after them.
 */
export function kanaName(rom: Uint8Array, at: number): string | null {
  let out = "";
  let mark = "";
  for (let n = 0; n < 24 && at < rom.length; n++) {
    const code = rom[at++];
    if (code === 0) return out && !mark ? out.normalize("NFC") : null;
    if (code >= 0xfe) {
      mark = code === 0xfe ? "\u3099" : "\u309a";
      continue;
    }
    const letter = code >= 0x80 ? KANA[code - 0x80] : code >= 0x20 && code < 0x5b ? String.fromCharCode(code) : " ";
    if (letter === " " && code !== 0x20) return null;
    out += letter + mark;
    mark = "";
  }
  return null;
}
