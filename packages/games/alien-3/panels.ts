import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import {
  ART_STORE_KEY,
  ART_SCENE_EVENT,
  artMapWatch,
  artPictureFromEvent,
  rememberArtPicture,
  cramBrightnessSum,
  pictureViewFromEvent,
  screenRect,
  type PictureView,
} from "../shared/artmap.ts";
import { Explored, viewCells } from "../shared/explored.ts";
import { u16 as w, u32 } from "../shared/bytes.ts";
import { layout, block, marks, status, KINDS, type Kind, type Level, type Mark } from "./level.ts";
import { type GameStyleView, gameStyleFromEvent } from "../shared/gamestyle.ts";
import { playing, differences } from "./wideview.ts";

// Send an atlas of the cartridge's foreground blocks once. Only the observer
// puts them in level order, so the panel never receives an unseen layout.
export const watch = artMapWatch(
  {
    areaSize: () => [256, 256],
    areaKey: (_rom, r) => String(w(r, 0x812)),
    inPlay: (m) => {
      const l = layout(m.ram);
      return !!l && playing(m, l);
    },
    prepare: (m) => {
      const l = layout(m.ram);
      return !!l && !differences(m, l, 0, 0);
    },
    // Entry seven pulses in levels 13 through 16 even while standing still.
    settleSum: (c) => cramBrightnessSum(c) - cramBrightnessSum(c, 7),
    cell: (rom, r, _plane, x, y) => w(rom, u32(r, 0x83c) + ((y >> 1) * 16 + (x >> 1)) * 8 + (y & 1) * 4 + (x & 1) * 2),
  },
  { rowsPerFrame: 32 },
);

type Status = NonNullable<ReturnType<typeof status>>;
export type Views = {
  status: Status | null;
  hidden: boolean;
  key: string;
  stored: boolean;
  columns: number;
  rows: number;
  cells: string;
  /** What the Map marks: only on seen ground while the unexplored is hidden, and not the kinds turned off in the Key. */
  marks: Mark[];
  /** How many of each kind the Key lists: those on seen ground while the unexplored is hidden, all when it is shown. */
  counts: Record<Kind, number>;
  /** The kinds turned off in the Key. */
  off: Kind[];
  exit: boolean;
  gameStyle: GameStyleView | null;
};
export const CHOICE = "unexplored";
/** An action that turns one kind of mark on or off: KEY + the kind. */
export const KEY = "key:";
const record = "rescue-map.json";
export function visibleGrid(r: Uint8Array, l: Level, seen: Explored, hidden: boolean) {
  const marks = seen.grid(l.level + l.layer)?.cells;
  const columns = l.width * 2,
    rows = l.height * 2;
  const cells = new Uint16Array(columns * rows);
  for (let y = 0, i = 0; y < rows; y++)
    for (let x = 0; x < columns; x++, i++) {
      if (!hidden || marks?.[i]) cells[i] = 256 + block(r, l, x >> 1, y >> 1);
      else cells[i] = 32;
    }
  // A space is fog. Each other character selects a block in the atlas.
  return String.fromCharCode(...cells);
}
// While the unexplored ground is hidden, so is what stands on it.
export function seenMarks(points: Mark[], l: Level, seen: Explored, hidden: boolean) {
  if (!hidden) return points;
  const marks = seen.grid(l.level + l.layer)?.cells;
  return points.filter(
    ([, x, y]) => x >= 0 && y >= 0 && x < l.width * 16 && y < l.height * 16 && marks?.[(y >> 3) * l.width * 2 + (x >> 3)],
  );
}

export async function observer(store: PanelStore): Promise<PageObserver<Views>> {
  let hidden = true,
    seen = new Explored(),
    off: Kind[] = [];
  try {
    const bytes = await store.get(record);
    if (bytes) {
      const saved = JSON.parse(new TextDecoder().decode(bytes));
      hidden = saved.hidden !== false;
      seen = Explored.decode(saved.seen);
      off = Array.isArray(saved.off) ? KINDS.filter((k) => saved.off.includes(k)) : [];
    }
  } catch {
    /* Start with a covered map if the record is unreadable. */
  }
  let scene = "",
    built = "",
    key = "",
    stored = "",
    ram: Uint8Array | null = null;
  let picture: PictureView | null = null;
  let gameStyle: GameStyleView | null = null;
  let dirty = false;
  function save() {
    if (!dirty) return;
    dirty = false;
    const data = new TextEncoder().encode(JSON.stringify({ hidden, off, seen: seen.encode() }));
    void store.set(record, data).catch(() => {
      dirty = true;
    });
  }
  return {
    take(_frame, now, events) {
      for (const e of events) {
        picture = pictureViewFromEvent(e) ?? picture;
        gameStyle = gameStyleFromEvent(e) ?? gameStyle;
        if (e.kind === ART_SCENE_EVENT) scene = e.fields.on === "1" ? e.fields.key : "";
        const atlas = artPictureFromEvent(e);
        if (!atlas) continue;
        built = e.fields.areaKey;
        key = atlas.key;
        rememberArtPicture(key, atlas.bytes);
        void store
          .set(ART_STORE_KEY, atlas.bytes)
          .then(() => {
            if (key === atlas.key) stored = key;
          })
          .catch(() => {});
      }
      if (!now) return;
      ram = now;
      const l = layout(now);
      if (!l || String(l.level) !== scene) return;
      const view = screenRect(w(now, 0x81c), w(now, 0x820), picture);
      const rect = viewCells(view.x, view.y, l.width * 2, l.height * 2, view.width, view.height);
      if (rect && seen.mark(l.level + l.layer, l.width * 2, l.height * 2, rect)) dirty = true;
    },
    act(action) {
      const kind = typeof action === "string" && action.startsWith(KEY) ? KINDS.find((k) => KEY + k === action) : undefined;
      if (kind) off = off.includes(kind) ? off.filter((k) => k !== kind) : [...off, kind];
      else if (action === CHOICE) hidden = !hidden;
      else return;
      dirty = true;
      save();
    },
    views() {
      save();
      const l = ram && layout(ram);
      const s = ram && l && scene === String(l.level) ? status(ram) : null;
      const art = s && scene === built ? key : "";
      const found = (l && s && marks(ram!)) || [];
      const seenNow = l ? seenMarks(found, l, seen, hidden) : [];
      // The Key counts only what the map may show, so the fog keeps its secrets.
      const counts = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number>;
      for (const [k] of seenNow) counts[k]++;
      return {
        status: s,
        hidden,
        key: art,
        stored: !!art && art === stored,
        columns: l ? l.width * 2 : 0,
        rows: l ? l.height * 2 : 0,
        cells: ram && l && art ? visibleGrid(ram, l, seen, hidden) : "",
        marks: seenNow.filter(([k]) => !off.includes(k)),
        counts,
        off,
        // Status's Exit row knows the level has one even before it is seen.
        exit: found.some(([k]) => k === "exit"),
        gameStyle,
      };
    },
    close: save,
  };
}
