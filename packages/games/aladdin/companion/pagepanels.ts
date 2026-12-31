// Aladdin's second-screen pages: the level's map (levelmap.ts), what the foes near take from sword and apple, the
// guardian's hits, the pedlar's prices and the Genie's bonus, and the status display's figures. The page host feeds
// status.ts and level.ts (work RAM and the cartridge); this only draws, again only when the view changed.
//
// Laid out for the second screen: body text 5 layout units (`--mm`), headings 5.5; the Status page is one column
// of rows, which fits the narrow column beside the game too.

import type { PagePanel, PagePanels, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, artPictureFromEvent, rememberArtPicture } from "../../shared/artmap.ts";
import { el } from "../../shared/dom.ts";
import { type GameStyleView, gameStyleFromEvent } from "../../shared/gamestyle.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import {
  type Guardian,
  guardian,
  inLevel,
  knownCode,
  levelKey,
  type LevelMap,
  levelMap,
  type NearFoe,
  nearFoes,
  PRICES,
  type Sign,
  type Trade,
  trade,
} from "../level.ts";
import type { AladdinView } from "../status.ts";
import { aladdinView } from "../status.ts";
import { artOf, loadArt, mapPanel, picture } from "./levelmap.ts";
import { look } from "./panelstyle.ts";

/** What the player asked to see, each kept: the easily missed on the map, how a guardian is beaten. */
export interface Asked {
  secrets: boolean;
  how: boolean;
}
export interface AladdinPanelView extends AladdinView {
  gameStyle?: GameStyleView | null;
  map: LevelMap | null;
  /** On the carpet: the level is not kept as a layout. */
  ride: boolean;
  foes: NearFoe[];
  guardian: Guardian | null;
  trade: Trade | null;
  /** The level's picture: its key, whether it is in the storage, where the shelf of small pictures starts, and those. */
  art: { key: string; stored: boolean; top: number; signs: Record<string, Sign> } | null;
  shown: Asked;
}

const STYLE = `
  .al { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); height: 100%; overflow: hidden; line-height: calc(var(--mm) * 6.4); font-size: calc(var(--mm) * 5); }
  .al h3 { margin: 0; font-size: calc(var(--mm) * 5.5); line-height: calc(var(--mm) * 7); font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .al .lamp { letter-spacing: calc(var(--mm) * 0.3); color: #e8c65a; font-size: calc(var(--mm) * 5.5); white-space: nowrap; overflow: hidden; }
  .al .lamp i { font-style: normal; color: #4a4330; }
  .al .rows { display: grid; grid-template-columns: auto 1fr; column-gap: calc(var(--mm) * 3); align-content: start; font-variant-numeric: tabular-nums; }
  .al .rows span { color: #c9d0de; white-space: nowrap; }
  .al .rows b { font-weight: 600; color: #e6e9ef; white-space: nowrap; }
  .al .rows b.bad { color: #e08a8a; }
  .al .note { font-size: calc(var(--mm) * 5); line-height: calc(var(--mm) * 6.2); color: #e6e9ef; }
  .al-map { gap: 0; }
  .al-top, .al-words { flex: none; }
  .al-top { display: flex; justify-content: space-between; align-items: center; gap: calc(var(--mm) * 2); padding-bottom: calc(var(--mm) * 1); }
  .al-top span { white-space: nowrap; }
  .al-room { flex: 1; min-height: 0; }
  .al-taps { display: flex; gap: calc(var(--mm) * 2); padding-top: calc(var(--mm) * 1.5); }
  .al .al-tap { flex: 1; min-height: calc(var(--mm) * 11); padding: 0 calc(var(--mm) * 2); font: inherit; white-space: nowrap; color: inherit; background: #2b1d08; border: 2px solid #b07828; border-radius: 4px; }
  .al .al-tap[aria-pressed="true"] { color: #5dff8a; border-color: #5dff8a; }
  .al-key { display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--mm) * 0.6) calc(var(--mm) * 3); padding-top: calc(var(--mm) * 1.2); }
  .al-key > span { display: flex; align-items: center; gap: calc(var(--mm) * 1.5); white-space: nowrap; }
  .al-key canvas { flex: none; }
  .al-key b { flex: none; width: calc(var(--mm) * 6); background: #ffa35c; color: #000; text-align: center; font: bold calc(var(--mm) * 4.8)/1.25 system-ui, sans-serif; }
  .al-foes { display: grid; grid-template-columns: calc(var(--mm) * 17) 1fr auto auto; gap: calc(var(--mm) * 1.5) calc(var(--mm) * 4); align-items: center; }
  .al-foes canvas { justify-self: center; }
  .al-foes b { font-weight: 600; text-align: center; font-variant-numeric: tabular-nums; }
  .al-foes b.none { color: #e08a8a; }
  .al-foes .tip { color: #5dff8a; }
  .al-page { justify-content: space-between; }
  .al-page p { margin: 0; }
  .al-page .huge { font-size: calc(var(--mm) * 14); line-height: 1; font-variant-numeric: tabular-nums; }
  .al-pips { display: flex; gap: calc(var(--mm) * 0.8); }
  .al-pips i { flex: 1; height: calc(var(--mm) * 7); border: 2px solid #ff8787; box-sizing: border-box; }
  .al-pips i.on { background: #ff5a4a; }
  .al-shop { display: grid; grid-template-columns: 1fr auto auto; gap: calc(var(--mm) * 1.2) calc(var(--mm) * 5); font-variant-numeric: tabular-nums; }
  .al-shop b { font-weight: 600; text-align: right; white-space: nowrap; }
  .al-shop b.good, .al .good { color: #5dff8a; }
  .al-shop b.bad { color: #e08a8a; }
`;

