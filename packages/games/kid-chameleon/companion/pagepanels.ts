import { look } from "./panelstyle.ts";
import { type GameStyleView, gameStyleFromEvent } from "../../shared/gamestyle.ts";
import type { PagePanels, PagePanel, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { EccoMapObserver, type EccoMapView } from "../../shared/eccomap.ts";
import { drawArrow } from "../../shared/arrow.ts";
import { ArtMapCanvas } from "../../shared/artmappanel.ts";
import { picture, eccoPagePanels } from "../../shared/eccomappanel.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { el } from "../../shared/dom.ts";
import { u16 } from "../../shared/bytes.ts";
import { facts, LEVEL, KID_X, KID_Y } from "../map.ts";

// Helmet numbers follow the published variables list (see the RAM guide).
const helmets = [
  "No helmet",
  "Skycutter",
  "Cyclone",
  "Red Stealth",
  "Eyeclops",
  "Juggernaut",
  "Iron Knight",
  "Berzerker",
  "Maniaxe",
  "Micromax",
];
const woods = ["Blue Lake Woods I", "Blue Lake Woods II", "Highwater Pass I"];
function next(level: number, x: number, y: number, helmet: number) {
  if (level === 51) return "Defeat the boss to reveal the flag at the lower left.";
  if (level === 0) return "Cross the slopes and bridges to the flag on the right.";
  if (level === 1) {
    if (y > 400) {
      if (x < 1840) return "Follow the cave to the right.";
      if (x < 1940 && y > 510) return "Break the low ceiling with jumps. Leave room for a running jump.";
      return "Jump onto the pad at the right end and press Down.";
    }
    if (x < 384) return "Drop down the well before the rock wall.";
    return "Cross the woods to the flag on the right.";
  }
  if (level === 2 && y > 1500 && x < 160)
    return helmet === 7 ? "Run right through the wall." : "Jump under the prize blocks for the Berzerker helmet.";
  return "";
}
export function status(r: Uint8Array) {
  if (!facts.levelSize(r)) return null;
  const level = u16(r, LEVEL),
    helmet = u16(r, 0xfc46);
  const minutes = u16(r, 0xfc22),
    tens = u16(r, 0xfc20),
    ones = u16(r, 0xfc1e);
  return {
    name: level === 51 ? "Plethora" : (woods[level] ?? "Level ID " + level),
    form: helmets[helmet] ?? "Changing helmet",
    time: minutes + ":" + tens + ones,
    hp: u16(r, 0xfc40),
    lives: u16(r, 0xfc3e),
    diamonds: u16(r, 0xfc42),
    goal: next(level, u16(r, KID_X), u16(r, KID_Y), helmet),
  };
}
// Abilities from the Genesis manual, under The Helmets.
const abilities = [
  "",
  "Use Special to ride upside down.",
  "Use Special to spin and fly.",
  "Use Special to swing your sword.",
  "Use Special to reveal hidden blocks.",
  "Use Special to fire from your tank.",
  "Use Special to climb walls.",
  "Build up speed to smash weak blocks.",
  "Use Special to throw an axe.",
  "Fit through tight spaces and cling to walls.",
];

type View = {
  gameStyle: GameStyleView | null;
  player: ReturnType<typeof status>;
  ability: string;
  hintRevision: number;
  scene: number;
  map: EccoMapView;
};

function makeStatus(root: HTMLElement) {
  const box = el("div", "kidStats");
  const button = el("button", "kidButton", "Hint");
  const clue = el("p", "kidClue");
  button.type = "button";
  button.onclick = () => {
    clue.hidden = !clue.hidden;
    button.setAttribute("aria-expanded", String(!clue.hidden));
  };
  box.append(el("div", "kidReadout"), button, clue);
  root.replaceChildren(box);
  return box;
}

const statusPanel: PagePanel<View> = {
  id: "status",
  title: "Status",
  draw(root, { player, ability, hintRevision }, size) {
    const box = root.querySelector<HTMLElement>(".kidStats") ?? makeStatus(root);
    if (drewAlready(box, [player, ability, hintRevision], size)) return;
    const readout = box.querySelector(".kidReadout")!;
    const button = box.querySelector("button")!;
    const clue = box.querySelector<HTMLParagraphElement>(".kidClue")!;
    if (box.dataset.hintRevision !== String(hintRevision)) {
      box.dataset.hintRevision = String(hintRevision);
      clue.hidden = true;
      button.setAttribute("aria-expanded", "false");
    }
    clue.textContent = player?.goal ?? "";
    button.hidden = !player?.goal;
    if (!player) {
      readout.textContent = "Start a level";
      return;
    }
    readout.replaceChildren(
      el("strong", "", player.name),
      el("div", "", player.form),
      el("b", "", player.time),
      el("div", "", "Health " + player.hp + " · Lives " + player.lives),
      el("div", "", "Diamonds " + player.diamonds),
    );
    if (ability) readout.append(el("p", "", ability));
  },
};

/** At most 480 by 320 game pixels, clamped to the level at its edges. */
export function nearby(v: EccoMapView) {
  const w = Math.min(v.width, Math.floor(480 / v.square));
  const h = Math.min(v.height, Math.floor(320 / v.square));
  const x = Math.round((v.at?.x ?? 0) / v.square - w / 2);
  const y = Math.round((v.at?.y ?? 0) / v.square - h / 2);
  return { x: Math.max(0, Math.min(x, v.width - w)), y: Math.max(0, Math.min(y, v.height - h)), w, h };
}

function makeMap(root: HTMLElement) {
  const box = el("div", "eccomap kidMap");
  const controls = el("div", "kidMapControls");
  const kid = el("button", "kidButton", "Kid");
  const level = el("button", "kidButton", "Level");
  kid.title = "Follow Kid";
  level.title = "Show the whole level";
  for (const button of [kid, level]) button.type = "button";
  controls.append(kid, level);
  const chart = el("div", "kidChart");
  const canvas = el("canvas");
  canvas.setAttribute("aria-label", "Map with Kid marked by an arrow and the screen outlined");
  chart.append(canvas);
  box.append(controls, chart, el("div", "note"));
  root.replaceChildren(box);
  return box;
}

const viewports = new WeakMap<HTMLCanvasElement, ArtMapCanvas>();

function paint(box: HTMLElement, v: EccoMapView, size: PanelSize, whole: boolean, reset: boolean) {
  const canvas = box.querySelector("canvas")!;
  const chart = canvas.parentElement!;
  const width = chart.clientWidth;
  const height = chart.clientHeight;
  if (!width || !height) return;
  let viewport = viewports.get(canvas);
  if (!viewport) {
    viewport = new ArtMapCanvas(canvas, "fit");
    viewports.set(canvas, viewport);
  }
  // Use the same draggable, zoomable map in both modes. Keep the close-up local on wide screens too.
  const crop = nearby(v);
  const scale = Math.min(width / crop.w, height / crop.h);
  const sq = v.square;
  viewport.update({
    areaKey: box.dataset.scene!,
    picture: picture(box, v),
    viewW: whole ? width : Math.floor(crop.w * scale),
    viewH: whole ? height : Math.floor(crop.h * scale),
    baseScale: whole ? "fit" : scale,
    target: v.at ? { x: v.at.x / sq, y: v.at.y / sq } : null,
    overlay(o) {
      const { ctx, dpr } = o;
      if (v.screen) {
        const { x, y, width: w, height: h } = v.screen;
        const a = o.toCanvas(x / sq, y / sq);
        const b = o.toCanvas((x + w) / sq, (y + h) / sq);
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = Math.max(1, Math.round(dpr));
        ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      }
      if (v.at) {
        const p = o.toCanvas(v.at.x / sq, v.at.y / sq);
        drawArrow(ctx, p.x, p.y, v.at.angle, Math.round(3 * size.mm * dpr));
      }
    },
  });
  if (reset) viewport.zoomTo("default");
}

const mapPanel: PagePanel<View> = {
  id: "map",
  title: "Map",
  draw(root, { map, player, scene }, size) {
    const box = root.querySelector<HTMLElement>(".kidMap") ?? makeMap(root);
    if (drewAlready(box, [map, player?.name, scene], size)) return;
    const [kid, level] = box.querySelectorAll("button");
    const chart = box.querySelector<HTMLElement>(".kidChart")!;
    const controls = box.querySelector<HTMLElement>(".kidMapControls")!;
    const note = box.querySelector<HTMLElement>(".note")!;
    if (box.dataset.scene !== String(scene)) {
      box.dataset.scene = String(scene);
      box.dataset.mode = "kid";
    }
    chart.hidden = controls.hidden = !map.on;
    if (!map.on) {
      note.textContent = player ? "Reading the level…" : "Start a level";
      return;
    }
    const show = (whole: boolean, reset = false) => {
      box.dataset.mode = whole ? "level" : "kid";
      kid.setAttribute("aria-pressed", String(!whole));
      level.setAttribute("aria-pressed", String(whole));
      note.textContent = "Arrow marks Kid. Box shows screen.";
      paint(box, map, size, whole, reset);
    };
    kid.onclick = () => show(false, true);
    level.onclick = () => show(true, true);
    show(box.dataset.mode === "level");
  },
};

export const pagePanels: PagePanels<View> = {
  oneScreenTabs: {},
  panels: [statusPanel, mapPanel].map((p) => look.wrap(p)),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  margin: look.wrap(statusPanel),
  quick: { label: "Map", panel: "map", key: "n" },
  style:
    look.css +
    eccoPagePanels(facts).style +
    `.kidStats,.kidReadout{display:grid;gap:calc(1 * var(--mm))}
    .kidStats{font-size:calc(5 * var(--mm))}
    .kidStats p{margin:0;line-height:1.3}.kidStats strong{color:#ffc74d}.kidStats b{font-size:1.7em;font-variant-numeric:tabular-nums}
    .kidButton{justify-self:start;min-height:calc(9 * var(--mm));padding:.12em .5em;color:inherit;font:inherit;
      background:transparent;border:1px solid #8793a8;border-radius:.2em;cursor:pointer}
    .kidButton[aria-pressed=true],.kidButton[aria-expanded=true]{border-color:currentColor;background:#263044}
    .kidButton:focus-visible{outline:2px solid currentColor;outline-offset:-3px}
    .kidMapControls{display:flex;gap:calc(1 * var(--mm));flex:none;font-size:calc(4 * var(--mm))}
    .kidChart{position:relative;flex:1 1 auto;min-height:0}
    .kidChart canvas{position:absolute;inset:0;margin:auto;touch-action:none}
    .kidStats [hidden]{display:none}
    `,
  async observe() {
    let map = new EccoMapObserver(facts);
    let gameStyle: GameStyleView | null = null;
    let player: View["player"] = null;
    let level: number | null = null;
    let ability = "";
    let hintRevision = 0;
    let scene = 0;
    return {
      take(frame, ram, events) {
        for (const e of events) gameStyle = gameStyleFromEvent(e) ?? gameStyle;
        const jumped = events.some((e) => e.kind === "jump");
        if (jumped) map = new EccoMapObserver(facts);
        if (ram || jumped) {
          const nextPlayer = ram ? status(ram) : null;
          const nextLevel = ram && nextPlayer ? u16(ram, LEVEL) : null;
          if (jumped || level !== nextLevel) scene++;
          if (jumped || level !== nextLevel || player?.goal !== nextPlayer?.goal) hintRevision++;
          level = nextLevel;
          player = nextPlayer;
          ability = ram && player ? (abilities[u16(ram, 0xfc46)] ?? "") : "";
        }
        map.take(frame, ram, events);
      },
      views: () => ({ gameStyle, player, ability, hintRevision, scene, map: map.views() }),
    };
  },
};
