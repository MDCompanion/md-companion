// The five pages: Map (the day in the game's own art, with what the TV sets hold, the ways and the photons after a tap
// each), Status, Weapons with the morphs, Guardian and Points. The words and figures are drawn by picture.ts; the
// buttons on them are real ones, laid over what is drawn, so that a finger, a mouse and a controller all reach them.
import type { PagePanel, PagePanels, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { newKeyMap, newPadMap } from "../../../player/controls.ts";
import { type Hands, handsNow } from "../../../player/hands.ts";
import { keyLabel, padButtonLabel } from "../../../player/keymap.ts";
import {
  ART_SCENE_EVENT,
  ART_STORE_KEY,
  artPictureFromEvent,
  base64ToBytes,
  bytesToBase64,
  decodeArtMap,
  recallArtPicture,
  rememberArtPicture,
} from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { Sheet } from "../../shared/sheet.ts";
import {
  areaKey,
  floors,
  type Guardian,
  guardian,
  sameGame,
  type Status,
  status,
  treasure,
  type TvSet,
  type Way,
  ways,
  whereabouts,
} from "../facts.ts";
import {
  type Asked,
  artIsThere,
  artOf,
  BUTTON,
  drawGuardian,
  drawMarks,
  drawPoints,
  drawStatus,
  drawUnderMap,
  drawWeapons,
  type Hold,
  Ink,
  Page,
  sizes,
} from "../picture.ts";

export interface View {
  status: Status | null;
  me: { x: number; y: number } | null;
  guardian: Guardian | null;
  /** The key of the picture of the day, or "" while there is none, and whether it is in the store. */
  map: string;
  stored: boolean;
  sets: TvSet[];
  /** The set he is near, once the sets are asked for. */
  near: TvSet | null;
  ways: Way[];
  photons: [number, number][];
  floors: [x: number, y: number, w: number][];
  asked: Asked;
  /** The game's own figures, letters and pictures. */
  art: string;
}
const KEPT = "vectorman-asked.json";
/** Pixels of the day across the map as it opens: two and a half pictures of the game. */
const ACROSS = 800;

const css = `
.vm { position:relative; width:100%; height:100%; overflow:hidden; background:#000; color:#fff; }
.vm canvas { display:block; }
.vm .sheet { position:relative; }
.vm button { position:absolute; margin:0; padding:0; background:transparent; border:0; color:transparent; font-size:1px; overflow:hidden; cursor:pointer; }
.vm button:focus-visible { outline:3px solid #ffd84a; }
.vm .wait { display:flex; align-items:center; justify-content:center; height:100%; padding:0 1em; text-align:center; font-size:calc(5.2 * var(--mm)); line-height:1.4; }
`;

/** The button that shoots, as the player has it: the first of the two the game's options give it. */
function hold(controls: number, hands: Hands): Hold {
  const button = controls === 1 ? "A" : "B";
  let shoot: string = button;
  if (hands !== "touch") {
    const map = hands === "keys" ? newKeyMap() : newPadMap();
    try {
      map.load(localStorage.getItem(hands === "keys" ? "sfp.keys" : "sfp.pad"));
    } catch {
      // No storage: the app's own places.
    }
    shoot = (hands === "keys" ? keyLabel : padButtonLabel)(map.get(button).find((code) => code) ?? "") || "shoot";
  }
  return { shoot, sides: "left and right", "all ways": "all four ways" };
}

/** Draws a page on a canvas in `box` and lays its buttons over it. */
function sheet(box: HTMLElement, art: string, key: unknown, size: PanelSize, tools: PanelTools | undefined, draw: (p: Page) => void): void {
  const dpr = globalThis.devicePixelRatio || 1;
  const [w, h] = [Math.floor(size.width * dpr), Math.floor(size.height * dpr)];
  if (w < 1 || h < 1 || drewAlready(box, [key, dpr], size)) return;
  const page = new Page(new Sheet(w, h), size.mm * dpr, artBytes(art));
  draw(page);
  let canvas = box.querySelector("canvas");
  if (!canvas) {
    canvas = el("canvas");
    box.append(canvas);
  }
  canvas.width = w;
  canvas.height = h;
  canvas.style.width = `${w / dpr}px`;
  canvas.style.height = `${h / dpr}px`;
  canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(page.s.px.buffer), w, h), 0, 0);
  // The buttons stay the same elements, so that a controller or a finger on one keeps it.
  const old = [...box.querySelectorAll("button")];
  for (const extra of old.slice(page.buttons.length)) extra.remove();
  page.buttons.forEach((b, i) => {
    const button = old[i] ?? el("button");
    if (!old[i]) {
      button.type = "button";
      box.append(button);
    }
    button.textContent = b.text;
    button.style.left = `${b.box.x / dpr}px`;
    button.style.top = `${b.box.y / dpr}px`;
    button.style.width = `${b.box.w / dpr}px`;
    button.style.height = `${b.box.h / dpr}px`;
    button.onclick = () => tools?.act(b.act);
  });
}
const NO_ART = new Uint8Array(0);
let decoded: { text: string; bytes: Uint8Array } = { text: "", bytes: NO_ART };
function artBytes(text: string): Uint8Array {
  if (decoded.text !== text) decoded = { text, bytes: base64ToBytes(text) ?? NO_ART };
  return decoded.bytes;
}

