// Drawing Shadowrun's hired runners panel (runners.ts gives the view). Browser only, except
// runnerDanger, hireLabel, ammoLine and runnerSummary, which are pure. Shared by the panels
// (pagepanels.ts) and the column beside the game on the PC (page.ts); sizes in `var(--mm)`.

import { low } from "../panels.ts";
import type { HireKind, HiredRunner, RunnersView } from "../runners.ts";

export const RUNNERS_STYLE = `
  .sr-runners { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.4); height: 100%; min-height: 0; font-size: calc(var(--mm) * 4); line-height: calc(var(--mm) * 4.8); }
  .sr-runners .sr-sum { flex: none; color: #9aa3b5; font-size: calc(var(--mm) * 3.8); line-height: calc(var(--mm) * 4.8); }
  .sr-runner { border: 1px solid #262c3a; border-radius: calc(var(--mm) * 1); background: #181d28; padding: calc(var(--mm) * 1.1) calc(var(--mm) * 1.5); display: flex; flex-direction: column; gap: calc(var(--mm) * 0.9); }
  .sr-runner.danger { border: 2px solid #c0392b; background: #2a1214; }
  .sr-runner-head { display: flex; align-items: baseline; gap: calc(var(--mm) * 1.2); }
  .sr-runner-head b { font-weight: 650; color: #f2f4f8; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sr-runner-badge { flex: none; font-size: calc(var(--mm) * 3.1); line-height: calc(var(--mm) * 4); padding: 0 calc(var(--mm) * 1); border-radius: calc(var(--mm) * 0.8); background: #c0392b; color: #fff; font-weight: 650; }
  .sr-runner-hire { flex: none; font-size: calc(var(--mm) * 3.4); color: #f2d16b; white-space: nowrap; }
  .sr-runner .sr-health { margin: 0; gap: calc(var(--mm) * 1.2); }
  .sr-runner .sr-bar { height: calc(var(--mm) * 5.2); }
  .sr-runner .sr-bar em { font-size: calc(var(--mm) * 3.6); line-height: calc(var(--mm) * 5.2); }
  .sr-runner .sr-bar.low { outline: 1px solid #ffd34d; }
  .sr-runner-gear { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: calc(var(--mm) * 0.4) calc(var(--mm) * 2); font-size: calc(var(--mm) * 3.6); line-height: calc(var(--mm) * 4.4); font-variant-numeric: tabular-nums; }
  .sr-runner-weapon { color: #dfe4ec; font-weight: 550; }
  .sr-runner-ammo { color: #9aa3b5; }
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** True when a runner is under a third of physical or mental health (same threshold as the danger line). Pure. */
export function runnerDanger(r: Pick<HiredRunner, "physical" | "mental">): boolean {
  return low(r.physical) || low(r.mental);
}

/** The hire term in words. Pure. */
export function hireLabel(hire: HireKind): string {
  return hire === "life" ? "For life" : "Single run";
}

/** Ammunition or weapon mode in one short phrase. Pure. */
export function ammoLine(r: Pick<HiredRunner, "weaponKind" | "rounds" | "clips">): string {
  if (r.weaponKind === "gun") {
    const rounds = r.rounds ?? 0;
    const clips = r.clips ?? 0;
    return `${rounds} round${rounds === 1 ? "" : "s"}, ${clips} clip${clips === 1 ? "" : "s"}`;
  }
  if (r.weaponKind === "grenade") return `${r.rounds ?? 0} left`;
  if (r.weaponKind === "spell") return "Spell";
  if (r.weaponKind === "item") return "";
  return "Unarmed";
}

/** One-line summary when no runner is shown, or count of runners hired. Pure. */
export function runnerSummary(v: RunnersView): string {
  if (!v.on) return "Start a game to see this.";
  if (!v.runners.length) return "No runners hired.";
  return `${v.runners.length} runner${v.runners.length === 1 ? "" : "s"} hired.`;
}

/**
 * The hired runners panel: one compact card per hired runner with name, physical and mental health
 * bars (danger-highlighted when low), readied weapon or spell, rounds and clips, and hire term.
 * Fits two runners on the 1280 x 960 panel page without scrolling.
 */
export function drawRunners(root: HTMLElement, v: RunnersView): void {
  const host = el("div", "sr-runners");
  if (!v.on || !v.runners.length) {
    host.append(el("div", "sr-sum", runnerSummary(v)));
    root.replaceChildren(host);
    return;
  }
  for (const r of v.runners) {
    const hurt = runnerDanger(r);
    const down = r.physical === 0 || r.mental === 0;
    const card = el("div", `sr-runner${hurt ? " danger" : ""}`);
    const head = el("div", "sr-runner-head");
    head.append(el("b", "", r.name));
    if (hurt) head.append(el("span", "sr-runner-badge", down ? "Down" : "Low"));
    head.append(el("span", "sr-runner-hire", hireLabel(r.hire)));
    const health = el("div", "sr-health");
    const bar = (kind: string, label: string, tenths: number) => {
      const state = tenths === 0 ? " down" : tenths <= 5 ? " hurt" : "";
      const mark = low(tenths) ? " low" : "";
      const b = el("span", `sr-bar ${kind}${state}${mark}`);
      const fill = el("i");
      fill.style.width = `${Math.max(0, Math.min(100, tenths * 10))}%`;
      b.append(fill, el("em", "", `${label} ${tenths * 10}%`));
      health.append(b);
    };
    bar("physical", "Physical", r.physical);
    bar("mental", "Mental", r.mental);
    const gear = el("div", "sr-runner-gear");
    gear.append(el("span", "sr-runner-weapon", r.weapon), el("span", "sr-runner-ammo", ammoLine(r)));
    card.append(head, health, gear);
    host.append(card);
  }
  root.replaceChildren(host);
}
