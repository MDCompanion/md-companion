// Dune's screens before the battlefield, by touch: the title's list, the choice of house, the
// mentat's talk and his two-button questions (YES / NO, PROCEED / ADVICE). A tap becomes the pad
// presses a player would make: the direction buttons until the game's own highlight is on the
// thing tapped, then A.
//
// Each screen is known by the sprites the VDP shows (its sprite table, followed by the links from
// sprite 0), measured on the US cartridge from power-on:
//   - the title: one sprite, the arrow (tile $4BE), at x 120 and y 160, 168 or 176 for START GAME,
//     OPTIONS and TUTORIAL. Its list wraps; it reads the pad every second frame.
//   - the houses: sprites 0-2 the frame on a house's name (tiles $7BC, $7C0, $7BC) at y 136 and
//     x 32, 120 or 208; each house's picture and name fill x 32 + 88 n to 116 + 88 n, y 60 to 152.
//   - a question: sprites 0-2 the highlight (tiles $589, $591, $599), 3-5 the upper button ($59D),
//     6-8 the lower ($5B1), each button 80 by 16 pixels; the highlight sits on one of them.
//   - the mentat talking: the same nine sprites, the buttons off the picture (x below 0).
//   - the options (Start in play, or OPTIONS on the title): the arrow (tile $7BC) at x 12 and y 36,
//     52, 68, 84, 100 (MUSIC, SOUNDS, RADAR, MUSIC TEST, SOUND TEST), 132 (ENTER PASSWORD), and in
//     play 148, 164 (RESTART MISSION, PICK ANOTHER HOUSE); its row is also $DBFD. A on a setting
//     changes it, as Right does.
//   - ARE YOU SURE? (after RESTART MISSION or PICK ANOTHER HOUSE): the frame, two sprites of tile
//     $7BC at y 131, x 112 and 128 on YES or 180 and 196 on NO (also $DBF1); YES at x 104-159, NO at
//     168-223, y 124-145.
// Pure: Node and the browser.

import type { Genesis } from "../../machine/src/genesis.ts";
import { buttonMask } from "../../machine/src/genesis.ts";

export interface Sprite {
  x: number;
  y: number;
  /** The tile number (the attribute word's low 11 bits). */
  tile: number;
}

/** The first `max` sprites the VDP shows, in link order from sprite 0, in screen pixels. */
export function vdpSprites(machine: Genesis, max: number): Sprite[] {
  const { reg, vram } = machine.vdp;
  const base = reg[12] & 1 ? (reg[5] & 0x7e) << 9 : (reg[5] & 0x7f) << 9;
  const out: Sprite[] = [];
  let i = 0;
  for (let n = 0; n < 80 && out.length < max; n++) {
    const a = (base + i * 8) & 0xffff;
    out.push({
      x: (((vram[a + 6] << 8) | vram[a + 7]) & 0x1ff) - 128,
      y: (((vram[a] << 8) | vram[a + 1]) & 0x3ff) - 128,
      tile: ((vram[a + 4] << 8) | vram[a + 5]) & 0x7ff,
    });
    i = vram[a + 3] & 0x7f;
    if (i === 0) break;
  }
  return out;
}

const UP = buttonMask("Up"),
  DOWN = buttonMask("Down"),
  LEFT = buttonMask("Left"),
  RIGHT = buttonMask("Right"),
  A = buttonMask("A");

export type FrontKind = "title" | "house" | "question" | "talk" | "options" | "sure";

export interface FrontScreen {
  kind: FrontKind;
  /** The highlighted entry (0 for the talk). */
  at: number;
  /** The entry at pixel (x, y) of the console's picture, or -1 (any tap is entry 0 in the talk). */
  entryAt(x: number, y: number): number;
  /** The buttons that move the highlight back and on. */
  back: number;
  on: number;
}

/** The options' rows: the arrow's y for each. */
export const OPTION_ROWS = [36, 52, 68, 84, 100, 132, 148, 164];

export const TITLE_ENTRIES = ["START GAME", "OPTIONS", "TUTORIAL"];
export const HOUSES = ["Atreides", "Ordos", "Harkonnen"];

