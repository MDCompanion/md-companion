// Three pages that come by themselves: the shop's table of now and after, the race on the whole track, and the season.
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import type { PageObserver, PagePanel, PagePanels, PanelSize, PanelStore, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, artPictureFromEvent, recallArtPicture, rememberArtPicture } from "../../shared/artmap.ts";
import { artMapCanvas } from "../../shared/artmappanel.ts";
import { comparePanel, plainScales, type CompareTable } from "../../shared/comparetable.ts";
import { el } from "../../shared/dom.ts";
import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { SCREEN } from "../memory.ts";
import { raceOf, seasonView, type Race, type SeasonView } from "../race.ts";
import { shopOf } from "../shop.ts";
import { racePage, seasonPage, type Mark, type Measure, type Page } from "./pages.ts";
import { look } from "./panelstyle.ts";

export interface View {
  compare: CompareTable | null;
  race: Race | null;
  season: SeasonView | null;
  /** The track's picture, once there is one, and whether it is in the store. */
  picture: string;
  stored: boolean;
  gameStyle: GameStyleView | null;
}

export function observer(rom: Uint8Array, store: PanelStore): PageObserver<View> {
  let view: View = { compare: null, race: null, season: null, picture: "", stored: false, gameStyle: null };
  let area = "";
  let key = "";
  let stored = "";
  return {
    take(_frame: number, ram: Uint8Array | null, events: HookEvent[]) {
      for (const event of events) {
        view.gameStyle = gameStyleFromEvent(event) ?? view.gameStyle;
        const picture = artPictureFromEvent(event);
        if (!picture) continue;
        area = event.fields.areaKey;
        key = picture.key;
        rememberArtPicture(key, picture.bytes);
        const kept = key;
        store
          .set(ART_STORE_KEY, picture.bytes)
          .then(() => {
            stored = kept;
          })
          .catch(() => {});
      }
      // While one screen makes way for the next the page stays as it is.
      if (!ram || ram[SCREEN + 1] === 0) return;
      view = { ...view, compare: shopOf(ram, rom), race: raceOf(ram, rom), season: seasonView(ram, rom) };
    },
    views: () => ({ ...view, picture: view.race && area === view.race.key ? key : "", stored: key !== "" && stored === key }),
  };
}

let current: { key: string; image: HTMLCanvasElement } | null = null;
let asked = "";
/** The track's picture: from this page's memory, or on a second screen from the store. */
function pictureOf({ picture: key, stored }: View, tools?: PanelTools): HTMLCanvasElement | null {
  if (!key) return null;
  if (current?.key === key) return current.image;
  const bytes = recallArtPicture(key);
  const image = bytes && artMapCanvas(bytes);
  if (image) {
    current = { key, image };
    return image;
  }
  if (stored && tools?.store && asked !== key) {
    asked = key;
    tools.store
      .get(ART_STORE_KEY)
      .then((kept) => {
        if (asked !== key) return;
        asked = "";
        const drawn = kept && artMapCanvas(kept);
        if (!drawn) return;
        current = { key, image: drawn };
        tools.redraw();
      })
      .catch(() => {
        if (asked === key) asked = "";
      });
  }
  return null;
}