/** The rows the panel shows: label, value, and "bad" when it is the last of something. */
export function statusRows(v: AladdinView): [string, string, string?][] {
  return [
    ["Health", `${v.health} of ${v.largest}`, v.health <= 1 ? "bad" : undefined],
    ["Lives", `${v.lives}`, v.lives <= 1 ? "bad" : undefined],
    ["Apples", `${v.apples}`, v.apples === 0 ? "bad" : undefined],
    ["Gems", `${v.gems}`],
    ["Continues", `${v.continues}`],
  ];
}

export const statusPanel: PagePanel<AladdinPanelView> = {
  id: "status",
  title: "Status",
  draw(root, view, size) {
    let box = root.querySelector<HTMLElement>(".al");
    if (!box) {
      box = el("div", "al");
      box.append(el("h3"), el("div", "lamp"), el("div", "rows"), el("div", "note"));
      root.replaceChildren(box);
    }
    const said = view.on ? [view.level, view.health, view.largest, statusRows(view)] : null;
    if (drewAlready(box, said, size)) return;
    const h3 = box.querySelector<HTMLElement>("h3")!;
    const lamp = box.querySelector<HTMLElement>(".lamp")!;
    const rows = box.querySelector<HTMLElement>(".rows")!;
    const note = box.querySelector<HTMLElement>(".note")!;
    rows.replaceChildren();
    lamp.replaceChildren();
    if (!view.on) {
      h3.textContent = "Not in a level";
      note.textContent = "The status shows while a level is played.";
      return;
    }
    h3.textContent = view.level;
    // The lamp's smoke as the game draws it, one mark a point of health.
    for (let n = 0; n < view.largest; n++) lamp.append(n < view.health ? "●" : el("i", "", "●"));
    for (const [label, value, cls] of statusRows(view)) rows.append(el("span", "", label), el("b", cls ?? "", value));
    note.textContent = "";
  },
};

/** The page's own box, or null when it already shows these values at this size. */
function page(root: HTMLElement, said: unknown, size: PanelSize): HTMLElement | null {
  let box = root.querySelector<HTMLElement>(".al");
  if (!box) {
    box = el("div", "al al-page");
    root.replaceChildren(box);
  }
  return drewAlready(box, said, size) ? null : box;
}

