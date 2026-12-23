// Reads the game's own menus out of the running machine: which menu is open, how many entries
// it has, which one is highlighted and where each entry is on the console's screen. Pure: it
// only looks, and never writes to the game. menuinput.ts uses it to let the mouse, a tap and the
// number keys work the game's menus by giving the game the presses a player would.
//
// The game has no menu system: each screen has its own small loop that waits for the
// next frame, calls the one controller routine and moves its own highlight. So a menu is
// recognised by where the game is waiting (the return address of its call of the frame wait,
// which is that loop and no other), its state is read from that loop's own variables, and what is
// read is then checked against what is on the screen (the cursor glyph, the cursor sprite or the
// highlight colour). When any of that does not agree, there is no menu as far as this module is
// concerned: a wrong press is worse than no press.
//
// The wait is found in work RAM alone (`waitingAt`): while the game sits in the frame wait, the frame
// interrupt leaves its return frame just under the wait's own return address, so the place on the
// stack where "a return address into the frame wait" sits right under "an address that follows a
// call of the frame wait" is where the game is waiting. Checked against the processor's own
// registers on the running game in test/menus.test.ts. The menu Start opens in flight is the one
// loop that does not wait for a frame: it reads the controller over and over, so the frame
// interrupt finds it in the loop itself or in one of the two routines the loop calls, and leaves
// that address under the loop's own return address (`pausedAt`).
//
// The addresses are per revision (addresses.ts). `GameMenus` checks the code at each address when
// it is made, so with any other ROM every menu is simply "not recognised".

import { REV01, addressesOf } from "./addresses.ts";
import type { Addresses } from "./addresses.ts";
import { u16 as rom16, u32 as rom32 } from "../shared/bytes.ts";
export { rom16, rom32 };

/** What this module needs of the machine (a Genesis has all of it). */
export interface MenuMachine {
  rom: Uint8Array;
  ram: Uint8Array;
  vdp: { vram: Uint8Array; reg: ArrayLike<number>; vsram: ArrayLike<number> };
}

/** A rectangle on the console's own 320 by 224 picture, in pixels. */
export interface MenuRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * How the highlight moves.
 * "list": up and down by one; `wrap` says whether the ends are joined.
 * "grid": the starport's buttons. Left and right step to the previous and next button that can
 * be chosen, round the ends; up and down move by `cols` buttons and stay put where there is no
 * such button. When `vertical`, up and down do what left and right do, and left and right do nothing.
 */
export type MenuModel = { kind: "list"; wrap: boolean } | { kind: "grid"; cols: number; vertical: boolean; disabled: boolean[] };

export interface GameMenu {
  /** Which of the game's menu loops this is. */
  id: string;
  /** `id` plus whatever tells one menu from another in the same loop: the same key, the same menu. */
  key: string;
  /** The entries that can be pointed at now, top to bottom (for the buttons: in the game's order). */
  entries: MenuRect[];
  /** The highlighted entry. */
  index: number;
  /** `index` counted from the top of the whole list (a list longer than its window scrolls). */
  position: number;
  model: MenuModel;
  /** The button that chooses the highlighted entry, and the one that backs out (null: the menu has none). */
  confirm: string;
  cancel: string | null;
  /**
   * False where the choosing button throws the entry away with no question asked (the cargo
   * lists): there a click or a number key only moves the highlight, and the player presses the
   * button.
   */
  chooses: boolean;
}

// ---------------------------------------------------------------- the game's code and variables
//
// The addresses are in addresses.ts, per revision (`this.a`): the frame wait and the controller
// routine, where each loop waits, and the variables each kind of menu keeps. The menu Start opens
// in flight has three rows; its routine begins at PAUSE_ROUTINE, the loop in it runs from
// PAUSE_LOOP[0] to PAUSE_LOOP[1] and calls the controller routine (returning to PAUSE_AFTER_PAD)
// and the cursor's draw (returning to PAUSE_AFTER_DRAW); the bridge calls the routine, which
// returns to PAUSE_CALLER.

/** Glyph numbers (tile minus the font's first tile): nothing, the side of a box (mirrored for its left side), the list cursor. */
const GLYPH_BLANK = 0;
const GLYPH_BOX_SIDE = 0x27;
const GLYPH_CURSOR = 0x34;

/** The key (GameMenu.key) of the list of crew stations in revision 01: five rows. */
export const CREW_LIST_KEY = crewListKey(REV01);
/** The key of the list of crew stations in the given revision. */
export function crewListKey(a: Addresses): string {
  return `flight.list:${a.rom.CREW_DRAW.toString(16)}:4`;
}