/** The screen shown now when it is one of these, or null. Reads only. */
export function frontScreen(machine: Genesis): FrontScreen | null {
  const s = vdpSprites(machine, 24);
  const t = s[0];
  if (!t) return null;
  if (s.length === 1 && t.tile === 0x4be && t.x === 120 && (t.y === 160 || t.y === 168 || t.y === 176)) {
    return {
      kind: "title",
      at: (t.y - 160) / 8,
      entryAt: (x, y) => (x >= 112 && x < 216 && y >= 158 && y < 184 ? Math.min(2, Math.max(0, Math.floor((y - 158) / 8))) : -1),
      back: UP,
      on: DOWN,
    };
  }
  if (
    s.length >= 3 &&
    t.tile === 0x7bc &&
    s[1].tile === 0x7c0 &&
    s[2].tile === 0x7bc &&
    t.y === 136 &&
    (t.x === 32 || t.x === 120 || t.x === 208)
  ) {
    return {
      kind: "house",
      at: (t.x - 32) / 88,
      entryAt: (x, y) => {
        const n = Math.floor((x - 32) / 88);
        return n >= 0 && n < 3 && x - 32 - 88 * n < 84 && y >= 56 && y < 156 ? n : -1;
      },
      back: LEFT,
      on: RIGHT,
    };
  }
  const arrow = s.find((p) => p.tile === 0x7bc && p.x === 12 && OPTION_ROWS.includes(p.y));
  if (arrow) {
    return {
      kind: "options",
      at: OPTION_ROWS.indexOf(arrow.y),
      entryAt: (_x, y) => OPTION_ROWS.findIndex((r) => y >= r - 4 && y < r + 12),
      back: UP,
      on: DOWN,
    };
  }
  const sure = s.findIndex((p) => p.tile === 0x7bc && p.y === 131 && (p.x === 112 || p.x === 180));
  if (sure >= 0 && s[sure + 1]?.tile === 0x7bc && s[sure + 1].x === s[sure].x + 16) {
    return {
      kind: "sure",
      at: s[sure].x === 112 ? 0 : 1,
      entryAt: (x, y) => (y >= 124 && y < 146 ? (x >= 104 && x < 160 ? 0 : x >= 168 && x < 224 ? 1 : -1) : -1),
      back: LEFT,
      on: RIGHT,
    };
  }
  if (s.length >= 9 && t.tile === 0x589 && s[1].tile === 0x591 && s[3].tile === 0x59d && s[6].tile === 0x5b1) {
    const upper = s[3],
      lower = s[6];
    if (upper.x < 0) return { kind: "talk", at: 0, entryAt: () => 0, back: 0, on: 0 };
    const inside = (b: Sprite, x: number, y: number) => x >= b.x && x < b.x + 80 && y >= b.y - 2 && y < b.y + 18;
    return {
      kind: "question",
      at: t.y === upper.y ? 0 : 1,
      entryAt: (x, y) => (inside(upper, x, y) ? 0 : inside(lower, x, y) ? 1 : -1),
      back: UP,
      on: DOWN,
    };
  }
  return null;
}

/** Frames a press is held (the title reads the pad every second frame), then let go before the next look. */
export const FRONT_PRESS = 4;
export const FRONT_GAP = 30;
/** Presses for one tap at most (a list that wraps short of the row tapped). */
export const FRONT_PRESSES = 10;
/** Frames without the highlight moving before a choice is given up. */
export const FRONT_STUCK = 120;

/**
 * Chooses an entry of the screen shown with the pad: `tap` with the console's picture's pixel,
 * `pad` once a frame for the buttons to press. Gives way at once to any button the player holds.
 */
export class FrontChooser {
  private target: { kind: FrontKind; entry: number } | null = null;
  private presses = 0;
  private hold = 0;
  private button = 0;
  private wait = 0;
  private still = 0;
  private last = -1;
  note = "";
  /** Entries chosen (A given on them). */
  chosen = 0;

  get busy(): boolean {
    return this.target !== null || this.hold > 0;
  }

  /** True when the tap was on one of these screens' entries; false with a note on one of these screens elsewhere; null on any other screen. */
  tap(machine: Genesis, x: number, y: number): boolean | null {
    const screen = frontScreen(machine);
    if (!screen) return null;
    const entry = screen.entryAt(x, y);
    if (entry < 0) {
      this.note =
        screen.kind === "house"
          ? "Tap a house."
          : screen.kind === "title"
            ? "Tap one of the title's lines."
            : screen.kind === "options"
              ? "Tap one of the rows."
              : "Tap one of the two buttons.";
      return false;
    }
    this.target = { kind: screen.kind, entry };
    this.presses = 0;
    this.wait = 0;
    this.still = 0;
    this.last = -1;
    this.note = "";
    return true;
  }

  cancel(note = ""): void {
    this.target = null;
    this.hold = 0;
    this.note = note;
  }

  pad(machine: Genesis, held: { buttons: number; any: boolean }): number {
    if (held.buttons !== 0 && this.busy) {
      this.cancel("Stopped: you pressed a button.");
      return 0;
    }
    if (this.hold > 0) {
      this.hold--;
      return this.button;
    }
    const t = this.target;
    if (!t) return 0;
    if (this.wait > 0) {
      this.wait--;
      return 0;
    }
    const screen = frontScreen(machine);
    if (!screen || screen.kind !== t.kind) {
      this.cancel("Stopped: the screen changed.");
      return 0;
    }
    // Stepped past the list's end (it wraps): the entry tapped is not on this screen.
    if (
      this.last >= 0 &&
      ((this.button === screen.on && screen.at < this.last) || (this.button === screen.back && screen.at > this.last))
    ) {
      this.cancel("That row is not on this screen.");
      return 0;
    }
    if (screen.at === this.last) {
      if (++this.still > FRONT_STUCK / FRONT_GAP) {
        this.cancel("Could not move the highlight there.");
        return 0;
      }
    } else {
      this.still = 0;
      this.last = screen.at;
    }
    if (++this.presses > FRONT_PRESSES) {
      this.cancel("Could not move the highlight there.");
      return 0;
    }
    const button = screen.at === t.entry ? A : t.entry < screen.at ? screen.back : screen.on;
    if (button === A) {
      this.target = null;
      this.chosen++;
    }
    this.button = button;
    this.hold = FRONT_PRESS - 1;
    this.wait = FRONT_GAP;
    return button;
  }
}