/** A page of words and figures, or a line while no day is being played. */
function wordPage(id: string, title: string, key: (v: View) => unknown, draw: (p: Page, v: View, s: Status) => void): PagePanel<View> {
  return {
    id,
    title,
    draw(root, v, size, tools) {
      let box = root.querySelector<HTMLElement>(".vm");
      if (!box) {
        box = el("div", "vm");
        root.replaceChildren(box);
      }
      const s = v.status;
      if (!s) {
        if (!box.querySelector(".wait")) box.replaceChildren(el("div", "wait", "Start a day."));
        delete box.dataset.drawn;
        return;
      }
      box.querySelector(".wait")?.remove();
      sheet(box, v.art, [key(v), id === "weapons" ? hold(s.controls, handsNow()).shoot : 0], size, tools, (p) => draw(p, v, s));
    },
  };
}

interface Shown {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  map: ArtMapCanvas | null;
  whole: boolean;
}
const maps = new WeakMap<HTMLElement, Shown>();

const mapPanel: PagePanel<View> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, v, size, tools) {
    let box = root.querySelector<HTMLElement>(".vm");
    if (!box) {
      box = el("div", "vm");
      root.replaceChildren(box);
    }
    const state: Shown = maps.get(root) ?? { key: "", loading: "", picture: null, map: null, whole: false };
    maps.set(root, state);
    const { status: s, map: key } = v;
    if (key && state.key !== key) {
      const take = (bytes: Uint8Array): void => {
        state.picture = artMapCanvas(bytes);
        state.key = key;
        state.map = null;
      };
      const bytes = recallArtPicture(key);
      if (bytes) take(bytes);
      else if (tools?.store && v.stored && state.loading !== key) {
        state.loading = key;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (state.loading !== key || !data || decodeArtMap(data)?.key !== key) return;
            take(data);
            tools.redraw();
          })
          .catch(() => {
            state.loading = "";
          });
      }
    }
    if (!s || !key || !state.picture || state.key !== key) {
      box.replaceChildren(el("div", "wait", s ? "Drawing the day" : "Start a day to see the map."));
      state.map = null;
      return;
    }
    const whole = v.asked.whole === true;
    const low = Math.round((BUTTON + 6.2) * size.mm);
    const high = Math.max(1, size.height - low);
    let under = box.querySelector<HTMLElement>(".sheet");
    if (!state.map || !under || state.whole !== whole) {
      state.whole = whole;
      state.map = new ArtMapCanvas(el("canvas"), whole ? "fit" : size.width / ACROSS);
      under ??= el("div", "sheet");
      box.replaceChildren(state.map.canvas, under);
    }
    sheet(under, v.art, [s.day, s.photons, s.sets, v.ways.map((w) => w.kind), v.asked], { ...size, height: low }, tools, (p) =>
      drawUnderMap(
        p,
        s,
        v.ways.map((w) => w.kind),
        v.asked,
      ),
    );
    state.map.update({
      areaKey: key,
      picture: state.picture,
      viewW: size.width,
      viewH: high,
      target: v.me,
      holdMs: 4000,
      fold: whole,
      overlay: (o) => drawMarks(new Ink(o.ctx), v, o.target, (x, y) => o.toCanvas(x, y), o.scale * o.dpr, sizes(size.mm * o.dpr).word),
    });
  },
};