// The starport: buttons, and lists highlighted by colour.
const BUTTON_CELLS = 8; // a button is 8 cells wide and 2 high

/** Every loop's wait: the return address must follow a call of the frame-wait routine. */
const waits = (a: Addresses) => [
  a.rom.LIST_WAIT,
  a.rom.ENCOUNTER_LIST_WAIT,
  a.rom.FLIGHT_IDLE,
  a.rom.TITLE_WAIT,
  a.rom.SURFACE_LIST_WAIT,
  a.rom.SIX_LIST_WAIT,
  a.rom.LONG_LIST_WAIT,
  a.rom.TREAT_WAIT,
  ...a.rom.BUTTON_WAITS,
  a.rom.STARPORT_LIST_WAIT,
  a.rom.TRAIN_WAIT,
  ...a.rom.TRADE_BUY_WAITS,
  ...a.rom.TRADE_SELL_WAITS,
  a.rom.DIRECTORY_WAIT,
];

/** True if the code just before `ret` calls `target` (jsr with a short or long address, or bsr). */
export function calls(rom: Uint8Array, ret: number, target: number): boolean {
  if (ret < 0x206 || ret + 2 > rom.length) return false;
  const w4 = rom16(rom, ret - 4);
  const w2 = rom16(rom, ret - 2);
  if (w4 === 0x4eb8 && w2 === target) return true;
  if (w4 === 0x6100 && ret - 2 + ((w2 << 16) >> 16) === target) return true;
  if ((w2 & 0xff00) === 0x6100 && (w2 & 0xff) !== 0 && ret + (((w2 & 0xff) << 24) >> 24) === target) return true;
  return rom16(rom, ret - 6) === 0x4eb9 && ((w4 << 16) | w2) >>> 0 === target;
}

export interface Plane {
  base: number;
  /** 0 for plane A, 1 for plane B: which scroll values apply. */
  which: number;
}

export class GameMenus {
  /** False when the ROM is not the one these addresses were found in: then nothing is ever recognised. */
  readonly known: boolean;
  /** The addresses of this ROM's revision. */
  readonly a: Addresses;

  constructor(rom: Uint8Array) {
    this.a = addressesOf(rom);
    // The frame-wait and controller routines begin as expected, and every loop calls the wait where
    // we say it does.
    this.known =
      rom.length > 0x40000 &&
      rom16(rom, this.a.rom.WAIT_FRAME) === 0x2038 &&
      rom16(rom, this.a.rom.WAIT_FRAME + 2) === 0x8006 &&
      rom16(rom, this.a.rom.READ_PAD) === 0x4a38 &&
      waits(this.a).every((ret) => calls(rom, ret, this.a.rom.WAIT_FRAME)) &&
      calls(rom, this.a.rom.PAUSE_AFTER_PAD, this.a.rom.READ_PAD) &&
      calls(rom, this.a.rom.PAUSE_CALLER, this.a.rom.PAUSE_ROUTINE);
  }

  /** The console buttons the game saw held when it last read the controller, as a `buttonMask`. */
  seen(m: MenuMachine): number {
    return m.ram[this.a.ram.PAD_HELD];
  }

  /** True while the game is in flight with no menu open, where the C button opens the list of crew stations. */
  flightIdle(m: MenuMachine): boolean {
    return this.known && this.waitingAt(m) === this.a.rom.FLIGHT_IDLE;
  }

  /** True while the game is waiting for the next frame at all (in a menu or anywhere else): false is "busy". */
  waiting(m: MenuMachine): boolean {
    return this.known && this.waitingAt(m) !== 0;
  }

