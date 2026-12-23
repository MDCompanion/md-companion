// Desert Strike's own pause screens as pictures for the second screen, without pausing the game.
// While a pause panel is on show, about once a second a hidden second console takes a copy of the
// live one (Genesis.snapshot), presses Start there, and keeps the picture of the pause page on show
// (A Map or C Status; each one a panel asked for lately), the way a player would see it. The live
// console is only copied: never pressed, paused or written.
//
// The same hidden console gives the panels the game's look ("Second screen theme: Game"): the font,
// colours and box are in video memory only while the pause screen shows, and a player who never
// pauses would never get them. So once a flight is under way it opens the pause screen once with no
// panel asking (the first page only), reads the look there and sends it as the shared reader would
// (shared/gamestyle.ts); again after a loaded position, and with every refresh after that.
//
// The hidden console runs a few frames after each live one, so one page's refresh (146 to 222
// frames) spreads over a little under a second of play, and it draws only the frames it keeps (its
// picture hook is off otherwise). On a desktop PC, with the game's own frame at 0.34 ms, that costs
// 0.80 ms a frame on average for A Map and 1.14 ms for C Status.
//
// The Mission page is not a still: its target turns and its arrows pulse, and Left and Right step
// through the targets. So that page has a hidden console of its own, opened once and then left on
// the page, one frame after each live one (the page's own speed). Its central frame alone
// (MISSION_FRAME) is sent whenever it has changed, and a panel's steps are pressed there as Left
// and Right. It is opened again from the live game when the campaign or the missions done change
// (the page lists what the game reveals), and brought back to the target the panel was on.

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../machine/src/genesis.ts";
import { GAME_STYLE_EVENT, readGameStyle } from "../shared/gamestyle.ts";
import { u16 } from "../shared/bytes.ts";
import { DESERT_STYLE } from "./gamestyle.ts";
import { DESERT_OBJECTS } from "./objects.ts";
import { DESERT_PAUSE } from "./pause.ts";

export const PAUSE_SHOTS_EVENT = "pause_shots";
/** The Mission page's central frame, each time it has changed: a packed picture as the event's data. */
export const MISSION_SHOT_EVENT = "mission_shot";
/**
 * The Mission page's central frame in the game's picture: the cells the page clears on plane A for
 * its target, words and arrows (the font's blank tile at high priority), columns 10 to 33 and rows
 * 4 to 22 of 8 by 8 cells. Read from video memory with the page open; a test reads it again for
 * every target of the first campaign.
 */
export const MISSION_FRAME = { x: 80, y: 32, width: 192, height: 152 };
/** The pages, in the order the panels show them, and the button that opens each. */
export const PAUSE_PAGES = [
  { id: "map", title: "A-Map", button: "A" },
  { id: "mission", title: "B-Mission", button: "B" },
  { id: "status", title: "C-Status", button: "C" },
] as const;
export type PausePage = (typeof PAUSE_PAGES)[number]["id"];

/** How long a pause panel's last request keeps the refreshes going, and the time between them (ms). */
const WANTED_MS = 4000;
const EVERY_MS = 1000;
/** Until the game's look has been read, the pause screen is tried this often with no panel asking (the frigate and the briefings have none). */
const STYLE_EVERY_MS = 3000;
/**
 * Hidden frames run after each live frame while a refresh is under way. Four: one page (146 to 222
 * hidden frames) is ready within the second, and a handheld is not asked for more.
 */
const PER_FRAME = 4;
/** A press is held this many frames; the picture is kept after the wait (measured: the pause screen fades in over about 100 frames, a page change over about 40). */
const PRESS = 6;
const OPEN_WAIT = 140;
const PAGE_WAIT = 70;
/**
 * The Mission page, measured on the running game: the target's picture changes every 12 frames and
 * the arrows every 15, always a multiple of 3 frames apart, so the page is drawn and compared every
 * third frame. A step is a press of 2 frames and 2 frames' rest (1 and 1 already count), and the
 * page has drawn the new target 2 frames after the press begins.
 */
const LOOK_EVERY = 3;
const STEP_PRESS = 2;
const STEP_REST = 2;
/** Work RAM: the Mission page's chosen target (Left takes 1 off, Right adds 1, going round) and the last target's number. */
const CHOSEN = 0x103a;
const LAST = 0x102a;
/** The game's state word: 0 before the first flight. */
const STATE = 0x1a20;

/**
 * Asked for by the panels, by way of the page's companion (strikeLogic's act), on the game page
 * where the watcher runs too. Kept in this module so both halves see the same value.
 */