export const pagePanels: PagePanels<View> = {
  first: "map",
  oneScreenTabs: {},
  quick: { panel: "map", key: "n", label: "Map" },
  panels: [
    wordPage(
      "status",
      "Status",
      (v) => v.status,
      (p, _v, s) => drawStatus(p, s),
    ),
    mapPanel,
    wordPage(
      "weapons",
      "Weapons",
      (v) => [v.status?.weapon, v.status?.shots, v.status?.form, v.status?.formLeft, v.near, v.asked],
      (p, v, s) => drawWeapons(p, s, v.near, v.asked, hold(s.controls, handsNow())),
    ),
    wordPage(
      "guardian",
      "Guardian",
      (v) => [v.status?.day, v.status?.level, v.status?.weapon, v.guardian, v.asked.beat],
      (p, v, s) => drawGuardian(p, s, v.guardian, v.asked),
    ),
    wordPage(
      "points",
      "Points",
      (v) => [v.status, v.asked.more],
      (p, v, s) => drawPoints(p, s, v.asked),
    ),
  ],
  // The guardian comes forward when it does, and the map again after it.
  follow: (v) => (v.status ? (v.guardian ? "guardian" : "map") : null),
  style: css,
  observe: async ({ rom, store }) => {
    const known = sameGame(rom) && artIsThere(rom);
    const art = known ? bytesToBase64(artOf(rom)) : "";
    let asked: Asked = {};
    try {
      asked = JSON.parse(new TextDecoder().decode((await store.get(KEPT)) ?? undefined) || "{}") as Asked;
    } catch {
      // Nothing kept, or nothing that can be read: all is off.
    }
    let ram: Uint8Array | null = null;
    let [scene, built, map, stored] = ["", "", "", ""];
    return {
      act(action) {
        const next: Asked = { ...asked };
        for (const [name, on] of Object.entries((action ?? {}) as Asked)) if (typeof on === "boolean") next[name as keyof Asked] = on;
        asked = next;
        void store.set(KEPT, new TextEncoder().encode(JSON.stringify(asked))).catch(() => {});
      },
      take(_frame, now, events) {
        ram = now ?? ram;
        for (const e of events) {
          if (e.kind === ART_SCENE_EVENT) scene = e.fields.on === "1" ? e.fields.key : "";
          const picture = artPictureFromEvent(e);
          if (!picture) continue;
          built = e.fields.areaKey;
          map = picture.key;
          rememberArtPicture(map, picture.bytes);
          void store
            .set(ART_STORE_KEY, picture.bytes)
            .then(() => {
              if (map === picture.key) stored = picture.key;
            })
            .catch(() => {});
        }
      },
      views() {
        const s = known && ram ? status(ram) : null;
        const me = s && whereabouts(ram!);
        const found = s && (asked.sets || asked.photons) ? treasure(rom, ram!) : { sets: [], photons: [] };
        const key = s && scene === built && built === areaKey(s.day) ? map : "";
        const away = (t: TvSet): number => (me ? Math.hypot(t.x - me.x, t.y - me.y) : Infinity);
        const near = asked.sets ? found.sets.filter((t) => away(t) < 200).sort((a, b) => away(a) - away(b))[0] : undefined;
        return {
          status: s,
          me,
          guardian: s && guardian(ram!),
          map: key,
          stored: key !== "" && stored === key,
          sets: asked.sets ? found.sets : [],
          near: near ?? null,
          ways: s && asked.ways ? ways(rom, ram!) : [],
          photons: asked.photons ? found.photons : [],
          floors: s ? floors(rom, ram!) : [],
          asked,
          art,
        };
      },
    };
  },
};
