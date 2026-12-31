import type { PagePanel, PagePanels } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, artPictureFromEvent, rememberArtPicture } from "../../shared/artmap.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import {
  type ActMap,
  actKey,
  actMap,
  type Guardian,
  guardian,
  type Hunt,
  hunt,
  knownTables,
  RINGS_FOR_STAGE,
  type Stage,
  specialStage,
} from "../act.ts";
import { actView, type ActView } from "../status.ts";
import { mapPanel } from "./actmap.ts";
import { look } from "./panelstyle.ts";

/** What the player asked to see, each kept: the easily missed on the map, how a guardian is beaten. */
export interface Asked {
  secrets: boolean;
  how: boolean;
}
export type PanelView = {
  /** The act (null outside one). */
  act: ActView;
  map: ActMap | null;
  hunt: Hunt | null;
  stage: Stage | null;
  guardian: Guardian | null;
  /** The key of the act's picture ("" while there is none), and whether it is in the storage. */
  art: string;
  stored: boolean;
  shown: Asked;
  /** The game look its watcher sends (gamestyle.ts). */
  gameStyle: GameStyleView | null;
};

const style =
  `
.s2-run{height:100%;display:flex;flex-direction:column;align-items:center;gap:calc(var(--mm)*2);overflow:auto;font-size:calc(var(--mm)*4)}
.s2-run h3{margin:0;color:#ffdb56;font-size:calc(var(--mm)*5)}
.s2-run .scores{display:grid;grid-template-columns:auto auto;gap:calc(var(--mm)*2) calc(var(--mm)*4);font-size:calc(var(--mm)*5);font-variant-numeric:tabular-nums}
.s2-run b{color:#ffdb56;text-align:right}
.s2-run .empty{color:#ff8787}
.s2-run .good{color:#5dff8a}
.s2-run .air{font-size:calc(var(--mm)*5);font-variant-numeric:tabular-nums}
.s2-run .air.low{color:#ff956e;border:2px solid currentColor;border-radius:4px;padding:0 calc(var(--mm)*2);font-weight:bold}
.s2-act{gap:0;overflow:hidden}
.s2-top,.s2-words{flex:none;align-self:stretch}
.s2-top{display:flex;justify-content:space-between;align-items:center;gap:calc(var(--mm)*2);padding-bottom:calc(var(--mm)*1);font-size:calc(var(--mm)*5)}
.s2-room{flex:1;min-height:0;align-self:stretch}
.s2-taps{display:flex;gap:calc(var(--mm)*2);padding-top:calc(var(--mm)*1.5)}
.s2-tap{flex:1;min-height:calc(var(--mm)*12);padding:0 calc(var(--mm)*1);font:inherit;font-size:calc(var(--mm)*5);white-space:nowrap;color:inherit;background:#12305c;border:2px solid #6aa0e0;border-radius:4px}
.s2-tap[aria-pressed="true"]{border-color:#5dff8a;color:#5dff8a}
.s2-key{display:flex;flex-wrap:wrap;gap:calc(var(--mm)*.6) calc(var(--mm)*4);padding-top:calc(var(--mm)*1);font-size:calc(var(--mm)*5)}
.s2-key>span{display:flex;align-items:center;gap:calc(var(--mm)*1.2)}
.s2-key b{display:inline-block;width:calc(var(--mm)*5.6);height:calc(var(--mm)*5.6);border-radius:50%;color:#000;text-align:center;font:bold calc(var(--mm)*4.6)/1.2 system-ui,sans-serif}
.s2-key b.dot{width:calc(var(--mm)*3.4);height:calc(var(--mm)*3.4)}
.s2-page{justify-content:space-evenly}
.s2-page .scores{row-gap:calc(var(--mm)*.6)}
.s2-page .huge{font-size:calc(var(--mm)*12);line-height:1.1;font-variant-numeric:tabular-nums}
.s2-page p{margin:0;max-width:100%;font-size:calc(var(--mm)*5);text-align:center}
.s2-page .s2-tap{flex:none;padding:0 calc(var(--mm)*6)}
.s2-pips{display:flex;gap:calc(var(--mm)*1.5);align-self:stretch}
.s2-pips i{flex:1;height:calc(var(--mm)*6);border:2px solid #ff8787;box-sizing:border-box}
.s2-pips i.on{background:#ff5a4a}
.s2-gems{display:flex;gap:calc(var(--mm)*4);padding:calc(var(--mm)*1) 0}
.s2-gems i{width:calc(var(--mm)*6);height:calc(var(--mm)*6);box-sizing:border-box;border:2px solid #7fb4e8;transform:rotate(45deg)}
.s2-gems i.on{background:#5dff8a;border-color:#fff}
` + look.css;
export function scores(v: NonNullable<ActView>) {
  return [
    ["Rings", String(v.rings)],
    ["Time", v.time],
    ["Score", String(v.score)],
    ["Lives", String(v.lives)],
  ];
}
/** The page's own box, or null when it already shows these values at this size. */
function page(root: HTMLElement, className: string, view: unknown, size: Parameters<typeof drewAlready>[2]): HTMLElement | null {
  let box = root.querySelector<HTMLElement>(".s2-run");
  if (!box) {
    box = el("div", "s2-run" + className);
    root.replaceChildren(box);
  }
  return drewAlready(box, view, size) ? null : box;
}
const statusPanel: PagePanel<PanelView> = {
  id: "status",
  title: "Status",
  draw(root, { act: v }, size) {
    const box = page(root, "", v ? [v.title, v.air, scores(v)] : null, size);
    if (!box) return;
    box.replaceChildren(el("h3", "", v?.title ?? "Play in one-player mode"));
    if (!v) return;
    if (v.air != null) {
      const low = v.air <= 10;
      box.append(el("div", low ? "air low" : "air", (low ? "Low air " : "Air ") + v.air + " s"));
    }
    const grid = el("div", "scores");
    for (const [label, n] of scores(v)) grid.append(el("span", "", label), el("b", label === "Rings" && !v.rings ? "empty" : "", n));
    box.append(grid);
  },
};

