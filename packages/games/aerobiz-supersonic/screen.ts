// Aerobiz Supersonic's screen as plain text, from the video chip's memory: no pictures. The game
// draws its words on plane A with two fonts at fixed tile numbers (measured on the running game):
// the small font is one tile a letter, tile = character code + $3E4; the tall font (the bar under
// the maps) is two tiles a letter, the top tile = 2 x character code + $41D and the one below it
// that plus one. Pure.

/** The parts of the video chip this reads (the machine's `vdp`). */
export interface VideoMemory {
  reg: ArrayLike<number>;
  vram: ArrayLike<number>;
  vsram: ArrayLike<number>;
}

const PLANE_CELLS = [32, 64, 32, 128];
const SMALL = 0x3e4;
const TALL = 0x41d;

function printable(c: number): boolean {
  return c >= 0x20 && c < 0x7f;
}

/** The 28 visible rows of plane A, 32 letters each (the game runs at 256 pixels wide), trimmed. */
export function screenLines(v: VideoMemory): string[] {
  const width = PLANE_CELLS[v.reg[16] & 3];
  const height = PLANE_CELLS[(v.reg[16] >> 4) & 3];
  const base = (v.reg[2] & 0x38) << 10;
  const top = Math.floor((v.vsram[0] & 0x3ff) / 8);
  const tile = (x: number, y: number) => {
    const a = base + (((top + y) % height) * width + x) * 2;
    return ((v.vram[a & 0xffff] << 8) | v.vram[(a + 1) & 0xffff]) & 0x7ff;
  };
  const rows: string[][] = Array.from({ length: 28 }, () => Array(32).fill(" "));
  const lower = new Set<number>();
  for (let y = 0; y < 28; y++) {
    for (let x = 0; x < 32; x++) {
      const t = tile(x, y);
      const tall = (t - TALL) / 2;
      // A tall letter: an even tile with its lower half below it. Its lower row stays blank.
      if (y < 27 && Number.isInteger(tall) && printable(tall) && tile(x, y + 1) === t + 1) {
        rows[y][x] = String.fromCharCode(tall);
        lower.add((y + 1) * 32 + x);
        continue;
      }
      if (lower.has(y * 32 + x)) continue;
      if (printable(t - SMALL)) rows[y][x] = String.fromCharCode(t - SMALL);
    }
  }
  return rows.map((r) => r.join("").trimEnd());
}

/** The visible text as one string, rows joined by newlines (blank rows kept). */
export function screenText(v: VideoMemory): string {
  return screenLines(v).join("\n");
}
