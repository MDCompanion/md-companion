// What every panel of the companion's page is given, and small helpers they share. Browser
// only (served with its types stripped). The data comes from the host (host.ts) as a
// `PanelView` (from the log), journal lines, and a `LiveView` (the game now, gated): the types
// are in ../panels.ts, which is the contract. Nothing here reads the game or the cartridge.
//
// A panel is a module exporting `panel: Panel`. It draws into the element it is given, from the
// context only, and must never throw on odd data: page.ts catches anything thrown and shows a
// short "could not be drawn" note instead.
//
// Names come from the context; a panel never makes one up.

import type { JournalLine, LiveView, PanelView, Recap } from "../panels.ts";
import type { NameKind } from "../names.ts";
import { speakerName } from "../portraits.ts";
import { battleName, placeName, titled } from "../romdata.ts";

export type Layout = "roomy" | "wide" | "tall" | "single" | "handheld";

/** Why a panel is being drawn: new data from the log, a live update, new journal lines, or it was just shown. */
export type Why = "view" | "live" | "lines" | "show";

export interface PanelContext {
  view: PanelView;
  live: LiveView;
  lines: JournalLine[];
  layout: Layout;
  /** The game's name in small letters ("Huge Rat"), or a plain stand-in ("Item 12"). */
  name(kind: NameKind, index: number): string;
  /** True when the game's own name is known for this index. */
  hasName(kind: NameKind, index: number): boolean;
  /** A member's name (as the game holds it) or "Member n". */
  member(index: number): string;
  /** The player's own name for a map, or the place's. */
  mapLabel(map: number): string;
  /** The player's own name for a portrait, a member's name when known, or "Portrait n". */
  speaker(portrait: number | null): string;
  /** Saves the player's own name for a map, a portrait or the playthrough (empty clears it). */
  setLabel(what: "map" | "speaker" | "playthrough", index: number, label: string): Promise<boolean>;
}

const KIND_LABEL: Record<NameKind, string> = { item: "Item", class: "Class", spell: "Spell", ally: "Member", enemy: "Enemy" };

/** A view with nothing in it: before the host has sent one, and before a game is under way. */
export const emptyView = (): PanelView => ({
  version: 1,
  playthrough: "",
  label: "",
  roster: [],
  growth: {},
  storage: null,
  money: null,
  shops: [],
  battles: [],
  maps: [],
  labels: { map: {}, speaker: {} },
  names: { item: {}, class: {}, spell: {}, ally: {}, enemy: {} },
  recap: null,
  lineCount: 0,
  saves: [],
});

/**
 * The context both pages give a panel: names and labels from the view, saved through `setLabel`.
 * Before a game is under way (the title screen, or a page opened with no game) the panels get an
 * empty view and no lines, so they do not show the last session as if it were now; the names stay,
 * for the Last time card.
 */
export function panelContext(
  v: PanelView,
  live: LiveView,
  lines: JournalLine[],
  layout: Layout,
  setLabel: PanelContext["setLabel"],
): PanelContext {
  const idle = live.playing === false;
  return {
    view: idle ? emptyView() : v,
    live,
    lines: idle ? [] : lines,
    layout,
    name: (kind, index) => titled(v.names[kind]?.[index] ?? `${KIND_LABEL[kind]} ${index}`),
    hasName: (kind, index) => v.names[kind]?.[index] !== undefined,
    member: (index) => titled(v.roster.find((m) => m.index === index)?.name || v.names.ally?.[index] || `Member ${index}`),
    mapLabel: (map) => v.labels.map[map] ?? placeName(map),
    speaker: (portrait) => titled(speakerName(v, portrait)),
    setLabel,
  };
}

const SCENE_NAME: Record<string, string> = {
  exploring: "exploring",
  conversation: "talking",
  scripted: "a scene",
  menu: "menu",
  shop: "shop",
  church: "church",
  "battle-map": "battle",
  "battle-scene": "attack scene",
  transition: "",
  title: "title screen",
  "file-select": "title screen",
  opening: "opening",
};

/** Both pages' status line: where the game is, what it is doing ("" when not connected), the money. */
export function status(v: PanelView | null, live: LiveView): { where: string; scene: string; money: number | null } {
  const where = live.battle
    ? battleName(live.battle.index)
    : live.map !== null
      ? (v?.labels.map[live.map] ?? placeName(live.map))
      : v && v.playthrough && live.playing !== false
        ? "Last time's log"
        : "Waiting for the game";
  const kind = live.scene.split(" (")[0];
  const scene = !live.connected
    ? ""
    : kind === "battle-map" && live.battle && live.battle.turn !== null
      ? live.battle.turn & 0x80
        ? "enemy turn"
        : "ally turn"
      : (SCENE_NAME[kind] ?? "");
  // On the title and in the opening the money word already holds a figure (60 at power-on): show none until a game is under way.
  const started = !(kind === "title" || kind === "file-select" || kind === "opening");
  return { where, scene, money: started ? (live.money ?? v?.money ?? null) : null };
}

