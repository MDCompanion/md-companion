// Fantastic Dizzy's panels: a status card and a map of the screens visited, on the page host, the
// second screen and the over layer. A PagePanels.open companion (companion.ts): work RAM in, views
// out, the screens visited kept as "visited.json" and the reveal level as "settings.json" in the
// game's companion storage.
//
// Each tap asks about one carried item. Off is the default. Full help is an
// explicit setting. The map follows Dizzy until the player chooses a place.
import { button, pinList, pinName, statusPanel } from "./pack.ts";
export { statusPanel } from "./pack.ts";
import { packName } from "./clues.ts";
import type { PagePanel, PagePanels, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { AREA_HEIGHT, artFromKept, drawArt } from "../art.ts";
import { AREA_NAMES, REVEAL_LEVELS, SCREEN, openCompanion } from "../companion.ts";
import type { DizzyViews, RevealLevel } from "../companion.ts";
import { el } from "../../shared/dom.ts";
import { look } from "./panelstyle.ts";

export const STYLE = `
  .dizzy { --line: var(--gs-box,#ad8540); --ink: var(--gs-text,#f5df9c); --paper: var(--gs-back,#171e29);
    --space: calc(var(--mm) * 1.5); display:flex; flex-direction:column; gap:var(--space); height:100%; width:100%; overflow:auto;
    font-size:calc(var(--mm)*4); line-height:1.25; color:#eef1fa; overflow-wrap:anywhere; }
  .dizzy *, .dizzy { box-sizing:border-box; }
  .dizzy > * { flex:none; min-width:0; }
  .dizzy .row, .dizzy .actions { display:flex; gap:var(--space); align-items:center; justify-content:space-between; }
  .dizzy .actions { margin-top:auto; flex-wrap:wrap; }
  .dizzy .actions > button { flex:1 1 auto; }
  .dizzy .big, .dizzy .slot, .dizzy .name { color:var(--ink); font-size:calc(var(--mm)*5); }
  .dizzy .note { color:#bdcce1; }
  .dizzy button { min-height:calc(var(--mm)*12); min-width:calc(var(--mm)*12); border:2px solid #67728b;
    border-radius:calc(var(--mm)*1.3); background:#242d40; color:#f7fafc; font:inherit;
    padding:0 var(--space); cursor:pointer; overflow-wrap:anywhere; }
  .dizzy button:disabled { opacity:1; cursor:default; }
  .dizzy button:focus-visible { outline:calc(.5*var(--mm)) solid var(--ink); outline-offset:calc(-.8*var(--mm)); }
  .dizzy button:active:not(:disabled) { box-shadow:inset 0 0 0 var(--mm) var(--line); }
  .dizzy button[aria-pressed=true], .dizzy button.on { color:var(--paper); background:var(--ink); }
  .dizzy .stats { display:grid; grid-template-columns:auto 1fr; align-items:center; gap:var(--mm); }
  .dizzy .lives, .dizzy .stars { font-size:calc(var(--mm)*5); }
  .dizzy .stars { text-align:right; }
  .dizzy .meter { grid-column:1/-1; display:flex; align-items:center; gap:var(--space); }
  .dizzy .bar { flex:1; height:calc(var(--mm)*3.6); outline:2px solid currentColor; outline-offset:-1px; }
  .dizzy .bar > div { height:100%; background:#e0b040; }
  .dizzy .danger .bar > div { background:#e06541; }
  .dizzy .danger > span:first-child { background:#a03324; color:white; padding:0 var(--mm); }
  .dizzy .pack { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:var(--space); }
  .dizzy .pack button { position:relative; display:flex; flex-direction:column; align-items:center; justify-content:flex-start;
    line-height:1.25; gap:var(--space); padding:calc(2*var(--mm)) var(--mm); border-width:calc(.45*var(--mm)); }
  .dizzy .pack .active { border-color:var(--ink); box-shadow:inset 0 0 0 calc(.55*var(--mm)) var(--line); }
  .dizzy .badge { display:grid; place-items:center; position:absolute; left:var(--mm); top:var(--mm);
    width:calc(6*var(--mm)); height:calc(6*var(--mm)); border-radius:50%; }
  .dizzy .active .badge { color:var(--paper); background:var(--ink); }
  .dizzy .illustration { display:grid; place-items:center; flex:none; width:calc(var(--mm)*16); height:calc(var(--mm)*16); }
  .dizzy .icon { image-rendering:pixelated; width:100%; height:100%; }
  .dizzy .pack .item-name { display:block; max-width:100%; margin:auto 0; }
  .dizzy .details { display:flex; flex-direction:column; gap:var(--mm); }
  .dizzy .details:not(.library) { flex:1 1 auto; min-height:calc(var(--mm)*9); overflow:auto; }
  .dizzy.narrow .details:not(.library) { font-size:var(--gs-small,inherit); }
  .dizzy .library { overflow-y:auto; flex:1 1 auto; min-height:calc(var(--mm)*12); }
  .dizzy .entry { border-top:2px solid var(--line); padding:var(--space) 0; }
  .dizzy .entry .note { margin-bottom:var(--mm); }
  .dizzy .answer, .dizzy .practice { border-block:calc(.5*var(--mm)) double var(--line); padding:calc(3*var(--mm)) var(--mm); }
  .dizzy.narrow { --space:var(--mm); }
  .dizzy.narrow .pack { grid-template-columns:minmax(0,1fr); }
  .dizzy.narrow .pack button { flex-direction:row; text-align:left; gap:var(--mm); padding:0 var(--mm); }
  .dizzy.narrow .badge { position:static; flex:none; }
  .dizzy.narrow .illustration, .dizzy.short .illustration { width:calc(10*var(--mm)); height:calc(10*var(--mm)); }
  .dizzy.narrow .actions button { padding:0 var(--mm); }
  .dizzy.short { --space:calc(.7*var(--mm)); }
  .dizzy.short.status .pack { order:-2; }
  .dizzy.short.status .pack ~ .actions { order:-1; margin-top:0; }
  .dizzy .location { color:var(--ink); border-top:2px solid var(--line); padding-top:var(--mm); }
  .dizzy .subject { display:flex; gap:calc(var(--mm)*2); align-items:center; }
  .dizzy .subject .illustration { width:calc(var(--mm)*21); height:calc(var(--mm)*21); }
  .dizzy.short .stats { order:-1; grid-template-columns:auto auto 1fr; gap:var(--space); }
  .dizzy.short .meter { grid-column:auto; }
  .dizzy.short .count { display:none; }
  .dizzy.short .lives, .dizzy.short .stars { display:flex; align-items:center; gap:calc(var(--mm)*.5); }
  .dizzy.short .lives::before, .dizzy.short .stars::before { content:''; width:calc(var(--mm)*4); height:calc(var(--mm)*4); background:currentColor; }
  .dizzy.short .lives::before { clip-path:polygon(50% 23%,70% 6%,90% 6%,100% 25%,100% 45%,50% 100%,0 45%,0 25%,10% 6%,30% 6%); }
  .dizzy.short .stars::before { clip-path:polygon(50% 0,62% 35%,100% 35%,70% 58%,80% 96%,50% 74%,20% 96%,30% 58%,0 35%,38% 35%); }
  /* The second tap at the same place cannot advance both steps. */
  .dizzy .actions > button.next { flex:0 0 48%; margin-left:auto; }
  .dizzy .actions.deliberate > button.next { margin:0 auto 0 0; }
  .dizzy.short .subject .illustration { width:calc(var(--mm)*10); height:calc(var(--mm)*10); }
  .dizzy.short .details:not(.library) { flex:none; min-height:0; }
  .dizzy .scroller { overflow-x:auto; overflow-y:hidden; max-width:100%; touch-action:pan-x; scrollbar-width:none; }
  .dizzy .overview { display:block; cursor:pointer; touch-action:none; }
  .dizzy .picture { display:block; image-rendering:pixelated; margin:auto; }
  .dizzy .arealist { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,calc(var(--mm)*55)),1fr)); gap:var(--mm); max-height:32%; overflow-y:auto; }
  .dizzy .arealist button { line-height:1.1; }
  .dizzy.map .row { gap:var(--mm); }
  .dizzy.map .row button { flex:1 1 auto; padding:0 var(--mm); }
  .dizzy.map .notes { max-height:18%; overflow-y:auto; }
  .dizzy [hidden] { display:none !important; }
`;

/** A shortcut for toggling hints never enables global answers. */
export function nextReveal(level: RevealLevel): RevealLevel {
  return level === "off" ? "hints" : "off";
}

/** The status card's lines, plain (also what a test reads). */
export function statusLines(v: DizzyViews): {
  lives: string;
  bar: string;
  stars: string;
  items: { name: string; help: string; here: boolean }[];
  reveal: string;
} {
  const label = REVEAL_LEVELS.find((l) => l.value === v.reveal)?.label ?? "Off";
  return {
    lives: `Lives ${v.lives}`,
    bar: `Bar ${v.damage} of ${v.damageMax}: damage (in the water, air)`,
    stars: `Stars ${v.starsTotal - v.starsLeft} of ${v.starsTotal}`,
    items: v.carried.map((c) => ({ name: c.name, help: c.help, here: c.here })),
    reveal: `Item help: ${label}`,
  };
}

export function mapNotes(views: DizzyViews): string {
  return views.map?.lying.length ? `Lying here (green): ${views.map.lying.map((t) => t.name).join(", ")}.` : "";
}

/** What the map draws: the area on show (Dizzy's, or one visited earlier that the player picked). */
export interface MapPlan {
  area: number;
  name: string;
  /** True when it is the area Dizzy is in (his mark, the things lying there, the game's screen). */
  here: boolean;
  width: number;
  height: number;
  picture: string | null;
  /** Screens ([column, row]) drawn dark: those not visited when Unexplored is Hidden, else none. */
  hidden: number[];
  dizzy: { x: number; y: number } | null;
  screenX: number | null;
}

/** The plan for the area on show; `looking` is an area the player picked, or null to follow Dizzy. */
export function mapPlan(views: DizzyViews, looking: number | null): MapPlan | null {
  const m = views.map;
  if (!m) return null;
  const other = looking !== null && looking !== m.area ? views.areas.find((a) => a.area === looking) : undefined;
  const area = other ?? { area: m.area, name: m.name, cells: m.cells, width: m.width, height: m.height, picture: m.picture };
  const screens = Math.ceil(area.width / SCREEN.width);
  const seen = new Set(area.cells.filter((c) => c[1] === 0).map((c) => c[0]));
  const hidden = views.unexplored === "hidden" ? Array.from({ length: screens }, (_, i) => i).filter((i) => !seen.has(i)) : [];
  return {
    area: area.area,
    name: area.name,
    here: !other,
    width: area.width,
    height: area.height,
    picture: area.picture,
    hidden,
    dizzy: other ? null : { x: m.x, y: m.y },
    screenX: other ? null : m.screenX,
  };
}

/** CSS pixels per area pixel for the big picture: one screen (320) across the panel at most, and the room's height. */
export function mapScale(roomWidth: number, roomHeight: number): number {
  return Math.max(0.25, Math.min(roomWidth / SCREEN.width, roomHeight / AREA_HEIGHT));
}

// ---- the area pictures, drawn once each from the kept record (companion.ts keeps "area-N.json")
const pictures = new Map<string, HTMLCanvasElement>();
const loading = new Set<string>();
const triedAt = new Map<string, number>();
const RETRY_MS = 1500;

function pictureFor(name: string, tools: PanelTools | undefined): HTMLCanvasElement | null {
  const have = pictures.get(name);
  if (have) return have;
  const store = tools?.store;
  if (!store || loading.has(name) || Date.now() - (triedAt.get(name) ?? 0) < RETRY_MS || typeof document === "undefined") return null;
  loading.add(name);
  triedAt.set(name, Date.now());
  void (async () => {
    try {
      const bytes = await store.get(name);
      const art = bytes ? artFromKept(JSON.parse(new TextDecoder().decode(bytes))) : null;
      if (!art) return; // not written yet: tried again a moment later
      const pic = drawArt(art, BACKDROP);
      const canvas = document.createElement("canvas");
      canvas.width = pic.width;
      canvas.height = pic.height;
      canvas.getContext("2d")!.putImageData(new ImageData(pic.rgba, pic.width, pic.height), 0, 0);
      pictures.set(name, canvas);
      tools?.redraw();
    } catch {
      // No picture this time: the screens stand in, and it is tried again.
    } finally {
      loading.delete(name);
    }
  })();
  return null;
}

/** Where plane A is clear (plane B and the sky in the game): a dark blue, so the rooms stand out. */
const BACKDROP: [number, number, number] = [24, 30, 48];

/** The panel's own state, per drawn box: the area the player picked, and when they last scrolled by hand. */
interface MapState {
  looking: number | null;
  centre: number | null;
  drawer: "places" | "finds" | null;
  focus?: string;
  revision?: number;
  setScroll: number;
  views: DizzyViews | null;
  tools?: PanelTools;
  scale: number;
}
const mapStates = new WeakMap<HTMLElement, MapState>();

function drawMap(box: HTMLElement, views: DizzyViews, size: PanelSize, tools: PanelTools | undefined): void {
  const st = mapStates.get(box)!;
  const part = <T extends HTMLElement>(sel: string) => box.querySelector<T>(sel)!;
  const name = part(".name");
  const fog = part<HTMLButtonElement>(".fog");
  const over = part<HTMLCanvasElement>(".overview");
  const scroller = part(".scroller");
  const big = part<HTMLCanvasElement>("canvas.picture");
  const list = part(".arealist");
  const notes = part(".notes");
  const focus = views.focus;
  const id = focus && focus.kind + focus.index;
  if (
    id !== st.focus ||
    st.revision !== views.revision ||
    !views.map ||
    (st.looking !== null && !views.areas.some((a) => a.area === st.looking))
  ) {
    st.looking = focus?.area ?? null;
    st.centre = focus ? focus.x + 8 : null;
    st.focus = id;
    st.revision = views.revision;
    st.drawer = null;
  }
  const plan = mapPlan(views, st.looking);
  for (const e of [part(".row"), over, scroller, list]) e.hidden = !plan;
  name.textContent = !plan
    ? (views.practice ?? "The map follows Dizzy during the adventure.")
    : focus
      ? pinName(focus)
      : !plan.here
        ? plan.name
        : "";
  name.hidden = !name.textContent;
  notes.textContent =
    plan?.here && views.reveal === "full"
      ? [
          views.map?.stars?.length ? views.map.stars.length + (views.map.stars.length === 1 ? " star marked" : " stars marked") : "",
          mapNotes(views),
        ]
          .filter(Boolean)
          .join(". ")
      : "";
  notes.hidden = !notes.textContent;
  if (!plan) return;
  const narrow = size.width < size.mm * 107;
  const short = size.height < size.mm * 66;
  box.classList.toggle("narrow", narrow);
  box.classList.toggle("short", short);
  fog.textContent = narrow ? "Fog" : views.unexplored === "hidden" ? "Fog on" : "Fog off";
  fog.setAttribute("aria-pressed", String(views.unexplored === "hidden"));
  fog.title = views.unexplored === "hidden" ? "Show unexplored screens" : "Hide unexplored screens";
  for (const drawer of ["places", "finds"]) part("." + drawer).setAttribute("aria-pressed", String(st.drawer === drawer));
  list.hidden = !st.drawer;
  const listKey = JSON.stringify([st.drawer, views.areas.map((a) => a.area), plan.area, views.pins]);
  if (list.dataset.key !== listKey) {
    list.dataset.key = listKey;
    list.replaceChildren();
    if (st.drawer === "places") {
      for (const a of views.areas) {
        const b = el("button", a.area === plan.area ? "on" : "", a.name);
        b.type = "button";
        b.dataset.area = String(a.area);
        list.append(b);
      }
    } else if (st.drawer === "finds")
      pinList(list, views.pins, (pin) => {
        st.drawer = null;
        st.focus = undefined;
        st.tools?.act({ type: "locate", kind: pin.kind, index: pin.index });
      });
    if (st.drawer !== "finds") list.scrollTop = 0;
  }
  const pic = plan.picture ? pictureFor(plan.picture, tools) : null;
  const w = plan.width || SCREEN.width * Math.max(1, ...(views.areas.find((a) => a.area === plan.area)?.cells ?? []).map((c) => c[0] + 1));
  const h = plan.height || AREA_HEIGHT;
  // Keep the strip and the large neighbourhood separate. A small house
  // already fits in the detailed view and needs no second copy.
  const roomWidth = Math.floor(Math.min(size.width, box.clientWidth || size.width));
  const gap = Number.parseFloat(getComputedStyle(box).rowGap) || 0;
  const used = [name, part(".row"), list, notes].reduce((n, e) => n + (e.hidden ? 0 : e.offsetHeight + gap), 0);
  const room = Math.max(48, size.height - used - 3);
  over.hidden = w <= SCREEN.width * 2 || room < size.mm * 32 || w * mapScale(roomWidth, room) <= roomWidth;
  const overHeight = over.hidden ? 0 : Math.floor(Math.max(12 * size.mm, Math.min(room * 0.24, (roomWidth * h) / w)));
  const scale = mapScale(roomWidth, room - (over.hidden ? 0 : overHeight + gap));
  st.scale = scale;
  // The big picture: drawn at the area's own pixels, shown at `scale`.
  if (big.width !== w) big.width = w;
  if (big.height !== h) big.height = h;
  big.style.width = `${Math.round(w * scale)}px`;
  big.style.height = `${Math.round(h * scale)}px`;
  scroller.style.height = `${Math.round(h * scale)}px`;
  const ctx = big.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  if (pic) ctx.drawImage(pic, 0, 0);
  else {
    // No picture yet (or no ROM): the screens visited as blocks.
    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#3a5a8a";
    const plain = plan.here ? views.map!.cells : (views.areas.find((a) => a.area === plan.area)?.cells ?? []);
    for (const [c] of plain) ctx.fillRect(c * SCREEN.width + 2, 2, SCREEN.width - 4, h - 4);
  }
  ctx.fillStyle = "#06070a";
  for (const c of plan.hidden) ctx.fillRect(c * SCREEN.width, 0, SCREEN.width, h);
  const px = 1 / scale;
  if (plan.here) {
    const m = views.map!;
    ctx.fillStyle = "rgba(224, 176, 64, 0.55)";
    for (const s of m.spots) ctx.fillRect(s.x, s.y, s.width, s.height);
    const dot = Math.max(6, 8 * px);
    ctx.fillStyle = "#5fd08a";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1.5 * px;
    for (const t of m.lying) {
      ctx.fillRect(t.x - dot / 2, t.y - dot / 2, dot, dot);
      ctx.strokeRect(t.x - dot / 2, t.y - dot / 2, dot, dot);
    }
    ctx.fillStyle = "#fff2a6";
    for (const star of m.stars ?? []) {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const angle = (i * Math.PI) / 5 - Math.PI / 2;
        const length = i % 2 ? dot * 0.55 : dot * 1.2;
        ctx.lineTo(star.x + 8 + Math.cos(angle) * length, star.y + 8 + Math.sin(angle) * length);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    }
    if (plan.dizzy) {
      const r = Math.max(10, 14 * px);
      ctx.lineWidth = Math.max(6, 10 * px);
      ctx.strokeStyle = "#000";
      ctx.beginPath();
      ctx.arc(plan.dizzy.x, plan.dizzy.y - r, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = Math.max(3, 6 * px);
      ctx.strokeStyle = "#fff";
      ctx.stroke();
    }
  }
  // A remembered drop uses a diamond, distinct from Dizzy's ring and
  // from Full help's square markers. Only a requested star gets a pin.
  for (const pin of views.pins) {
    const selected = focus?.kind === pin.kind && pin.index === focus.index;
    if (pin.area !== plan.area || (pin.kind === "star" && !selected)) continue;
    const x = pin.x + 8,
      y = pin.y + 8;
    const r = Math.max(7, 10 * px);
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.closePath();
    ctx.fillStyle = "#ffc541";
    ctx.fill();
    ctx.strokeStyle = "#201108";
    ctx.lineWidth = 3 * px;
    ctx.stroke();
    if (selected) {
      ctx.strokeStyle = "#fff9cc";
      ctx.lineWidth = 2 * px;
      ctx.strokeRect(x - r * 1.4, y - r * 1.4, r * 2.8, r * 2.8);
    }
  }
  const target = st.centre ?? plan.dizzy?.x ?? 0;
  scroller.scrollLeft = Math.max(0, Math.round(target * scale - roomWidth / 2));
  st.setScroll = scroller.scrollLeft;
  if (over.hidden) return;
  const dpr = globalThis.devicePixelRatio || 1;
  const ow = Math.round(roomWidth * dpr),
    oh = Math.round(overHeight * dpr);
  if (over.width !== ow) over.width = ow;
  if (over.height !== oh) over.height = oh;
  over.style.width = roomWidth + "px";
  over.style.height = overHeight + "px";
  const o = over.getContext("2d")!;
  o.drawImage(big, 0, 0, ow, oh);
  const k = ow / w;
  const left = st.setScroll / scale;
  const shown = Math.min(w, roomWidth / scale);
  o.fillStyle = "rgba(0,0,0,.47)";
  o.fillRect(0, 0, left * k, oh);
  o.fillRect((left + shown) * k, 0, ow, oh);
  o.strokeStyle = "#ffc541";
  o.lineWidth = 4 * dpr;
  o.strokeRect(left * k + 2, 2, shown * k - 4, oh - 4);
  if (plan.dizzy) {
    o.fillStyle = "#fff";
    o.fillRect(plan.dizzy.x * k - 2 * dpr, 0, 4 * dpr, oh);
  }
}

export const mapPanel: PagePanel<DizzyViews> = {
  id: "map",
  title: "Map",
  tabLabel: (v) => (v.map ? (AREA_NAMES[v.map.area] ?? "Area " + v.map.area) : null),
  draw(root, views, size, tools) {
    let box = root.querySelector<HTMLElement>(".dizzy.map");
    if (!box) {
      const b = (box = el("div", "dizzy map"));
      const st: MapState = { looking: null, centre: null, drawer: null, setScroll: -1, views: null, scale: 1 };
      mapStates.set(b, st);
      const again = () => st.views && drawMap(b, st.views, drawnSize.get(b)!, st.tools);
      const buttons = el("div", "row");
      const clear = () => {
        if (st.focus) {
          st.focus = undefined;
          st.views = { ...st.views!, focus: undefined };
          st.tools?.act({ type: "centre" });
        }
        st.drawer = null;
      };
      buttons.append(
        button(
          "Centre",
          () => {
            clear();
            st.looking = st.centre = null;
            again();
          },
          "here",
        ),
      );
      buttons.append(
        button(
          "Fog",
          () => {
            if (st.views) st.tools?.act({ type: "unexplored", value: st.views.unexplored === "hidden" ? "shown" : "hidden" });
          },
          "fog",
        ),
      );
      for (const drawer of ["places", "finds"] as const)
        buttons.append(
          button(
            drawer === "places" ? "Places" : "Finds",
            () => {
              st.drawer = st.drawer === drawer ? null : drawer;
              again();
            },
            drawer,
          ),
        );
      const scroller = el("div", "scroller");
      scroller.append(el("canvas", "picture"));
      const overview = el("canvas", "overview");
      overview.setAttribute("data-own-drag", "");
      scroller.setAttribute("data-own-drag", "");
      const places = el("div", "arealist");
      b.append(buttons, el("div", "name"), overview, scroller, el("div", "notes note"), places);
      root.replaceChildren(b);
      places.addEventListener("click", (e) => {
        const area = (e.target as HTMLElement).closest<HTMLElement>("button")?.dataset.area;
        if (area === undefined || !st.views) return;
        clear();
        st.looking = Number(area);
        st.centre = st.looking === st.views.map?.area ? st.views.map.x : 0;
        again();
      });
      scroller.addEventListener("scroll", () => {
        if (Math.abs(scroller.scrollLeft - st.setScroll) <= 1 || !st.views) return;
        st.looking ??= st.views.map?.area ?? null;
        st.centre = (scroller.scrollLeft + scroller.clientWidth / 2) / st.scale;
        again();
      });
      overview.addEventListener("click", (ev) => {
        const plan = st.views && mapPlan(st.views, st.looking);
        if (!plan) return;
        st.looking = plan.area;
        st.centre = (ev.offsetX / Math.max(1, overview.clientWidth)) * plan.width;
        again();
      });
    }
    const st = mapStates.get(box)!;
    st.views = views;
    st.tools = tools;
    drawnSize.set(box, size);
    if (
      drewAlready(
        box,
        [
          views.map,
          views.areas,
          views.unexplored,
          views.practice,
          views.pins,
          views.focus,
          views.revision,
          st.looking,
          st.drawer,
          [...pictures.keys()],
        ],
        size,
      )
    )
      return;
    drawMap(box, views, size, tools);
  },
};
const drawnSize = new WeakMap<HTMLElement, PanelSize>();

// The host only offers this space when the canvas leaves a wide enough bar.
// Keep the first lines useful even on a short screen. There is no pointer here.
const dashboard: PagePanel<DizzyViews> = {
  id: "dashboard",
  title: "Dizzy",
  draw(root, v, size) {
    const next = v.carried.find((c) => c.slot === 2);
    if (drewAlready(root, [v.on, v.starsLeft, next, v.moving, v.lives, v.practice, v.reveal], size)) return;
    const box = el("div", "dizzy items");
    if (v.on) {
      box.append(
        el("div", "big", v.starsLeft + (v.starsLeft === 1 ? " star left" : " stars left")),
        el("div", "slot", v.moving ? "Sliding" : next ? "B   " + packName(next.index) : "Pack empty"),
        el("div", "note", "Lives " + v.lives),
      );
    } else if (v.practice) {
      box.append(el("div", "slot", "Practice"), el("div", "", v.practice));
    } else {
      box.append(
        el("div", "slot", "Adventure"),
        el("div", "", "B · Take or use"),
        el("div", "", "C · Jump"),
        el("div", "goal", "Practise a challenge"),
        el("div", "", "At the title, press Right, Up, B, A, Down, Up, B, Down, Up, B."),
        el("div", "note", "Choose with Down, then press Start."),
      );
    }
    root.replaceChildren(box);
  },
};

export const pagePanels: PagePanels<DizzyViews> = {
  oneScreenTabs: { top: true },
  margin: look.wrap(dashboard),
  open: openCompanion,
  style: look.css + STYLE,
  panels: [mapPanel, statusPanel].map((p) => look.wrap(p)),
  // The Display option "Second screen theme: Game / Standard", and the Saves and Tweaks in the same look.
  displaySettings: [look.display],
  dress: (p) => look.wrap(p),
};
