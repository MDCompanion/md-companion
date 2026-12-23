// Phantasy Star II: the sprites of map objects the game leaves out because they lie outside the
// console's picture, worked out from the objects themselves. Pure.
//
// How the game makes them (checked in the running game): the objects of a map screen are
// 64-byte records from $FFE400 to $FFEFFF; a record is in use when its first word is not 0. In a
// record: +$04 a long, the object's frame table in the ROM; +$08 the attribute word added to
// every piece's tile word; +$0A and +$0E the object's x and y on the map in pixels; +$24 the
// frame number. The frame table starts with one word per frame, the offset of the frame from
// the table's start; a frame is a count byte and then, per piece, five bytes: y offset (signed),
// size byte, tile word, x offset (signed). Each piece is a sprite at (x + x offset - camera x,
// y + y offset - camera y) on the console's picture. Before every frame the game writes the
// sprites of the objects that touch the picture into its buffer at $FFF800, which the vertical
// interrupt sends to the video chip; it leaves out the others.
//
// Measured while walking in two places of a town: every sprite in the buffer but one parked marker per
// frame is a piece this rule gives, and the rule gives no piece inside the picture that the buffer
// lacks. Before every frame this file lists the pieces the buffer lacks; if the buffer holds a sprite
// the rule does not give, it lists none (the rule does not fit).

export const OBJECTS = 0xe400;
export const OBJECTS_END = 0xf000;
export const OBJECT_BYTES = 64;
export const SPRITE_BUFFER = 0xf800;
const MAX_EXTRA = 128;

const s8 = (v: number) => (v << 24) >> 24;
const s16 = (v: number) => (v << 16) >> 16;

export class ObjectSprites {
  /** Four numbers per sprite: x, y (from the console picture's top-left), size byte, attribute word. */
  readonly entries = new Int16Array(MAX_EXTRA * 4);
  count = 0;
  private readonly rom: Uint8Array;
  private readonly inBuffer = new Set<string>();

  constructor(rom: Uint8Array) {
    this.rom = rom;
  }

  /** Lists the pieces the game left out, for the camera at (cameraX, cameraY). */
  take(ram: Uint8Array, cameraX: number, cameraY: number): void {
    this.count = 0;
    const w = (a: number) => (ram[a] << 8) | ram[a + 1];
    const rom = this.rom;
    const rw = (a: number) => (rom[a] << 8) | rom[a + 1];
    const buffer = this.inBuffer;
    buffer.clear();
    let link = 0;
    let n = 0;
    do {
      const at = SPRITE_BUFFER + link * 8;
      const y = w(at);
      const x = w(at + 6);
      if (y !== 0 || x !== 0) buffer.add(`${y},${ram[at + 2] & 15},${w(at + 4)},${x}`);
      link = ram[at + 3] & 0x7f;
    } while (link && ++n < 80);
    const given = new Set<string>();
    const out = this.entries;
    let count = 0;
    for (let a = OBJECTS; a < OBJECTS_END; a += OBJECT_BYTES) {
      if (w(a) === 0) continue;
      const table = ((w(a + 4) << 16) | w(a + 6)) >>> 0;
      const index = w(a + 0x24);
      if (table === 0 || table + 2 * index + 2 > rom.length) continue;
      const frame = table + rw(table + index * 2);
      if (frame >= rom.length) continue;
      const pieces = rom[frame];
      const ox = w(a + 0x0a) - cameraX;
      const oy = w(a + 0x0e) - cameraY;
      const attr = w(a + 8);
      for (let p = 0; p < pieces && frame + 5 + p * 5 < rom.length; p++) {
        const at = frame + 1 + p * 5;
        const x = ox + s8(rom[at + 4]);
        const y = oy + s8(rom[at]);
        const size = rom[at + 1] & 15;
        const tile = (attr + rw(at + 2)) & 0xffff;
        const key = `${(y + 128) & 0xffff},${size},${tile},${(x + 128) & 0xffff}`;
        given.add(key);
        if (buffer.has(key) || count >= MAX_EXTRA) continue;
        out[count * 4] = s16(x);
        out[count * 4 + 1] = s16(y);
        out[count * 4 + 2] = size;
        out[count * 4 + 3] = s16(tile);
        count++;
      }
    }
    // Every sprite of the game's own (but a parked one, at y 0) must come from the rule.
    for (const key of buffer) if (!given.has(key) && !key.startsWith("0,")) return;
    this.count = count;
  }
}
