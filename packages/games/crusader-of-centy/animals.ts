import type { PanelLogic, PanelSetup } from "../../companion-kit/src/pagepanels.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { gameStyleFromEvent, type GameStyleView } from "../shared/gamestyle.ts";

// The inventory only holds animals on the bench. Moving one to a slot clears its bit.
// Number 16 changes form, with a separate row at the end of the cartridge table.
export function party(ram: Uint8Array) {
  const bench = u32(ram, 0xfe6e);
  const form = (id: number) => (id === 16 && (ram[0xc50e]! & 8) !== 0 ? 20 : id);
  const a = u16(ram, 0xfe72),
    b = u16(ram, 0xfe74);
  if (
    (bench & 31) !== 7 ||
    bench >= 1 << 20 ||
    (a && a === b) ||
    [a, b].some((id) => id !== 0 && (id < 6 || id > 19 || bench & (1 << id))) ||
    !u16(ram, 0xfe60)
  )
    return null;
  const ids = [a, b].filter(Boolean);
  for (let i = 6; i <= 19; i++) if (bench & (1 << i)) ids.push(i);
  return {
    a: form(a),
    b: form(b),
    ids: ids.map(form),
    cursor: form(u16(ram, 0xb648)),
    slot: u16(ram, 0xb646) === 1 ? u16(ram, 0xb64e) : -1,
  };
}

// Ability summaries in our own words, from RPGClassics' animal page
// (shrines.rpgclassics.com/genesis/centy/animals.shtml) and the game's manual.
// The number is the result of the cartridge lookup, not a second list of pairings.
const names = [
  "Mac",
  "Moa",
  "Inferno",
  "Chilly",
  "Flash",
  "Dippy",
  "Dodo",
  "Leviathan",
  "Wong",
  "Cecil",
  "Pieces",
  "Rio",
  "Batty",
  "Edgar",
  "Monarchy",
];
const actions = [
  "Press C to block",
  "Boost a partner",
  "Throw fire",
  "Throw ice",
  "Run faster",
  "Ride over hazards",
  "Hook a foe",
  "Faster sword",
  "Draw foes away",
  "Bounce off walls",
  "",
  "Make a platform",
  "Brief protection",
  "Hit nearby foes",
  "Steer a throw",
];
const effects = [
  "",
  "Press C to block",
  "Stronger fire throw",
  "Stronger ice throw",
  "Run at triple speed",
  "Hook a foe",
  "Triple sword speed",
  "Keep bouncing",
  "Keep steering",
  "Powerful ice throw",
  "Burns the foe over time",
  "Ice saps the foe over time",
  "Faster ride",
  "Steer in circles",
];
export function comboTable(rom: Uint8Array) {
  for (const offset of [0x32538, 0x3255c, 0x325e4, 0x32704]) {
    const t = rom.subarray(offset, offset + 256);
    if (t[18] === 1 && t[37] === 4 && t[255] === 0 && t[175] === 13 && t.every((v, i) => v <= 13 && t[(i % 16) * 16 + (i >> 4)] === v))
      return t;
  }
  return null;
}
export interface Pair {
  names: string[];
  action: string;
}
export interface Views {
  current: Pair | null;
  choices: Pair[];
  selected: string;
  gameStyle?: GameStyleView;
}
export const empty: Views = { current: null, choices: [], selected: "" };
export function openCompanion({ rom }: PanelSetup): PanelLogic<Views> {
  const table = rom && comboTable(rom);
  let settled = "",
    seen: number[][] = [],
    menu = false,
    last = -1,
    style: GameStyleView | null = null;
  function pair(ids: number[], known = true): Pair {
    const [a, b] = ids;
    const code = known && a && b ? table![(a - 5) * 16 + b - 5]! : 0;
    return {
      names: ids.map((id) => names[id - 6]!),
      action: !known
        ? ""
        : effects[code] ||
          ids
            .filter((id) => id !== 7 || ids.length === 1)
            .map((id) => actions[id - 6])
            .filter(Boolean)
            .join(" and "),
    };
  }
  return {
    event(ev) {
      if (ev.kind === "jump") {
        settled = "";
        seen = [];
        menu = false;
      }
      if (ev.kind === "panel_refresh" && "animals" in ev.fields) menu = ev.fields.animals === "1";
      style = gameStyleFromEvent(ev) ?? style;
    },
    observe(ram, frame) {
      if (frame !== undefined) {
        if (frame < last) {
          settled = "";
          seen = [];
          menu = false;
        }
        last = frame;
      }
      const view: Views = style ? { ...empty, gameStyle: style } : empty;
      const p = party(ram);
      if (!table || !p || !p.ids.length) {
        settled = "";
        seen = [];
        return view;
      }
      const { a, b, cursor, slot } = p;
      seen = seen.filter((ids) => ids.every((id) => p.ids.includes(id)));
      const active = [a, b].filter(Boolean);
      // Record only after two field observations. In-menu swaps may never be used.
      const field = !menu && u16(ram, 0xac00) !== 0 && u16(ram, 0xfe76) !== 0xffff && u16(ram, 0xfe76) !== 0;
      const previous = settled;
      settled = field ? active.join() : "";
      if (!menu && !field) return view;
      if (field && settled === previous && active.length === 2 && !seen[0]?.every((id) => active.includes(id))) {
        seen = [active, ...seen.filter((ids) => !ids.every((id) => active.includes(id)))];
      }
      // Compare both possible replacements while hovering. Narrow to the chosen slot
      // at the game's own prompt. Never expose an effect for a pair not yet equipped.
      const swapping = menu && p.ids.includes(cursor) && !active.includes(cursor);
      const keep = slot === 0 ? b : slot === 1 ? a : 0;
      const alternatives = seen.filter(
        (ids) =>
          !ids.every((id) => active.includes(id)) &&
          (swapping ? ids.includes(cursor) && ids.some((id) => (keep ? id === keep : active.includes(id))) : true),
      );
      return {
        ...view,
        current: active.length ? pair(active, active.length === 1 || seen.some((ids) => ids.every((id) => active.includes(id)))) : null,
        selected: swapping ? names[cursor - 6]! : "",
        choices: alternatives.slice(0, 2).map((ids) => pair(ids)),
      };
    },
  };
}