function paint(ctx: CanvasRenderingContext2D, marks: Mark[], family: string, picture: HTMLCanvasElement | null): void {
  ctx.textBaseline = "alphabetic";
  for (const mark of marks) {
    if (mark.op === "picture") {
      const { from } = mark;
      ctx.imageSmoothingEnabled = mark.w < from.w;
      ctx.imageSmoothingQuality = "high";
      if (picture) ctx.drawImage(picture, from.x, from.y, from.w, from.h, mark.x, mark.y, mark.w, mark.h);
      continue;
    }
    ctx.fillStyle = mark.colour;
    if (mark.op === "rect") ctx.fillRect(mark.x, mark.y, mark.w, mark.h);
    else if (mark.op === "text") {
      ctx.font = `${mark.px}px ${family}`;
      ctx.fillText(mark.text, mark.x, mark.y + mark.px * 0.7);
    } else {
      ctx.beginPath();
      ctx.arc(mark.x, mark.y, mark.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** A page on one canvas in the letters the panels wear. */
function sheet(
  root: HTMLElement,
  view: unknown,
  size: PanelSize,
  spoken: string,
  picture: HTMLCanvasElement | null,
  make: (width: number, height: number, size: number, measure: Measure) => Page,
): void {
  let canvas = root.firstElementChild as HTMLCanvasElement | null;
  if (!canvas?.classList.contains("racer-page")) {
    canvas = el("canvas", "racer-page");
    canvas.setAttribute("role", "img");
    canvas.style.display = "block";
    root.replaceChildren(canvas);
  }
  const css = getComputedStyle(root);
  const capitals = getComputedStyle(canvas).textTransform === "uppercase";
  const dpr = globalThis.devicePixelRatio || 1;
  const worn = canvas.classList.contains("gs-on") ? (root.closest<HTMLElement>(".pp-surface") ?? root).dataset.gsScale : undefined;
  // A Size above the look's where the page has room for it.
  const scale = (Number(worn?.split(",")[0]) || plainScales(size.mm * dpr).body) + 1;
  if (drewAlready(canvas, [view, scale, capitals, css.fontFamily, picture !== null], size)) return;
  canvas.width = Math.floor(size.width * dpr);
  canvas.height = Math.floor(size.height * dpr);
  canvas.style.width = `${canvas.width / dpr}px`;
  canvas.style.height = `${canvas.height / dpr}px`;
  canvas.setAttribute("aria-label", spoken);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const cased = (text: string) => (capitals ? text.toUpperCase() : text);
  const measure: Measure = (text, px) => {
    ctx.font = `${px}px ${css.fontFamily}`;
    return ctx.measureText(cased(text)).width;
  };
  const { marks } = make(canvas.width, canvas.height, scale, measure);
  paint(
    ctx,
    marks.map((mark) => (mark.op === "text" ? { ...mark, text: cased(mark.text) } : mark)),
    css.fontFamily,
    picture,
  );
}

/** One plain line where there is nothing to show. */
function wait(root: HTMLElement, words: string): void {
  if (root.querySelector(".racer-wait")?.textContent === words) return;
  root.replaceChildren(el("div", "racer-wait", words));
}

const race: PagePanel<View> = {
  id: "race",
  title: "Race",
  draw(root, view, size, tools) {
    const now = view.race;
    if (!now) return wait(root, "Start a race to see the track.");
    const picture = pictureOf(view, tools);
    const spoken = [...now.racers].sort((a, b) => a.place - b.place).map((r) => `${r.place} ${r.name}, armour ${r.armour} of ${r.full}`);
    sheet(root, now, size, spoken.join(". "), picture, (w, h, k, measure) => racePage(now, picture !== null, w, h, k, measure));
  },
};

const season: PagePanel<View> = {
  id: "season",
  title: "Season",
  draw(root, { season: now }, size) {
    if (!now) return wait(root, "Points appear between races.");
    const spoken = now.players.map((p) => `${p.name}: ${p.have} of ${now.need} points, race ${now.run} of ${now.races}`);
    sheet(root, now, size, spoken.join(". "), null, (w, h, k, measure) => seasonPage(now, w, h, k, measure));
  },
};

const shop = look.wrap<View>(
  comparePanel<CompareTable>({ id: "shop", title: "Shop", tab: () => "Shop", band: "wine", noDim: true, up: 1 }),
);

export const pagePanels: PagePanels<View> = {
  oneScreenTabs: {},
  observe: async ({ rom, store }) => observer(rom, store),
  style:
    ".racer-wait {display:flex;align-items:center;justify-content:center;height:100%;text-align:center;color:#eee;font-size:calc(5.2 * var(--mm))}" +
    look.css,
  panels: [look.wrap(race), look.wrap(season)],
  temporary: (view) => (view.compare ? shop : null),
  follow: (view) => (view.race ? "race" : view.season ? "season" : null),
  quick: { panel: "race", key: "n", label: "Race" },
  displaySettings: [look.display],
  dress: (panel) => look.wrap(panel),
};