  /** The menu the game is showing and waiting in, or null when there is none we are sure of. */
  read(m: MenuMachine): GameMenu | null {
    if (!this.known) return null;
    const at = this.waitingAt(m);
    if (at === 0) {
      if (!pausedAt(m.ram, this.a)) return null;
      // On a planet, and in one flight mode, this menu shows but answers only to Start.
      if (m.ram[this.a.ram.LOCATION_CLASS + 1] === 4 || u16(m, this.a.ram.FLIGHT_MODE) !== 0) return null;
      return this.glyphList(m, {
        id: "pause",
        row: 10,
        col: 8,
        index: u16(m, this.a.ram.ROW_INDEX),
        count: 3,
        top: 0,
        wrap: true,
        cancel: "C",
      });
    }
    if (at === this.a.rom.LIST_WAIT) return this.cursorList(m, "flight.list", "C");
    if (at === this.a.rom.ENCOUNTER_LIST_WAIT) return this.cursorList(m, "encounter.list", null);
    if (at === this.a.rom.TITLE_WAIT)
      return this.glyphList(m, {
        id: "title",
        row: 18,
        col: 8,
        index: u16(m, this.a.ram.ROW_INDEX),
        count: u16(m, this.a.ram.LIST_LAST) + 1,
        top: 0,
        wrap: true,
        cancel: null,
      });
    if (at === this.a.rom.SURFACE_LIST_WAIT) return this.scrollingGlyphList(m, "surface.list", 9, 8);
    if (at === this.a.rom.LONG_LIST_WAIT) return this.scrollingGlyphList(m, "flight.longlist", 10, 1);
    // In these two B leaves the list as it is; C also stops what the list had started.
    if (at === this.a.rom.SIX_LIST_WAIT)
      return this.glyphList(m, {
        id: "flight.sixlist",
        row: 8,
        col: 10,
        index: u16(m, this.a.ram.LIST_ROW),
        count: 6,
        top: 0,
        wrap: true,
        cancel: "B",
      });
    if (at === this.a.rom.TREAT_WAIT)
      return this.glyphList(m, {
        id: "crew.list",
        row: 7,
        col: 10,
        index: u16(m, this.a.ram.ROW_INDEX),
        count: u16(m, this.a.ram.LIST_TOTAL),
        top: 0,
        wrap: true,
        cancel: "B",
      });
    if (this.a.rom.BUTTON_WAITS.includes(at)) return this.buttons(m);
    if (at === this.a.rom.STARPORT_LIST_WAIT) {
      const last = u16(m, this.a.ram.LIST_TOTAL);
      if (last > 30) return null; // negative: an empty list
      return this.barList(m, {
        id: "starport.list",
        key: `starport.list:${u16(m, this.a.ram.STARPORT_LIST_ADDR).toString(16)}:${last}`,
        addr: u16(m, this.a.ram.STARPORT_LIST_ADDR),
        width: u16(m, this.a.ram.STARPORT_LIST_WIDTH) + 1,
        index: u16(m, this.a.ram.ROW_INDEX),
        count: last + 1,
        top: 0,
        wrap: true,
        cancel: "C",
      });
    }
    if (at === this.a.rom.TRAIN_WAIT)
      return this.barList(m, {
        id: "starport.train",
        key: "starport.train",
        addr: 0x2808,
        width: 15,
        index: u16(m, this.a.ram.ROW_INDEX),
        count: 5,
        top: 0,
        wrap: true,
        cancel: "C",
      });
    if (this.a.rom.TRADE_BUY_WAITS.includes(at) || this.a.rom.TRADE_SELL_WAITS.includes(at)) {
      const id = this.a.rom.TRADE_BUY_WAITS.includes(at) ? "starport.buy" : "starport.sell";
      const top = u16(m, this.a.ram.TRADE_SCROLL);
      return this.barList(m, {
        id,
        key: id,
        addr: 0x2804,
        width: 36,
        index: u16(m, this.a.ram.ROW_INDEX),
        count: Math.min(10, u16(m, this.a.ram.LIST_TOTAL) - top),
        top,
        wrap: false,
        cancel: "B",
      });
    }
    // The one list that marks its row the other way round: palette 1 on the row, palette 0 on the rest.
    if (at === this.a.rom.DIRECTORY_WAIT)
      return this.barList(m, {
        id: "starport.directory",
        key: "starport.directory",
        addr: 0x2502,
        width: 37,
        index: u16(m, this.a.ram.ROW_INDEX),
        count: u16(m, this.a.ram.LIST_TOTAL),
        top: u16(m, this.a.ram.ENTRY_VALUE),
        wrap: false,
        cancel: "C",
        litPalette: 1,
      });
    return null;
  }

  /** The return address of the frame wait the game is sitting in, or 0 when it is not in one. */
  private waitingAt(m: MenuMachine): number {
    return waitingAt(m.rom, m.ram)?.ret ?? 0;
  }