/** As many foes as the page holds under each other. */
const MOST_FOES = 4;
export const foesPanel: PagePanel<AladdinPanelView> = {
  id: "foes",
  title: "Foes",
  draw(root, view, size, tools) {
    const s = artOf(root);
    loadArt(s, view, tools);
    const foes = view.foes.slice(0, MOST_FOES);
    const box = page(root, [foes, s.key, view.on], size);
    if (!box) return;
    if (!foes.length) {
      box.replaceChildren(
        el("h3", "", "No foe near"),
        el("p", "", "See how many sword hits or apples each nearby foe takes."),
        el("p", "good", "Strike a thrown knife with the sword: it flies back at them."),
      );
      return;
    }
    const grid = el("div", "al-foes");
    grid.append(el("span"), el("span"), el("b", "", "Sword"), el("b", "", "Apples"));
    const high = Math.min(17 * size.mm, (size.height - 14 * size.mm) / MOST_FOES - 2 * size.mm);
    for (const f of foes) {
      const words = el("div");
      words.append(el("div", "", f.name));
      if (f.note) words.append(el("div", "tip", f.note));
      const takes = (n: number | null) => el("b", n === null ? "none" : "", n === null ? "No" : String(n));
      grid.append(picture(s, view, f.name, high, 17 * size.mm) ?? el("span"), words, takes(f.sword), takes(f.apple));
    }
    box.replaceChildren(grid, el("span"));
  },
};

export const guardianPanel: PagePanel<AladdinPanelView> = {
  id: "guardian",
  title: "Guardian",
  draw(root, { guardian: g, shown }, size, tools) {
    const box = page(root, [g, shown.how], size);
    if (!box) return;
    if (!g) {
      box.replaceChildren(el("p", "", "Hits appear during guardian fights."), el("span"));
      return;
    }
    const pips = el("div", "al-pips");
    pips.append(...Array.from({ length: g.all }, (_, n) => el("i", n < g.left ? "on" : "")));
    const button = el("button", "al-tap", shown.how ? "Hide how" : "Show how");
    button.type = "button";
    button.style.flex = "none";
    button.setAttribute("aria-pressed", String(shown.how));
    button.onclick = () => tools?.act({ show: "how" } satisfies Press);
    const left = g.with === "apples" ? (g.left === 1 ? "apple left" : "apples left") : g.left === 1 ? "hit left" : "hits left";
    box.replaceChildren(el("h3", "", g.name), el("div", "huge", String(g.left)), el("p", "", `${left} of ${g.all}`), pips);
    if (shown.how) {
      box.append(el("p", "", g.how));
      if (g.after) box.append(el("p", "", g.after));
    }
    box.append(button);
  },
};

export interface Offer {
  name: string;
  price: number;
  /** What you have, now and after. */
  what: string;
  from: number;
  to: number;
  /** Gems after it, or how many are missing. */
  left: number;
}
/** The pedlar's two wares, each before and after. Nine lives are the most. */
export function offers(t: Trade): Offer[] {
  return [
    { name: "A life", price: PRICES.life, what: "Lives", from: t.lives, to: Math.min(9, t.lives + 1), left: t.gems - PRICES.life },
    { name: "A wish", price: PRICES.wish, what: "Continues", from: t.wishes, to: t.wishes + 1, left: t.gems - PRICES.wish },
  ];
}
/** Which of the two is worth more here, from what each gives for ten gems. */
export function advice(t: Trade): string {
  if (t.gems < PRICES.life) return `${PRICES.life - t.gems} more ${PRICES.life - t.gems === 1 ? "gem" : "gems"} for a life.`;
  if (t.lives >= 9) return "You have nine lives, the most there are. A wish is all he can still give.";
  const wish = `A continue brings ${t.again} lives, but starts the level again and takes gems and Genies.`;
  return t.again > 2 ? `Ten gems buy 2 lives or 1 wish. ${wish}` : `Two lives are worth more than a wish. ${wish}`;
}
/** What the Genie's mouth shows, and how often in a hundred: the game never shows the same twice running. */
export const BONUS: [gives: string, inHundred: number][] = [
  ["Extra life", 16],
  ["1 gem", 23],
  ["5 apples", 23],
  ["Jafar: all tries lost", 38],
];

