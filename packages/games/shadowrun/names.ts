// The names of Shadowrun's districts and of the places behind their ways in, read from the ROM.
// Pure.
//
// Found from the run record (bot/follow.ts): the fixer's run text names a place and a district, and
// the ROM keeps both as plain text behind tables of long pointers.
//   $F1E58  7 longs, one per district, to a phrase ending $FF ("in the" or "on", the name, a full
//           stop). The district's number is the number of the area that is its street
//           ($FFDDC4): 2 the first district; 5, 0, 3, 1 and 4 the five reached by taxi on the
//           opening route.
//   $F1F1A  6 longs, one per district, to a table of longs to place names ending $FF, by the low
//           bits of the way in's kind ($C0 + n, areamap.ts). A place with no name points at a
//           shared stand-in in capitals.
// Checked: the first district's 12 ways in, walked into on the opening route, give the places
// this table names, in the same order.

export const DISTRICT_PHRASES = 0xf1e58;
export const DISTRICTS = 7;
export const PLACE_TABLES = 0xf1f1a;
export const PLACE_DISTRICTS = 6;
/** The most characters a name may have. */
const LONGEST = 48;

function long(rom: Uint8Array, at: number): number {
  return at >= 0 && at + 3 < rom.length ? ((rom[at] << 24) | (rom[at + 1] << 16) | (rom[at + 2] << 8) | rom[at + 3]) >>> 0 : 0xffffffff;
}

/** The text at `at` up to $FF, or "" when it is not plain text. */
function text(rom: Uint8Array, at: number): string {
  if (at >= rom.length) return "";
  let s = "";
  for (let i = at; i < rom.length && i < at + LONGEST; i++) {
    const c = rom[i];
    if (c === 0xff) return s;
    if (c < 0x20 || c > 0x7e) return "";
    s += String.fromCharCode(c);
  }
  return "";
}

/** The district whose street is `area`, as the game names it ("Redmond Barrens"); "" for any other area. */
export function districtName(rom: Uint8Array, area: number): string {
  if (area < 0 || area >= DISTRICTS) return "";
  const phrase = text(rom, long(rom, DISTRICT_PHRASES + area * 4));
  return phrase
    .replace(/^(in the|in|on) /, "")
    .replace(/\.$/, "")
    .trim();
}

/** The place behind way in `n` ($C0 + n) of a district ("Stoker's Coffin Motel"); "" when the game gives it none. */
export function placeName(rom: Uint8Array, district: number, n: number): string {
  if (district < 0 || district >= PLACE_DISTRICTS || n < 0 || n > 0x1e) return "";
  const table = long(rom, PLACE_TABLES + district * 4);
  if (table >= rom.length) return "";
  const name = text(rom, long(rom, table + n * 4));
  // The stand-in for a place with no name is in capitals.
  if (!/[a-z]/.test(name)) return "";
  return name.replace(/^(see the|see|the) /, "").trim();
}