  /**
   * The cursor list: text rows in a box on the panel plane, a small sprite beside the highlighted
   * row. Used for the crew stations and each station's commands, on a planet and in encounters.
   */
  private cursorList(m: MenuMachine, id: string, cancel: string | null): GameMenu | null {
    const offset = u16(m, this.a.ram.LIST_ROW);
    const max = u16(m, this.a.ram.LIST_LAST);
    if ((offset | max) & 7 || offset > max || max > 8 * 15) return null;
    const x = u16(m, this.a.ram.CURSOR_X) - 128;
    const y0 = u16(m, this.a.ram.CURSOR_Y) - 128;
    const column = m.ram[this.a.ram.BOX_COLUMN];
    if (column & 1 || x !== column * 4 + 4 || y0 & 7 || y0 < 0) return null;
    // The sprite is where the variables say: sprite 0 of the game's table, the cursor glyph.
    const font = fontBase(m);
    if (
      u16(m, this.a.ram.SPRITE_SHADOW) !== y0 + 128 + offset ||
      u16(m, this.a.ram.SPRITE_SHADOW + 6) !== x + 128 ||
      (u16(m, this.a.ram.SPRITE_SHADOW + 4) & 0x7ff) !== font + GLYPH_CURSOR
    )
      return null;
    const plane = planeB(m);
    const entries: MenuRect[] = [];
    for (let i = 0; i <= max >> 3; i++) {
      const rect = this.boxRow(m, plane, font, (y0 >> 3) + i, (column >> 1) + 1);
      // The box must be where the sprite is: the panel plane is not scrolled in these scenes.
      if (!rect || rect.y !== y0 + i * 8 || rect.x !== (column >> 1) * 8) return null;
      entries.push(rect);
    }
    return {
      id,
      key: `${id}:${u32(m, this.a.ram.LIST_DRAW).toString(16)}:${max >> 3}`,
      entries,
      index: offset >> 3,
      position: offset >> 3,
      model: { kind: "list", wrap: true },
      confirm: "A",
      cancel,
      chooses: true,
    };
  }

  /** A list whose cursor is the cursor glyph written into the panel plane at (`row` + index, `col`), inside a box. */
  private glyphList(
    m: MenuMachine,
    p: {
      id: string;
      row: number;
      col: number;
      index: number;
      count: number;
      top: number;
      wrap: boolean;
      cancel: string | null;
      chooses?: boolean;
    },
  ): GameMenu | null {
    if (p.count < 1 || p.count > 12 || p.index >= p.count) return null;
    const plane = planeB(m);
    const font = fontBase(m);
    const entries: MenuRect[] = [];
    for (let i = 0; i < p.count; i++) {
      // Exactly the highlighted row shows the cursor; the others show nothing in that cell.
      if (glyph(m, plane, font, p.col, p.row + i) !== (i === p.index ? GLYPH_CURSOR : GLYPH_BLANK)) return null;
      const rect = this.boxRow(m, plane, font, p.row + i, p.col);
      if (!rect) return null;
      entries.push(rect);
    }
    return {
      id: p.id,
      key: `${p.id}:${p.count}`,
      entries,
      index: p.index,
      position: p.top + p.index,
      model: { kind: "list", wrap: p.wrap },
      confirm: "A",
      cancel: p.cancel,
      chooses: p.chooses ?? true,
    };
  }

  /** The two glyph lists that scroll: seven rows show, the row is at $FF9392, the first row shown at $FF9986. */
  private scrollingGlyphList(m: MenuMachine, id: string, row: number, col: number): GameMenu | null {
    const top = u16(m, this.a.ram.ROW_INDEX);
    const total = u16(m, this.a.ram.LIST_TOTAL);
    if (total < 1 || total > 200 || top >= total) return null;
    return this.glyphList(m, {
      id,
      row,
      col,
      index: u16(m, this.a.ram.LIST_ROW),
      count: Math.min(7, total - top),
      top,
      wrap: false,
      cancel: "C",
      chooses: false,
    });
  }

  /**
   * A starport list: rows of text one under the other, the highlighted one drawn in palette 0
   * and the others in another palette. `addr` is the video-memory address of row 0's first
   * highlighted cell (whichever plane it falls in), `width` the cells highlighted.
   */
  private barList(
    m: MenuMachine,
    p: {
      id: string;
      key: string;
      addr: number;
      width: number;
      index: number;
      count: number;
      top: number;
      wrap: boolean;
      cancel: string | null;
      litPalette?: number;
    },
  ): GameMenu | null {
    if (p.count < 1 || p.count > 31 || p.index >= p.count || p.width < 1 || p.width > 40) return null;
    const at = planeOf(m, p.addr);
    if (!at) return null;
    const entries: MenuRect[] = [];
    for (let i = 0; i < p.count; i++) {
      const lit = ((cell(m, at.plane, at.col, at.row + i) >> 13) & 3) === (p.litPalette ?? 0);
      if (lit !== (i === p.index)) return null;
      const rect = cellRect(m, at.plane, at.col, at.row + i, p.width, 1);
      if (!rect) return null;
      entries.push(rect);
    }
    return {
      id: p.id,
      key: p.key,
      entries,
      index: p.index,
      position: p.top + p.index,
      model: { kind: "list", wrap: p.wrap },
      confirm: "A",
      cancel: p.cancel,
      chooses: true,
    };
  }

