// What this game adds to the report a running machine sends a companion: every line of text
// as the game unpacks it, the scene whenever it changes, a copy of each map once it has loaded,
// and the game's own saves and loads. Pure, so it runs in the browser page (packages/player)
// and in the headless tools alike.
//
// Event kinds added to the channel (packages/companion-kit/src/memory/source.ts has the rest):
//   kind "text":  one finished line. fields: message, kind (dialogue | system | battle),
//                 speaker (portrait index, "" for none), map, battle ("" outside battles), end
//                 (frame the line ended); data: the line's symbols, one byte each. The symbols
//                 are game content: whoever receives them keeps them under local/ only.
//   kind "scene": the screen changed. fields: kind, detail, turn ("" when not a battle).
//   kind "map_picture": the map has finished loading, or the game has since edited its layout
//                 (a roof taken off or put back, a door opened). fields: map, plane ("A" or "B"),
//                 battle (its index, "" outside one: the layout is then the battlefield alone),
//                 backdrop (colour index), roof (mapimage.ts roofField); data: mapimage.ts's copy (layout, blocks, video
//                 memory, colours). Game content: kept under local/ only.
//   kind "seen_squares": the wide view showed squares of the map beyond the console's picture
//                 (Unexplored areas shown), so they count as seen. fields: map, x0, y0, x1, y1.
//   kind "save_slot": the game wrote one of its save slots, or read one back to start from it.
//                 fields: slot ("0" or "1"), op ("saved" or "loaded"). The player ties slots
//                 to playthroughs with this (its feed's `adopt`).

import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { hashBytes } from "../shared/fog.ts";
import { copyMap, LAYOUT_BYTES, roofField, roofOffset } from "./mapimage.ts";
import { MAP, NO_BATTLE } from "./memory-map.ts";
import { atTitle, scene } from "./scene.ts";
import { TextCapture } from "./text.ts";
import { REPLACED_WORDS, WideView } from "./wideview.ts";
import { wideRenderer } from "../../wideview/render.ts";
import { sf2StyleWatch } from "./gamestyle.ts";

/**
 * The game's two save slots in the cartridge's save memory, as offsets into the machine's
 * battery bytes (odd addresses from $200001, one byte each): slot 1 at $2000B1 (confirmed),
 * slot 2 at $20203B (from public notes, not confirmed).
 */
export const SAVE_SLOTS = [(0x2000b1 - 0x200001) >> 1, (0x20203b - 0x200001) >> 1];
const SAVE_BYTES = 4016;
/** The slot flags byte ($202035): bit n set = slot n+1 in use (bit 0 confirmed). */
const SLOT_FLAGS = (0x202035 - 0x200001) >> 1;

const hash = (bytes: Uint8Array, from: number) => hashBytes(bytes.subarray(from, from + SAVE_BYTES));

/** Frames after the title within which the game copying a slot into work RAM counts as loading it. */
const LOAD_WINDOW = 240;

/** How often (frames) the layout is compared with the one in the last map copy. */
const LAYOUT_EVERY = 15;

/** Layout words that differ between two copies of the layout. */
function changedWords(a: Uint8Array, b: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < LAYOUT_BYTES; i += 2) if (a[i] !== b[i] || a[i + 1] !== b[i + 1]) n++;
  return n;
}

