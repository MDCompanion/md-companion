import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, decodeArtMap, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas, type ArtOverlayContext } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { BEATS } from "../hands.ts";
import { observer, type Place, type SwitchTell, type Views } from "../panels.ts";

const css = `
.ak { height:100%; }
.ak canvas { display:block; }
.ak .wait { padding:1em; font-size:calc(5.4 * var(--mm)); color:#fff; }
.akh { display:flex; flex-direction:column; height:100%; box-sizing:border-box; padding:calc(4 * var(--mm)); gap:calc(3 * var(--mm)); font-size:calc(5.8 * var(--mm)); line-height:1.25; color:#fff; }
.akh .say { flex:1; min-height:0; display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center; gap:calc(2 * var(--mm)); }
.akh .hand { font-size:calc(17 * var(--mm)); line-height:1.05; font-weight:bold; color:#ffe25b; }
.akh button { flex:none; height:calc(15 * var(--mm)); font:inherit; font-weight:bold; color:#fff; background:#0f5f55; border:2px solid #7df0dd; border-radius:.4em; }
.akh button.on { background:#7a1f1a; border-color:#ffb9a8; }
`;
/** Pixels of the stage across the page to begin with: about twice what the wide picture shows. */
const ACROSS = 1024;

/** What the page says: a line, the hand to play in large letters, and a line or two under it. */
export function words({ match, tell }: Pick<Views, "match" | "tell">): { before: string; hand: string; after: string[] } {
  if (match?.shown && match.other) return { before: "They show", hand: match.other, after: [cap(BEATS[match.other]) + " beats it."] };
  if (!tell) return { before: "Rock, paper, scissors", hand: "", after: ["Winning hand hidden while you choose."] };
  if (!match?.other) return { before: "Rock, paper, scissors", hand: "", after: ["Winning hand appears when the music starts."] };
  const after = ["They will show " + match.other + "."];
  if (match.house) after.push("Let the music end by itself. The jump button ends it early and can change their hand.");
  return { before: "Choose", hand: BEATS[match.other], after };
}
const cap = (s: string): string => s[0].toUpperCase() + s.slice(1);

const hands: PagePanel<Views> = {
  id: "hands",
  title: "Hands",
  draw(root, views, _size, tools) {
    const said = words(views);
    const key = JSON.stringify([said, views.tell]);
    const old = root.querySelector<HTMLElement>(".akh");
    if (old?.dataset.key === key) return;
    const box = el("div", "akh");
    box.dataset.key = key;
    const say = el("div", "say");
    say.append(el("div", "", said.before));
    if (said.hand) say.append(el("div", "hand", said.hand.toUpperCase()));
    for (const line of said.after) say.append(el("div", "", line));
    const button = el("button", views.tell ? "on" : "", views.tell ? "Hide the winning hand" : "Show the winning hand");
    button.addEventListener("click", () => tools?.act({ tell: !views.tell } satisfies SwitchTell));
    box.append(say, button);
    root.replaceChildren(box);
  },
};

function marks(o: ArtOverlayContext, at: Place): void {
  const { ctx, dpr } = o;
  const a = o.toCanvas(at.screenX, at.screenY);
  const b = o.toCanvas(at.screenX + 320, at.screenY + 224);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1.5 * dpr;
  ctx.strokeRect(Math.round(a.x), Math.round(a.y), Math.round(b.x - a.x), Math.round(b.y - a.y));
  const p = o.toCanvas(at.x, at.y);
  ctx.beginPath();
  ctx.arc(p.x, p.y, 6 * dpr, 0, 2 * Math.PI);
  ctx.fillStyle = "#ff4a3d";
  ctx.fill();
  ctx.strokeStyle = "#000";
  ctx.lineWidth = dpr;
  ctx.stroke();
}

interface Shown {
  key: string;
  loading: string;
  picture: HTMLCanvasElement | null;
  /** Made for one picture at one width: the scale it opens at is given once. */
  map: ArtMapCanvas | null;
  width: number;
}
const states = new WeakMap<HTMLElement, Shown>();

const map: PagePanel<Views> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, { at, art, stored }, size, tools) {
    let box = root.querySelector<HTMLElement>(".ak");
    if (!box) {
      box = el("div", "ak");
      root.replaceChildren(box);
    }
    if (!at || !art) {
      box.replaceChildren(el("div", "wait", at ? "Drawing the stage…" : "Enter a stage."));
      return;
    }
    const s: Shown = states.get(root) ?? { key: "", loading: "", picture: null, map: null, width: 0 };
    states.set(root, s);
    const take = (bytes: Uint8Array): void => {
      s.picture = artMapCanvas(bytes);
      s.key = art;
      s.map = null;
    };
    if (s.key !== art) {
      const bytes = recallArtPicture(art);
      if (bytes) take(bytes);
      else if (tools?.store && stored && s.loading !== art) {
        s.loading = art;
        void tools.store
          .get(ART_STORE_KEY)
          .then((data) => {
            if (s.loading !== art || !data || decodeArtMap(data)?.key !== art) return;
            take(data);
            tools.redraw();
          })
          .catch(() => {
            s.loading = "";
          });
      }
    }
    if (!s.picture || s.key !== art) {
      box.replaceChildren(el("div", "wait", "Drawing the stage…"));
      return;
    }
    if (!s.map || s.width !== size.width || !box.contains(s.map.canvas)) {
      s.map = new ArtMapCanvas(el("canvas"), size.width / ACROSS);
      s.width = size.width;
      box.replaceChildren(s.map.canvas);
    }
    s.map.update({
      areaKey: art,
      picture: s.picture,
      viewW: size.width,
      viewH: Math.max(1, size.height),
      target: { x: at.x, y: at.y },
      holdMs: 4000,
      overlay: (o) => marks(o, at),
    });
  },
};

export const pagePanels: PagePanels<Views> = {
  oneScreenTabs: {},
  observe: async ({ rom, store }) => observer(rom, store),
  style: css,
  panels: [map, hands],
  follow: ({ match, at }) => (match ? "hands" : at ? "map" : null),
  quick: { panel: "map", key: "n", label: "Map" },
};