  /** The starport's buttons: a table in the ROM says where each is; the chosen one is drawn in palette 1. */
  private buttons(m: MenuMachine): GameMenu | null {
    const table = u32(m, this.a.ram.BUTTON_TABLE);
    const last = u16(m, this.a.ram.BUTTON_LAST);
    const index = u16(m, this.a.ram.BUTTON_INDEX);
    if (last > 11 || index > last || table < 0x200 || table + (last + 1) * 6 > m.rom.length) return null;
    const disabled: boolean[] = [];
    const entries: MenuRect[] = [];
    for (let i = 0; i <= last; i++) {
      disabled.push(m.ram[this.a.ram.BUTTON_DISABLED + i] !== 0);
      const at = planeOf(m, rom16(m.rom, table + i * 6));
      if (!at) return null;
      const lit = ((cell(m, at.plane, at.col, at.row) >> 13) & 3) === 1;
      if (lit !== (i === index)) return null;
      const rect = cellRect(m, at.plane, at.col, at.row, BUTTON_CELLS, 2);
      if (!rect) return null;
      entries.push(rect);
    }
    if (disabled[index]) return null;
    return {
      id: "starport.buttons",
      key: `starport.buttons:${table.toString(16)}:${last}`,
      entries,
      index,
      position: index,
      model: { kind: "grid", cols: u16(m, this.a.ram.BUTTON_COLS), vertical: u16(m, this.a.ram.BUTTON_VERTICAL) !== 0, disabled },
      confirm: "A",
      cancel: "C",
      chooses: true,
    };
  }

  /**
   * The part of a box that row `row` crosses, edge to edge, given a column inside it: the box's
   * side glyph must be found within two cells to the left and somewhere to the right.
   */
  private boxRow(m: MenuMachine, plane: Plane, font: number, row: number, inside: number): MenuRect | null {
    let from = -1;
    for (let c = inside - 1; c >= Math.max(0, inside - 2) && from < 0; c--) if (glyph(m, plane, font, c, row) === GLYPH_BOX_SIDE) from = c;
    if (from < 0) return null;
    for (let c = inside + 1; c < 40; c++)
      if (glyph(m, plane, font, c, row) === GLYPH_BOX_SIDE) return cellRect(m, plane, from, row, c - from + 1, 1);
    return null;
  }
}

/**
 * Where the game is waiting for the next frame, from work RAM alone: the place on the stack
 * (`slot`, what the stack pointer is there) and the return address in it (`ret`, the loop that
 * waits). Null when the frame ended anywhere but inside the frame wait (the game is busy).
 *
 * While the game sits in the frame wait the frame interrupt arrives, and the processor leaves
 * the interrupted address (inside the wait, $329C to $32A8) in the four bytes just under the
 * wait's own return address. Anything the game does after the wait returns writes over one or
 * the other, so the highest place where both still stand is the live one; marks left deeper down
 * by earlier, deeper waits are passed over by looking from the top.
 */
export function waitingAt(rom: Uint8Array, ram: Uint8Array): { slot: number; ret: number } | null {
  if (ram.length < 0x10000) return null;
  const a = addressesOf(rom);
  const long = (a: number) => ((ram[a] << 24) | (ram[a + 1] << 16) | (ram[a + 2] << 8) | ram[a + 3]) >>> 0;
  for (let slot = a.ram.STACK_TOP; slot >= a.ram.STACK_LOW; slot -= 2) {
    const pc = long(slot - 4);
    if (pc < a.rom.WAIT_FRAME || pc > a.rom.WAIT_FRAME + 0x0c) continue;
    const ret = long(slot);
    if (ret < rom.length && calls(rom, ret, a.rom.WAIT_FRAME)) return { slot, ret };
  }
  return null;
}