export const pauseShotsWanted: { pages: Partial<Record<PausePage, number>>; steps: number } = { pages: {}, steps: 0 };
/** A pause panel on show asks for its page (none named: all three). Only the pages asked for lately are opened. */
export function wantPauseShots(page?: PausePage, now = performance.now()): void {
  for (const p of PAUSE_PAGES) if (!page || p.id === page) pauseShotsWanted.pages[p.id] = now + WANTED_MS;
}
/** The Mission panel asks for the next target (1) or the one before (-1); a few may wait their turn. */
export function stepMission(by: number): void {
  pauseShotsWanted.steps = Math.max(-8, Math.min(8, pauseShotsWanted.steps + Math.sign(by)));
}

/** One step of a refresh: hold a button (or none) for some frames, then look at the page (`keep`) and maybe send its picture (`send`). */
type Step = { button: string; frames: number; keep?: PausePage; send?: boolean };
/** The steps that show these pages: the pause screen opens on the map (always looked at: it says this is the pause screen), then C and B. */
function stepsFor(want: (page: PausePage) => boolean): Step[] {
  const steps: Step[] = [
    { button: "Start", frames: PRESS },
    { button: "", frames: OPEN_WAIT, keep: "map", send: want("map") },
  ];
  for (const [button, page] of [
    ["C", "status"],
    ["B", "mission"],
  ] as const)
    if (want(page)) steps.push({ button, frames: PRESS }, { button: "", frames: PAGE_WAIT, keep: page, send: true });
  return steps;
}

/**
 * A picture packed small: width, height (16 bits each), the number of colours (a byte, 0 for 256),
 * the colours (R, G, B), then runs of (count 1-255, colour index). A pause page has a few dozen
 * colours and long flat stretches.
 */
export function packPicture(pixels: Uint32Array, width: number, height: number): Uint8Array | null {
  const index = new Map<number, number>();
  const runs: number[] = [];
  let last = -1;
  let count = 0;
  for (let i = 0; i < width * height; i++) {
    const rgb = pixels[i]! & 0xffffff;
    let k = index.get(rgb);
    if (k === undefined) {
      if (index.size === 256) return null;
      k = index.size;
      index.set(rgb, k);
    }
    if (k === last && count < 255) count++;
    else {
      if (count) runs.push(count, last);
      last = k;
      count = 1;
    }
  }
  if (count) runs.push(count, last);
  const out = new Uint8Array(5 + index.size * 3 + runs.length);
  out[0] = width >> 8;
  out[1] = width & 255;
  out[2] = height >> 8;
  out[3] = height & 255;
  out[4] = index.size & 255;
  // Canvas byte order: R is the low byte of each 32-bit pixel.
  for (const [rgb, k] of index) out.set([rgb & 255, (rgb >> 8) & 255, (rgb >> 16) & 255], 5 + k * 3);
  out.set(runs, 5 + index.size * 3);
  return out;
}

/** The RGBA pixels of a packed picture, or null if it is damaged. */
export function unpackPicture(bytes: Uint8Array): { width: number; height: number; rgba: Uint8ClampedArray<ArrayBuffer> } | null {
  if (bytes.length < 5) return null;
  const width = (bytes[0]! << 8) | bytes[1]!;
  const height = (bytes[2]! << 8) | bytes[3]!;
  const colours = bytes[4]! || 256;
  const rgba = new Uint8ClampedArray(width * height * 4);
  let at = 0;
  for (let i = 5 + colours * 3; i + 1 < bytes.length; i += 2) {
    const n = bytes[i]!;
    const c = 5 + bytes[i + 1]! * 3;
    if (c + 2 >= 5 + colours * 3 || at + n * 4 > rgba.length) return null;
    for (let j = 0; j < n; j++, at += 4) {
      rgba[at] = bytes[c]!;
      rgba[at + 1] = bytes[c + 1]!;
      rgba[at + 2] = bytes[c + 2]!;
      rgba[at + 3] = 255;
    }
  }
  return at === rgba.length ? { width, height, rgba } : null;
}

/** What the Mission page lists: the campaign, and which of its eight missions are done (the game reveals some only then). */
function missionKey(ram: Uint8Array): string {
  let done = "";
  for (let i = 0; i < 8; i++) done += u16(ram, DESERT_OBJECTS.reveal!.progress + i * 2) & 0x8000 ? "0" : "1";
  return `${u16(ram, DESERT_PAUSE.statusIndex)}:${done}`;
}