export const pedlarPanel: PagePanel<AladdinPanelView> = {
  id: "pedlar",
  title: "Pedlar",
  draw(root, { trade: t }, size) {
    const box = page(root, t, size);
    if (!box) return;
    if (!t) {
      box.replaceChildren(el("p", "", "Play to see the pedlar’s prices and the Genie’s bonus."), el("span"));
      return;
    }
    const cell = (text: string, cls = "") => el("b", cls, text);
    const shop = el("div", "al-shop");
    if (!t.bonus) {
      shop.append(el("h3", "", "Pedlar"), cell("Yours"), cell(`${t.gems} ${t.gems === 1 ? "gem" : "gems"}`));
      for (const o of offers(t)) {
        const can = o.left >= 0;
        shop.append(
          el("span", "", `${o.name}: ${o.price} gems`),
          cell(`${o.what} ${o.from} → ${o.to}`, can && o.to > o.from ? "good" : ""),
          cell(can ? `${o.left} left` : `${-o.left} short`, can ? "" : "bad"),
        );
      }
      box.replaceChildren(
        shop,
        el("p", "", advice(t)),
        el("p", "", "Stand at the face for a life or at the scroll for a wish, and press Up."),
      );
    } else box.replaceChildren();
    const bonus = el("div", "al-shop");
    bonus.append(el("h3", "", "Genie’s bonus"), cell("Tries"), cell(String(t.tokens), t.tokens ? "good" : ""));
    for (const [gives, often] of BONUS) bonus.append(el("span", "", gives), cell(""), cell(`${often} in 100`));
    box.append(bonus);
    if (t.bonus)
      box.append(
        el("p", "", "Watch the mouth: each picture stands for a sixth of a second. Jafar takes every try you still have."),
        el("span"),
      );
  },
};

interface Press {
  show: keyof Asked;
}
const status = look.wrap(statusPanel);
const RIDE = "Rug Ride";
export const pagePanels: PagePanels<AladdinPanelView> = {
  // The apples' count goes to the bottom-right corner of a wide picture; the top-right is free.
  oneScreenTabs: { top: true },
  open({ rom, kept, keep, store }) {
    const known = rom && knownCode(rom) ? rom : null;
    const before = kept.shown as Partial<Asked> | undefined;
    const shown: Asked = { secrets: before?.secrets === true, how: before?.how === true };
    let gameStyle: GameStyleView | null = null;
    let art: { level: string; key: string; stored: boolean; top: number; signs: Record<string, Sign> } | null = null;
    return {
      observe(ram) {
        const view = aladdinView(ram);
        const playing = known !== null && inLevel(ram);
        const drawn = playing && art?.level === levelKey(ram) ? art : null;
        const ride = view.on && view.level === RIDE;
        return {
          ...view,
          gameStyle,
          map: drawn && !ride ? levelMap(known!, ram) : null,
          ride,
          foes: playing ? nearFoes(ram) : [],
          guardian: playing ? guardian(ram) : null,
          trade: known && trade(ram),
          art: drawn && { key: drawn.key, stored: drawn.stored, top: drawn.top, signs: drawn.signs },
          shown: { ...shown },
        };
      },
      act(action) {
        const part = (action as Partial<Press> | null)?.show;
        if (part !== "secrets" && part !== "how") return;
        shown[part] = !shown[part];
        keep("shown", { ...shown });
      },
      event(ev) {
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
        const made = artPictureFromEvent(ev);
        if (!made) return;
        rememberArtPicture(made.key, made.bytes);
        const now = {
          level: ev.fields.areaKey ?? "",
          key: made.key,
          stored: false,
          top: Number(ev.fields.rows) * 8,
          signs: JSON.parse(ev.fields.signs ?? "{}") as Record<string, Sign>,
        };
        art = now;
        void store
          ?.set(ART_STORE_KEY, made.bytes)
          .then(() => {
            now.stored = true;
          })
          .catch(() => {});
      },
    };
  },
  style: STYLE + look.css,
  panels: [status, look.wrap(mapPanel), look.wrap(foesPanel), look.wrap(guardianPanel), look.wrap(pedlarPanel)],
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  first: "map",
  // The page that belongs to the moment comes by itself.
  follow: (v) => (v.trade?.bonus ? "pedlar" : v.guardian ? "guardian" : null),
  quick: { label: "Map", panel: "map", key: "n" },
  // The bar left of the picture where the view keeps the console's size (the carpet ride, the bonus stages).
  margin: status,
};
