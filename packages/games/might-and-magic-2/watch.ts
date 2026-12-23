// The walk of the party, watched at every frame the game runs, for the record of walked squares
// (walks.ts). It only looks at the machine, and it runs where the game runs: work RAM reaches the
// companion every few frames at best, and every 32nd at eight times the speed.
//
// Every run of play has a name of its own, a random one, and saved states and Rewind carry it
// (WatchFeed.adopt). A run goes on without a break: a new one begins with a loaded state, a rewind,
// power-on, the main menu, and a game begun or loaded there. So a state's name and its frame number,
// which is part of it too, say for certain which walk it came from and how far that had come.
//
// A rewind runs one frame more than it goes back, with no button held (player/rewindcontrol.ts).
// A frame begins with the vertical interrupt; the hook there tells such a frame from none.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { hashBytes } from "../shared/fog.ts";
import { u32 } from "../shared/bytes.ts";
import { layoutChecked } from "./layout.ts";
import { PARTY, RECORD_BYTES, areaOf, calendarOf, isDemo, partyView } from "./panels.ts";
import { isTown } from "./places.ts";
import { MENU_AREA, X, Y, clockOf, factsOf, saveKey } from "./visits.ts";
import { boxOpen } from "./walk.ts";

/** The one kind of event sent. `fields.did`: run (a new one begins) or look (something changed). */
export const WALK = "mm2_walk";

/** The game's vertical interrupt, from the ROM's own table. */
const INTERRUPT = 0x78;
/** A member's name and place in the party. */
const WHO = 16;
const MEMBERS = 8;
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Whether a name is one of these runs': a state from before this record has another, or none. */
export const isRunName = (tag: string): boolean => /^mm2[\w-]{15}$/.test(tag);
const newName = (): string => "mm2" + Array.from(crypto.getRandomValues(new Uint8Array(15)), (n) => LETTERS[n & 63]).join("");

/** The main menu, or the title's demonstration. */
const inMenu = (ram: Uint8Array): boolean => areaOf(ram) === MENU_AREA || isDemo(ram);

export function walkWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  /** The last frame seen. */
  let last = -1;
  /** What was seen then: the clock, the square, the people; and whether it was a map with the party in it. */
  let clock = -1;
  let place = -1;
  let who = "";
  let ok = false;
  let menu = false;
  /** The next place seen is the first of its run: what a save would hold there is told with it. */
  let first = true;
  let key = "";
  /** Another moment is in the machine: the frame it is from, and who stands where. Its name is known at the next frame. */
  let back: { to: number; at: Record<string, string> } | null = null;
  /** The frame under way began after this one; until `afterFrame` has seen it. */
  let drawn: number | null = null;
  const names = new Uint8Array(MEMBERS * WHO);
  machine.onExec(u32(machine.rom, INTERRUPT), () => {
    drawn = machine.frame;
  });
  const people = (ram: Uint8Array): string => {
    for (let i = 0; i < MEMBERS; i++) names.set(ram.subarray(PARTY + i * RECORD_BYTES, PARTY + i * RECORD_BYTES + WHO), i * WHO);
    return hashBytes(names);
  };
  const placeOf = (ram: Uint8Array): number => areaOf(ram) * 256 + (ram[Y] & 15) * 16 + (ram[X] & 15);
  /** The square and who stands there, when a map with the party in it is on screen. */
  const stand = (ram: Uint8Array): Record<string, string> | null => {
    const party = !inMenu(ram) && layoutChecked(ram, machine.rom) && calendarOf(ram) ? partyView(ram) : [];
    if (!party.length) return null;
    const facts = factsOf(ram, party);
    return {
      square: String(facts.square),
      party: facts.party.join("\n"),
      day: String(facts.day),
      ...(facts.fresh ? { fresh: "1" } : {}),
    };
  };
  const here = (to: number) => ({
    to,
    at: { clock: String(clockOf(machine.ram)), place: String(placeOf(machine.ram)), ...stand(machine.ram) },
  });
  const send = (did: string, fields: Record<string, string>) =>
    feed.push(WALK, { did, at: String(machine.frame), clock: String(clock), place: String(place), ...fields });
  /** A new run begins; one that goes back tells the name it came with, the frame, and who stood where. */
  const begin = (how: "on" | "back" | "menu" | "cartridge", from: Record<string, string> = {}) => {
    const tag = newName();
    feed.adopt?.(tag);
    send("run", { how, tag, ...from });
    ok = false;
    first = true;
    key = "";
  };
  if (machine.frame > 0) back = here(machine.frame);

  return {
    afterFrame() {
      const { ram } = machine;
      drawn = null;
      const before = clock;
      const was = `${clock} ${place} ${who}`;
      [clock, place, who] = [clockOf(ram), placeOf(ram), people(ram)];
      let changed = `${clock} ${place} ${who}` !== was;
      // Frames nobody saw are nobody's run.
      const seen = last >= 0 && machine.frame === last + 1;
      last = machine.frame;
      if (back) begin("back", { ...back.at, from: feed.tag ?? "", to: String(back.to) });
      else if (!seen) begin("on");
      const fresh = !!back || !seen;
      back = null;
      if (fresh) changed = true;
      let standing: Record<string, string> | null = null;
      if (changed || !ok) {
        const wasMenu = menu;
        menu = inMenu(ram);
        if (menu) {
          if (!wasMenu || fresh) begin("menu");
          return;
        }
        standing = stand(ram);
        if (!standing) {
          ok = false;
          // The main menu is left, and the game begun or loaded there not on screen yet: still the menu's.
          menu = wasMenu && !fresh;
          if (changed && !menu) send("look", {});
          return;
        }
        // Back in time with no jump: the game itself loaded its save.
        if ((wasMenu && !fresh) || (!fresh && clock < before)) begin("cartridge");
        ok = true;
      }
      const box = boxOpen(ram) && isTown(areaOf(ram));
      const sum = box || first ? saveKey(ram) : "";
      if (!changed && !first && sum === key) return;
      key = sum;
      first = false;
      send("look", {
        ...(standing ?? stand(ram)),
        ...(sum ? { key: sum } : {}),
        ...(box ? { box: "1" } : {}),
      });
    },
    reset() {
      // A rewind has run one frame since the moment it went back to.
      back = here(drawn !== null && drawn === machine.frame - 1 ? drawn : machine.frame);
      drawn = null;
    },
  };
}