/**
 * The watcher half. Sends one PAUSE_SHOTS_EVENT per refresh of the map and Status pages: fields
 * `pages` (the ids of the pages asked for, in the order of the data) and `sizes` (each packed
 * picture's length), the pictures one after another as its data. While the Mission page is asked
 * for, sends a MISSION_SHOT_EVENT each time its central frame has changed. `now` is for tests.
 */
export function pauseShotsWatch(now: () => number = () => performance.now()) {
  return (machine: Genesis, feed: WatchFeed): GameWatch => {
    let hidden: Genesis | null = null;
    let draw: ((line: number) => void) | null = null;
    let steps: Step[] = [];
    let step = -1;
    let left = 0;
    let kept: { page: PausePage; bytes: Uint8Array }[] = [];
    let lastStart = -Infinity;
    /** The look last sent ("" for none yet), and whether this run is for the look alone. */
    let style = "";
    let styleOnly = false;

    /** A flight is on and the player has not paused it: a copy of the game can open its pause screen. */
    const canOpen = () => u16(machine.ram, STATE) !== 0 && !readGameStyle(DESERT_STYLE, machine.vdp);
    const wants = (page: PausePage, t: number) => (pauseShotsWanted.pages[page] ?? 0) > t;

    const start = (t: number) => {
      if (!canOpen()) return;
      if (!hidden) {
        hidden = new Genesis(machine.rom, { render: true });
        draw = hidden.vdp.onLine;
      }
      hidden.restore(machine.snapshot());
      // The pages asked for lately (the Mission page has its own console, below).
      steps = stepsFor((page) => !styleOnly && page !== "mission" && wants(page, t));
      step = 0;
      left = steps[0]!.frames;
      kept = [];
    };

    const finish = () => {
      step = -1;
      if (kept.length === 0 || kept.length !== steps.filter((s) => s.send).length) return;
      const sizes = kept.map((k) => k.bytes.length);
      const data = new Uint8Array(sizes.reduce((a, b) => a + b, 0));
      let at = 0;
      for (const k of kept) {
        data.set(k.bytes, at);
        at += k.bytes.length;
      }
      feed.push(PAUSE_SHOTS_EVENT, { pages: kept.map((k) => k.page).join(","), sizes: sizes.join(",") }, data);
    };

    // The Mission page's own console. `opening`: null while it is shut, the steps left while it
    // opens, none left once it is on the page.
    let live: Genesis | null = null;
    let liveLines: ((line: number) => void) | null = null;
    let opening: Step[] | null = null;
    let openLeft = 0;
    let openedFor = "";
    let lastOpen = -Infinity;
    /** The target the panel is on (-1: the game's own), and the presses still to make (Right above 0, Left below). */
    let chosen = -1;
    let presses = 0;
    let held = "";
    let pressLeft = 0;
    let tick = 0;
    let sent: Uint8Array | null = null;
    const frame = new Uint32Array(MISSION_FRAME.width * MISSION_FRAME.height);

    const mission = (t: number) => {
      // Shut while its panel is not on show, and before a flight.
      if (!wants("mission", t) || u16(machine.ram, STATE) === 0) {
        opening = null;
        sent = null;
        pauseShotsWanted.steps = 0;
        return;
      }
      const key = missionKey(machine.ram);
      // Opened from the game as it is now; a page already open stays on show until it can be.
      if ((!opening || key !== openedFor) && t - lastOpen >= EVERY_MS && canOpen()) {
        lastOpen = t;
        if (!live) {
          const m = (live = new Genesis(machine.rom, { render: true }));
          const draw = m.vdp.onLine!;
          // Only the frame's lines are drawn.
          liveLines = (line) => {
            if (line >= MISSION_FRAME.y && line < MISSION_FRAME.y + MISSION_FRAME.height) draw(line);
          };
          m.vdp.onLine = null;
        }
        live.restore(machine.snapshot());
        opening = stepsFor((page) => page === "mission");
        openLeft = opening[0]!.frames;
        openedFor = key;
        presses = 0;
        pressLeft = 0;
      }
      if (!opening) return;
      const m = live!;
      if (opening.length) {
        for (let n = 0; n < PER_FRAME && opening.length; n++) {
          const s = opening[0]!;
          m.setButtons(0, s.button ? buttonMask(s.button as never) : 0);
          m.runFrame();
          if (--openLeft > 0) continue;
          // Not the pause screen (a briefing, the frigate, a crash): try again later.
          if (s.keep === "map" && !readGameStyle(DESERT_STYLE, m.vdp)) return void (opening = null);
          opening.shift();
          openLeft = opening[0]?.frames ?? 0;
        }
        if (opening.length) return;
        // The page opens on the target the game last showed: go round to the panel's, the short way.
        const count = u16(m.ram, LAST) + 1;
        if (chosen >= 0 && chosen < count) {
          presses = (chosen - u16(m.ram, CHOSEN) + count) % count;
          if (presses > count / 2) presses -= count;
        }
        return;
      }
      presses += pauseShotsWanted.steps;
      pauseShotsWanted.steps = 0;
      if (pressLeft === 0 && presses !== 0) {
        held = presses > 0 ? "Right" : "Left";
        presses -= Math.sign(presses);
        pressLeft = STEP_PRESS + STEP_REST;
      }
      m.setButtons(0, pressLeft > STEP_REST ? buttonMask(held as never) : 0);
      if (pressLeft > 0) pressLeft--;
      // Not looked at on the way round to another target.
      const look = ++tick % LOOK_EVERY === 0 && presses === 0;
      m.vdp.onLine = look ? liveLines : null;
      m.runFrame();
      m.vdp.onLine = null;
      chosen = u16(m.ram, CHOSEN);
      if (!look) return;
      const r = m.renderer!;
      const { x, y, width, height } = MISSION_FRAME;
      for (let row = 0; row < height; row++) {
        const from = (y + row) * r.outWidth + x;
        frame.set(r.pixels.subarray(from, from + width), row * width);
      }
      const bytes = packPicture(frame, width, height);
      if (!bytes || (sent && bytes.length === sent.length && bytes.every((b, i) => b === sent![i]))) return;
      sent = bytes;
      feed.push(MISSION_SHOT_EVENT, {}, bytes);
    };

    return {
      afterFrame() {
        const t = now();
        mission(t);
        if (step < 0) {
          const wanted = wants("map", t) || wants("status", t);
          if (wanted ? t - lastStart < EVERY_MS : style !== "" || t - lastStart < STYLE_EVERY_MS) return;
          styleOnly = !wanted;
          lastStart = t;
          start(t);
          if (step < 0) return;
        }
        const m = hidden!;
        for (let n = 0; n < PER_FRAME && step >= 0; n++) {
          const s = steps[step]!;
          // Draw only the frame whose picture is kept.
          m.vdp.onLine = s.send && left === 1 ? draw : null;
          m.setButtons(0, s.button ? buttonMask(s.button as never) : 0);
          m.runFrame();
          if (--left > 0) continue;
          if (s.keep) {
            // Not the pause screen (a briefing, the frigate, a crash): drop this refresh.
            const look = s.keep === "map" ? readGameStyle(DESERT_STYLE, m.vdp) : null;
            if (s.keep === "map" && !look) {
              step = -1;
              break;
            }
            if (look && JSON.stringify(look) !== style) {
              style = JSON.stringify(look);
              feed.push(GAME_STYLE_EVENT, { ...look });
            }
            if (s.send) {
              const r = m.renderer!;
              const bytes = packPicture(r.pixels, r.outWidth, r.outHeight);
              if (bytes) kept.push({ page: s.keep, bytes });
            }
          }
          if (++step === steps.length) finish();
          else left = steps[step]!.frames;
        }
        m.vdp.onLine = null;
      },
      reset() {
        step = -1;
        lastStart = -Infinity;
        style = "";
        opening = null;
        lastOpen = -Infinity;
        chosen = -1;
        sent = null;
      },
    };
  };
}

/** The pictures an event carries, by page, packed; or null. */
export function pauseShotsFromEvent(ev: {
  kind: string;
  fields: Record<string, string>;
  data: Uint8Array;
}): Partial<Record<PausePage, Uint8Array>> | null {
  if (ev.kind !== PAUSE_SHOTS_EVENT) return null;
  const pages = (ev.fields.pages ?? "").split(",");
  const sizes = (ev.fields.sizes ?? "").split(",").map(Number);
  if (pages.length !== sizes.length) return null;
  const out: Partial<Record<PausePage, Uint8Array>> = {};
  let at = 0;
  for (let i = 0; i < pages.length; i++) {
    const id = pages[i] as PausePage;
    if (!PAUSE_PAGES.some((p) => p.id === id) || !(sizes[i]! > 0) || at + sizes[i]! > ev.data.length) return null;
    out[id] = ev.data.slice(at, at + sizes[i]!);
    at += sizes[i]!;
  }
  return out;
}