const more = (n: number) => (n > 0 ? `${n} more` : "Ready");
/** What the rings are for, a line each: what it is, how far, and whether it is there. */
export function ringRows(h: Hunt): [label: string, value: string, good: boolean][] {
  const had = h.emeralds.filter(Boolean).length;
  const rows: [string, string, boolean][] = [["Rings held", String(h.rings), false]];
  if (h.laid) rows.push(["In the act", `${h.lying} of ${h.laid} left`, false]);
  if (h.boxed) rows.push(["In monitors", String(h.boxed), false]);
  if (h.life) rows.push([`Extra life at ${h.life}`, more(h.life - h.rings), false]);
  if (had < 7 && h.allPosts) {
    rows.push(["Special stage at 50", more(RINGS_FOR_STAGE - h.rings), h.rings >= RINGS_FOR_STAGE && h.posts > 0]);
    rows.push(["Star posts for it", `${h.posts} of ${h.allPosts}`, false]);
  }
  if (!h.tails)
    rows.push([
      "Super Sonic",
      h.super ? "Now" : had < 7 ? `${7 - had} emeralds more` : h.rings >= RINGS_FOR_STAGE ? "Jump" : more(RINGS_FOR_STAGE - h.rings),
      h.super || (had === 7 && h.rings >= RINGS_FOR_STAGE),
    ]);
  return rows;
}
/** The special stage in one sentence: what is still to do. */
export function stageWords(s: Stage): { text: string; good: boolean } {
  const short = s.wants - s.rings;
  if (short <= 0) return { text: "Enough. Keep clear of the bombs.", good: true };
  if (s.ahead < short) return { text: `${short} more, but only ${s.ahead} ahead`, good: false };
  return { text: `${short} more. ${s.ahead} still ahead`, good: true };
}
function gems(emeralds: readonly boolean[]): HTMLElement {
  const row = el("div", "s2-gems");
  row.append(...emeralds.map((had) => el("i", had ? "on" : "")));
  return row;
}
const ringsPanel: PagePanel<PanelView> = {
  id: "rings",
  title: "Rings",
  draw(root, { act, hunt: h, stage }, size) {
    const box = page(root, " s2-page", [act?.title, h, stage], size);
    if (!box) return;
    if (stage) {
      const words = stageWords(stage);
      box.replaceChildren(
        el("h3", "", `Special stage ${stage.stage}`),
        el("p", "", `Part ${stage.part} of ${stage.parts}`),
        el("div", "huge", `${stage.rings} of ${stage.wants}`),
        el("p", words.good ? "good" : "empty", words.text),
        gems(stage.emeralds),
      );
      return;
    }
    if (!act || !h) {
      box.replaceChildren(el("h3", "", "Play in one-player mode"));
      return;
    }
    const grid = el("div", "scores");
    for (const [label, value, good] of ringRows(h)) grid.append(el("span", "", label), el("b", good ? "good" : "", value));
    box.replaceChildren(el("h3", "", act.title), grid, gems(h.emeralds));
    if (h.lying) box.append(el("p", "", "All rings of the act: 50000 points"));
  },
};
const guardianPanel: PagePanel<PanelView> = {
  id: "guardian",
  title: "Guardian",
  draw(root, { guardian: g, shown }, size, tools) {
    const box = page(root, " s2-page", [g, shown.how], size);
    if (!box) return;
    if (!g) {
      box.replaceChildren(el("p", "", "A guardian’s hits show here while you fight one."));
      return;
    }
    const pips = el("div", "s2-pips");
    pips.append(...Array.from({ length: g.all }, (_, n) => el("i", n < g.left ? "on" : "")));
    const button = el("button", "s2-tap", shown.how ? "Hide how" : "Show how");
    button.type = "button";
    button.setAttribute("aria-pressed", String(shown.how));
    button.onclick = () => tools?.act({ show: "how" } satisfies Press);
    box.replaceChildren(
      el("h3", "", g.name),
      el("div", "huge", String(g.left)),
      el("p", "", g.left === 1 ? "hit left" : "hits left"),
      pips,
    );
    if (shown.how) box.append(el("p", g.open ? "good" : "empty", g.open ? "Can be hit now" : "Not now"), el("p", "", g.how));
    box.append(button);
  },
};
interface Press {
  show: keyof Asked;
}
const status = look.wrap(statusPanel);
export const pagePanels: PagePanels<PanelView> = {
  style,
  open({ rom, kept, keep, store }) {
    const tables = rom && knownTables(rom) ? rom : null;
    const before = kept.shown as Partial<Asked> | undefined;
    const shown: Asked = { secrets: before?.secrets === true, how: before?.how === true };
    let gameStyle: GameStyleView | null = null;
    let art = { act: "", key: "", solid: "", stored: false };
    return {
      observe(ram) {
        const act = actView(ram);
        const drawn = act && art.act === actKey(ram) ? art : null;
        return {
          act,
          map: drawn && actMap(tables, ram, drawn.solid),
          hunt: act && hunt(tables, ram),
          stage: specialStage(ram),
          guardian: act && guardian(ram),
          art: drawn?.key ?? "",
          stored: drawn?.stored ?? false,
          shown: { ...shown },
          gameStyle,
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
        const picture = artPictureFromEvent(ev);
        if (!picture) return;
        rememberArtPicture(picture.key, picture.bytes);
        const made = { act: ev.fields.areaKey ?? "", key: picture.key, solid: ev.fields.solid ?? "", stored: false };
        if (made.solid.length !== 512) return;
        art = made;
        void store
          ?.set(ART_STORE_KEY, picture.bytes)
          .then(() => {
            made.stored = true;
          })
          .catch(() => {});
      },
    };
  },
  panels: [status, look.wrap(mapPanel), look.wrap(ringsPanel), look.wrap(guardianPanel)],
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  first: "map",
  // The page that belongs to the moment comes by itself.
  follow: (v) => (v.stage ? "rings" : v.guardian ? "guardian" : null),
  oneScreenTabs: {},
  quick: { label: "Map", panel: "map", key: "n" },
  margin: status,
};
