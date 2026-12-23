// The party list and ratios follow the cartridge's save routine at $2F30E.
// Field meanings checked against https://github.com/Dayset/RoPSegaMD16/blob/main/docs/save.md
import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { u16 } from "../shared/bytes.ts";
import { Stood, X, Y, type ExploredView } from "./panels.ts";

// Itinerary from the GameFAQs walkthrough, part one
// (gamefaqs.gamespot.com/genesis/586420-rings-of-power/faqs/13940/walkthrough).
// A reader ticks these off, never inferred from position.
export const errands = [
  "Follow the path to Mind.",
  "Meet Thalmus at the back of the academy.",
  "Visit Ak Thul in the temple for the tome.",
  "Return to Thalmus for your assignment.",
  "Pick up the map and Warn at the academy.",
];
// The save and restore loops use category 10 of the party inventory.
// Its eleven names follow the cartridge menu order. The leads follow The RPG Consoler's notes
// (allconsolerpgs.blogspot.com/2014/06/game-26-rings-of-power-genesis-every.html).
export const rings = [
  ["Will", "Ask about Keef in Thieves Haven."],
  ["Thought", "Start with Ak Thul in Mind."],
  ["Intuition", "Talk to El Gripa in the academy garden."],
  ["Division", "Ask about the sick king of Doggania."],
  ["Advancement", "Seek the queen of Richi."],
  ["Blood", "Visit the guildmaster in Blood."],
  ["Bile", "Find Curtis in Blood."],
  ["Mutation", "Ask in Kaos about the travelling woman."],
  ["Variation", "Look for a tower in the eastern desert."],
  ["Calling", "Ask Slice in Division about the waterfall."],
  ["Perfection", "Consult the university library."],
] as const;

export function ringFlags(ram: Uint8Array): number | null {
  const owner = u16(ram, 0x2b2);
  const record = 0x2b4 + owner * 0x34;
  // The party record owns the rings. Individual members have spells at the same offset.
  if (record + 0x34 > 0xe82 || (u16(ram, record) & 15) !== 1) return null;
  return ram[record + 46] | ((ram[record + 47] & 7) << 8);
}

function direction(ram: Uint8Array, flags: number | null) {
  if (flags === null) return "";
  const count = rings.filter((_, i) => flags & (1 << i)).length;
  if (count === rings.length) return "All eleven rings collected.";
  if (!count) {
    // The first lesson, tome and assignment change this field in order.
    const stage = ram[0xc33a] & 15;
    if (stage === 1)
      return u16(ram, X) === 117 && u16(ram, Y) === 113 ? "Find Thalmus at the back of the academy." : "Go to the academy in Mind.";
    if (stage === 3) return "Visit Ak Thul in the temple by the square.";
    if (stage === 7 && ram[0xc345] & 64) return "Take the tome back to Thalmus.";
    if (stage === 11) {
      if (!(ram[0xc340] & 64))
        return ram[0xc33e] & 1 ? "Open the chest in Thalmus’s room." : "Take the key beside the bed in Thalmus’s room.";
      if (!(ram[0x316] & 4)) return "Pick up Warn near the map chest.";
    }
  }
  const [name, lead] = rings.find((_, i) => !(flags & (1 << i)))!;
  return "Try " + name + " · " + lead;
}

type Point = { x: number; y: number };
export function partyRows(ram: Uint8Array) {
  const rows = [];
  for (let i = 0; i < 6; i++) {
    const id = u16(ram, 0xe82 + 2 * i);
    const a = 0x2b4 + id * 0x34;
    if (!id || a + 0x34 > 0xe82) continue;
    rows.push({
      slot: i + 1,
      xp: u16(ram, a + 26),
      health: u16(ram, a + 28),
      power: u16(ram, a + 30),
      maxHealth: u16(ram, a + 32),
      maxPower: u16(ram, a + 34),
    });
  }
  return rows;
}
export type Journey = ExploredView & {
  rings: number | null;
  goal: string;
  members: ReturnType<typeof partyRows>;
  pin: Point | null;
  done: boolean[];
};
export function bearing(from: Point, to: Point) {
  const dx = to.x - from.x,
    dy = to.y - from.y;
  return (
    [dx ? Math.abs(dx) + (dx > 0 ? " right" : " left") : "", dy ? Math.abs(dy) + (dy > 0 ? " down" : " up") : ""]
      .filter(Boolean)
      .join(", ") || "Here"
  );
}
export function openJourney({ kept, keep }: PanelSetup): PanelLogic<Journey> {
  const stood = new Stood();
  stood.load(kept["explored.json"]);
  const saved = kept["marker.json"] as Point | undefined;
  let pin = saved && Number.isInteger(saved.x) && Number.isInteger(saved.y) && stood.has(saved.x, saved.y) ? saved : null;
  let here: Point | null = null;
  const checks = kept["errands.json"];
  let done = errands.map((_, i) => Array.isArray(checks) && checks[i] === true);
  return {
    observe(ram) {
      stood.observe(ram);
      if (stood.changed) {
        keep("explored.json", stood.save());
        stood.changed = false;
      }
      const view = stood.view();
      here = view.party;
      const flags = view.on ? ringFlags(ram) : null;
      return { ...view, rings: flags, goal: direction(ram, flags), members: view.on ? partyRows(ram) : [], pin, done };
    },
    act(a) {
      if (!here) return;
      if (a === "pin" || a === "clear") {
        pin = a === "pin" ? here : null;
        keep("marker.json", pin);
      }
      if (typeof a === "number" && Number.isInteger(a) && a >= 0 && a < done.length) {
        done = done.map((v, i) => (i === a ? !v : v));
        keep("errands.json", done);
      }
    },
  };
}