export interface Panel {
  /** Short id used in the page ("battle", "party" ...). */
  id: string;
  /** Tab label. */
  title: string;
  /** A small count for the tab, or "". */
  count?(ctx: PanelContext): string;
  render(body: HTMLElement, ctx: PanelContext, why: Why): void;
}

/**
 * Where map pictures come from. By default the host's address (host.ts draws them); the standalone
 * page (pagepanels.ts) draws them itself and sets `url`, which returns "" until a picture is ready
 * (the panel shows the grid of squares meanwhile).
 */
export const pictureSource: { url: ((map: number, squares: number) => string) | null } = { url: null };

/** Escapes text for HTML. */
export function esc(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** "3 min ago", "yesterday 14:05", from an ISO time; "" when unknown. */
export function when(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const s = Math.round((now - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  const d = new Date(t);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (s < 86400 && new Date(now).getDate() === d.getDate()) return `today ${hm}`;
  if (s < 2 * 86400) return `yesterday ${hm}`;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${hm}`;
}

/** Conditions worth a word, from a decoded condition (empty when none). */
export function conditions(
  c:
    | {
        stunned?: boolean;
        poisoned?: boolean;
        cursed?: boolean;
        confused?: boolean;
        asleep?: number;
        silenced?: number;
        slowed?: number;
        defenceUp?: number;
        attackUp?: number;
      }
    | null
    | undefined,
): string[] {
  if (!c) return [];
  const out: string[] = [];
  if (c.poisoned) out.push("poisoned");
  if (c.asleep) out.push("asleep");
  if (c.confused) out.push("confused");
  if (c.silenced) out.push("silenced");
  if (c.stunned) out.push("stunned");
  if (c.slowed) out.push("slowed");
  if (c.cursed) out.push("cursed");
  if (c.attackUp) out.push("attack up");
  if (c.defenceUp) out.push("defence up");
  return out;
}

// ---- Last time: the recap of the session before this one (both pages: page.ts and pagepanels.ts)

/** The recap opens by itself after this long away from the game. */
export const RECAP_AFTER_MS = 60 * 60 * 1000;

/** What a recap is remembered by once closed: the playthrough and the end of the session it sums up. */
export function recapKey(view: Pick<PanelView, "playthrough" | "recap"> | null | undefined): string {
  return view && view.recap ? `${view.playthrough}@${view.recap.to}` : "";
}

/** True when the recap should open by itself: there is one, an hour or more away, and this one was not closed already. */
export function recapDue(
  view: Pick<PanelView, "playthrough" | "recap"> | null | undefined,
  closedKey: string | null,
  afterMs = RECAP_AFTER_MS,
): boolean {
  const r = view?.recap;
  if (!r || !(r.awayMs >= afterMs)) return false;
  return recapKey(view) !== closedKey;
}

/** The names the recap needs. */
export type RecapNames = Pick<PanelContext, "member" | "mapLabel" | "speaker">;

function list<T>(v: T[] | null | undefined): T[] {
  return Array.isArray(v) ? v : [];
}

/** The recap's heading and lists (no close button: each page adds its own). Pure. */
export function recapHtml(r: Recap, names: RecapNames, lines: readonly JournalLine[], now = Date.now()): string {
  const items: string[] = [];
  const span = `${when(r.from, now)} to ${when(r.to, now)}`;
  if (list(r.battles).length)
    items.push(`Battles: ${r.battles.map((b) => `${esc(battleName(b.battleIndex))} (${esc(b.result)})`).join(", ")}`);
  if (list(r.joined).length) items.push(`Joined: ${r.joined.map((m) => esc(names.member(m))).join(", ")}`);
  if (list(r.levels).length) items.push(`Levels: ${r.levels.map((l) => `${esc(names.member(l.member))} to ${esc(l.level)}`).join(", ")}`);
  if (list(r.maps).length) items.push(`Places: ${r.maps.map((m) => esc(names.mapLabel(m))).join(", ")}`);
  if (r.saves) items.push(`Saved the game ${esc(r.saves)} time${r.saves === 1 ? "" : "s"}`);
  items.push(`${esc(r.lines)} lines of text read`);
  const last = list(r.lastLines)
    .map((s) => lines.find((l) => l.seq === s))
    .filter((l): l is JournalLine => !!l);
  return `<h2>Last time <span class="dim" style="font-weight:400;font-size:0.9rem">${esc(span)}</span></h2><ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>${last.length ? `<div class="dim" style="margin-top:6px">The last lines:</div><ul>${last.map((l) => `<li>${l.speaker !== null ? `<b>${esc(names.speaker(l.speaker))}:</b> ` : ""}${esc(l.text.replace(/\n/g, " "))}</li>`).join("")}</ul>` : ""}`;
}