export function watch(machine: Genesis, feed: WatchFeed): GameWatch {
  const capture = new TextCapture(machine, (line) => {
    feed.push(
      "text",
      {
        message: String(line.message),
        kind: line.kind,
        speaker: line.speaker === null ? "" : String(line.speaker),
        map: String(line.map),
        battle: line.battle === null ? "" : String(line.battle),
        end: String(line.endFrame),
      },
      line.symbols,
    );
  });
  let last = "";
  // Map copies: one each time a map has finished loading (after every map load).
  let pictureDue = true;
  let pictureMap = -1;
  let pictureBattle = -1;
  let pictureLayout: Uint8Array | null = null;
  // Save slots: their contents as last seen, and whether a load can be happening.
  const slotHash = ["", ""];
  let writes = -1;
  let sinceTitle = Infinity;
  let loadedReported = false;
  let wasTitle = false;
  const readSlots = () => {
    const b = machine.battery;
    for (let s = 0; s < 2; s++) slotHash[s] = b ? hash(b, SAVE_SLOTS[s]) : "";
    writes = machine.batteryWrites;
  };
  readSlots();
  const style = sf2StyleWatch(machine, feed);
  return {
    afterFrame() {
      style.afterFrame();
      const s = scene(machine);
      const key = `${s.kind}|${s.detail}|${s.turn ?? ""}`;
      if (key !== last) {
        last = key;
        feed.push("scene", { kind: s.kind, detail: s.detail, turn: s.turn ?? "" });
      }
      // The map is complete on the first frame it can be walked on, and in a battle whenever a unit has
      // its turn.
      const map = machine.ram[MAP.map.addr];
      const battle = machine.ram[MAP.battle.addr];
      const walking = s.kind === "exploring" || (s.kind === "battle-map" && /^(moving|choosing|menu|target|enemy acting)/.test(s.detail));
      // A battle copies its part of the map to the layout's corner: a picture of its own.
      if (s.kind === "transition" || map !== pictureMap || battle !== pictureBattle) pictureDue = true;
      // The same map with a few layout words changed: a roof or a door, so the picture follows it.
      else if (walking && pictureLayout && machine.frame % LAYOUT_EVERY === 0) {
        const n = changedWords(machine.ram, pictureLayout);
        if (n > 0 && n <= REPLACED_WORDS) pictureDue = true;
      }
      if (pictureDue && walking) {
        pictureDue = false;
        pictureMap = map;
        pictureBattle = battle;
        pictureLayout = machine.ram.slice(0, LAYOUT_BYTES);
        const plane = machine.ram[MAP.mapPlane.addr] !== 0 ? "A" : "B";
        feed.push(
          "map_picture",
          {
            map: String(map),
            battle: battle === NO_BATTLE ? "" : String(battle),
            plane,
            backdrop: String(machine.vdp.reg[7] & 63),
            roof: roofField(roofOffset(machine.ram)),
          },
          copyMap(machine.ram, machine.vdp.vram, machine.vdp.cram),
        );
      }
      // Squares the wide view showed beyond the console's picture.
      const wide = wideRenderer(machine)?.map;
      if (wide instanceof WideView)
        for (const r of wide.takeShown())
          feed.push("seen_squares", { map: String(r.map), x0: String(r.x0), y0: String(r.y0), x1: String(r.x1), y1: String(r.y1) });
      // Saves: a slot whose bytes changed while a game is in progress was written by the game.
      const title = atTitle(machine);
      // One load at most per visit to the title screen.
      if (title) {
        if (!wasTitle) loadedReported = false;
        sinceTitle = 0;
      } else if (sinceTitle < Infinity) sinceTitle++;
      wasTitle = title;
      const b = machine.battery;
      if (!b) return;
      if (machine.batteryWrites !== writes && machine.frame % 30 === 0) {
        writes = machine.batteryWrites;
        for (let slot = 0; slot < 2; slot++) {
          const h = hash(b, SAVE_SLOTS[slot]);
          if (h === slotHash[slot]) continue;
          slotHash[slot] = h;
          if (!title) feed.push("save_slot", { slot: String(slot), op: "saved" });
        }
      }
      // Loads: at the title or soon after, the saved block in work RAM becomes a copy of a slot.
      if (!loadedReported && sinceTitle <= LOAD_WINDOW) {
        const ram = hash(machine.ram, MAP.saved.addr);
        for (let slot = 0; slot < 2; slot++) {
          // Only a slot the game marks as in use (an unused one can equal blank memory).
          if (ram !== slotHash[slot] || (b[SLOT_FLAGS] & (1 << slot)) === 0 || b[SLOT_FLAGS] === 0xff) continue;
          loadedReported = true;
          feed.push("save_slot", { slot: String(slot), op: "loaded" });
          break;
        }
      }
    },
    reset() {
      style.reset();
      capture.reset();
      last = "";
      pictureDue = true;
      pictureMap = -1;
      sinceTitle = Infinity;
      loadedReported = false;
      wasTitle = false;
      readSlots();
    },
  };
}