/**
 * True while the game is in the loop of the menu Start opens in flight, from work RAM alone. The
 * loop's own return address (into the bridge) stands on the stack, and just under it is where the
 * frame interrupt last found the processor: in the loop, or in one of the two routines it calls
 * (then their return address into the loop is there instead). Looked for from the top; a frame
 * wait still standing means the loop has been left.
 */
export function pausedAt(ram: Uint8Array, a: Addresses = REV01): boolean {
  if (ram.length < 0x10000) return false;
  const long = (a: number) => ((ram[a] << 24) | (ram[a + 1] << 16) | (ram[a + 2] << 8) | ram[a + 3]) >>> 0;
  for (let slot = a.ram.STACK_TOP; slot >= a.ram.STACK_LOW; slot -= 2) {
    if (long(slot) !== a.rom.PAUSE_CALLER) continue;
    const under = long(slot - 4);
    return (
      under === a.rom.PAUSE_AFTER_PAD || under === a.rom.PAUSE_AFTER_DRAW || (under >= a.rom.PAUSE_LOOP[0] && under <= a.rom.PAUSE_LOOP[1])
    );
  }
  return false;
}

export function u16(m: MenuMachine, addr: number): number {
  return (m.ram[addr & 0xffff] << 8) | m.ram[(addr + 1) & 0xffff];
}

export function u32(m: MenuMachine, addr: number): number {
  return ((u16(m, addr) << 16) | u16(m, addr + 2)) >>> 0;
}

export function fontBase(m: MenuMachine): number {
  const a = addressesOf(m.rom);
  return (u16(m, a.ram.FONT_WORDS[0]) + u16(m, a.ram.FONT_WORDS[1]) + u16(m, a.ram.FONT_WORDS[2])) & 0x7ff;
}

function planeSize(m: MenuMachine): { w: number; h: number } {
  return { w: [32, 64, 32, 128][m.vdp.reg[16] & 3], h: [32, 64, 32, 128][(m.vdp.reg[16] >> 4) & 3] };
}

function planeB(m: MenuMachine): Plane {
  return { base: (m.vdp.reg[4] & 0x07) << 13, which: 1 };
}

/** The plane and cell a video-memory address falls in (plane B first: its table is the higher one in every scene). */
export function planeOf(m: MenuMachine, addr: number): { plane: Plane; col: number; row: number } | null {
  const size = planeSize(m);
  const stride = size.w * 2;
  for (const plane of [planeB(m), { base: (m.vdp.reg[2] & 0x38) << 10, which: 0 }]) {
    const offset = addr - plane.base;
    if (offset >= 0 && offset < stride * size.h && (offset & 1) === 0)
      return { plane, col: (offset % stride) >> 1, row: (offset / stride) | 0 };
  }
  return null;
}

/** The name-table entry of a plane's cell. */
function cell(m: MenuMachine, plane: Plane, col: number, row: number): number {
  const size = planeSize(m);
  const at = (plane.base + (((row & (size.h - 1)) * size.w + (col & (size.w - 1))) << 1)) & 0xffff;
  return (m.vdp.vram[at] << 8) | m.vdp.vram[(at + 1) & 0xffff];
}

function glyph(m: MenuMachine, plane: Plane, font: number, col: number, row: number): number {
  return (cell(m, plane, col, row) & 0x7ff) - font;
}

/**
 * Where a run of cells is on the console's screen, allowing for the plane's scroll. Null when the
 * plane is scrolled off the cell grid or by column, or the run is not wholly on the screen.
 */
export function cellRect(m: MenuMachine, plane: Plane, col: number, row: number, cols: number, rows: number): MenuRect | null {
  const reg = m.vdp.reg;
  if (reg[11] & 4) return null;
  const size = planeSize(m);
  const y = (row * 8 - (m.vdp.vsram[plane.which] & 0x3ff)) & (size.h * 8 - 1);
  if (y & 7 || y + rows * 8 > 224) return null;
  const mode = reg[11] & 3;
  const line = mode === 0 ? 0 : mode === 3 ? y : y & ~7;
  const table = (((reg[13] & 0x3f) << 10) + line * 4 + plane.which * 2) & 0xffff;
  const scroll = ((m.vdp.vram[table] << 8) | m.vdp.vram[table + 1]) & 0x3ff;
  const x = (col * 8 + scroll) & (size.w * 8 - 1);
  if (x & 7 || x + cols * 8 > 320) return null;
  return { x, y, w: cols * 8, h: rows * 8 };
}
