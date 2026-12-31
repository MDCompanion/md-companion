// The Ecco games' panels: the level map (eccomappanel.ts), fed by the game module's watcher and
// work RAM, and Status: air and health as bars and the level's name, shown while the map is (Ecco
// swimming in a level). Each game gives its map facts and how to read its status.

import type { PageObserver, PagePanel, PagePanels } from "../../companion-kit/src/pagepanels.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import { eccoPagePanels } from "./eccomappanel.ts";
import type { EccoMapFacts, EccoMapView } from "./eccomap.ts";
import { gameStyleFromEvent } from "./gamestyle.ts";
import type { GameStyleView } from "./gamestyle.ts";
import type { PanelStyle } from "./panelstyle.ts";
import { drewAlready } from "./panelfit.ts";

export interface EccoStatus {
  /** The level's own number. */
  level: number;
  /** The level's name; "" when the game has none for this number. */
  name: string;
  /** 0 to 1 of a full meter each. */
  air: number;
  health: number;
}

/** A game's status from one work-RAM snapshot and its ROM (for names kept there). */
export type EccoStatusReader = (ram: Uint8Array, rom: Uint8Array) => EccoStatus;

export interface EccoViews {
  map: EccoMapView;
  /** Null while the map is off (the opening, the title, the password screen, level cards). */
  status: EccoStatus | null;
  gameStyle?: GameStyleView;
}

const STATUS_STYLE = `
  .eccos { display: flex; flex-direction: column; gap: calc(var(--mm) * 3); width: 100%; height: 100%; overflow: auto; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 5.2); color: #dfe4ec; }
  .eccos .level { font-size: calc(var(--mm) * 6); line-height: calc(var(--mm) * 7.5); font-weight: 650; }
  .eccos .row { display: grid; grid-template-columns: calc(var(--mm) * 16) 1fr calc(var(--mm) * 12); align-items: center; gap: calc(var(--mm) * 2); }
  .eccos .bar { height: calc(var(--mm) * 6); border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1); background: #0b0d12; overflow: hidden; }
  .eccos .fill { height: 100%; }
  .eccos .air .fill { background: #5fb8ff; }
  .eccos .health .fill { background: #f2d488; }
  .eccos .low .fill { background: #ff6a5a; }
  .eccos .pc { text-align: right; }
  .eccos .note { color: #9aa3b5; }
`;

/** A meter under this part of full is drawn in red. */
export const LOW = 0.25;

/** The text of a status, plain (also what a test reads). */
export function statusLines(s: EccoStatus): { level: string; air: string; health: string } {
  const pc = (v: number) => `${Math.round(v * 100)}%`;
  return { level: s.name || `Level ${s.level}`, air: pc(s.air), health: pc(s.health) };
}

function row(name: string, kind: string): HTMLElement {
  const r = document.createElement("div");
  r.className = `row ${kind}`;
  const label = document.createElement("div");
  label.textContent = name;
  const bar = document.createElement("div");
  bar.className = "bar";
  const fill = document.createElement("div");
  fill.className = "fill";
  bar.append(fill);
  const pc = document.createElement("div");
  pc.className = "pc";
  r.append(label, bar, pc);
  return r;
}

function paintRow(r: HTMLElement, part: number, text: string): void {
  r.classList.toggle("low", part < LOW);
  r.querySelector<HTMLElement>(".fill")!.style.width = `${part * 100}%`;
  r.querySelector<HTMLElement>(".pc")!.textContent = text;
}

const statusPanel: PagePanel<EccoViews> = {
  id: "status",
  title: "Status",
  draw(root, views, size) {
    let box = root.querySelector<HTMLElement>(".eccos");
    if (!box) {
      box = document.createElement("div");
      box.className = "eccos";
      const level = document.createElement("div");
      level.className = "level";
      box.append(level, row("Air", "air"), row("Health", "health"));
      root.replaceChildren(box);
    }
    if (drewAlready(box, views.status, size)) return;
    const s = views.status;
    const level = box.querySelector<HTMLElement>(".level")!;
    const [air, health] = box.querySelectorAll<HTMLElement>(".row");
    air.hidden = health.hidden = !s;
    level.className = s ? "level" : "note";
    if (!s) {
      level.textContent = "Status appears as Ecco swims through a level.";
      return;
    }
    const lines = statusLines(s);
    level.textContent = lines.level;
    paintRow(air, s.air, lines.air);
    paintRow(health, s.health, lines.health);
  },
};

/** The map's observer, with the status read from the same work RAM while the map is on. */
class EccoObserver implements PageObserver<EccoViews> {
  private ram: Uint8Array | null = null;
  private style: GameStyleView | null = null;
  private styles = 0;
  private readonly map: PageObserver<EccoMapView>;
  private readonly read: EccoStatusReader;
  private readonly rom: Uint8Array;
  constructor(map: PageObserver<EccoMapView>, read: EccoStatusReader, rom: Uint8Array) {
    this.map = map;
    this.read = read;
    this.rom = rom;
  }
  take(frame: number, ram: Uint8Array | null, events: HookEvent[]): void {
    this.map.take(frame, ram, events);
    if (ram) this.ram = ram;
    for (const ev of events) {
      const s = gameStyleFromEvent(ev);
      if (!s) continue;
      this.style = s;
      this.styles++;
    }
  }
  version(): string {
    return `${this.map.version?.() ?? ""}|${this.styles}|${JSON.stringify(this.status(this.map.views()))}`;
  }
  private status(map: EccoMapView): EccoViews["status"] {
    return map.on && this.ram ? this.read(this.ram, this.rom) : null;
  }
  views(): EccoViews {
    const map = this.map.views();
    return {
      map,
      status: this.status(map),
      ...(this.style ? { gameStyle: this.style } : {}),
    };
  }
}

/** The Map and Status panels for one Ecco game, optionally dressed in the game's own look. */
export function eccoStatusPanels(facts: EccoMapFacts, read: EccoStatusReader, look?: PanelStyle): PagePanels<EccoViews> {
  const maps = eccoPagePanels(facts);
  const mapPanel = maps.panels[0];
  const panels: PagePanel<EccoViews>[] = [
    {
      id: mapPanel.id,
      title: mapPanel.title,
      ownDrags: mapPanel.ownDrags,
      draw: (root, views, size, tools) => mapPanel.draw(root, views.map, size, tools),
    },
    statusPanel,
  ];
  return {
    observe: async (context) => new EccoObserver(await maps.observe!(context), read, context.rom),
    style: `${maps.style ?? ""}${STATUS_STYLE}${look ? look.css : ""}`,
    panels: look ? panels.map((p) => look.wrap(p)) : panels,
    ...(look ? { displaySettings: [look.display], dress: (p) => look.wrap(p) } : {}),
    oneScreenTabs: {},
  };
}
