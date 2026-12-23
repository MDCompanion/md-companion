// Drawing Shadowrun's Goals tab and one-line goal strip (goals.ts gives the view).
// Shared by the panel page / Duo bottom screen (pagepanels.ts) and the PC column (page.ts).

import type { GoalGroup, GoalView } from "../../shared/goals.ts";
import type { GoalAction, GoalsView } from "../goals.ts";

export const GOALS_STORAGE_KEY = "sr.goals";

const GROUP_LABELS: Record<GoalGroup, string> = {
  start: "Getting started",
  main: "Main story",
  side: "Side",
};

export const GOALS_STYLE = `
  .sr-goals { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); height: 100%; min-height: 0; font-size: calc(var(--mm) * 3.8); line-height: calc(var(--mm) * 4.8); color: #dfe4ec; }
  .sr-goals-head { flex: none; display: flex; align-items: center; gap: calc(var(--mm) * 1.5); }
  .sr-goals-head .sr-sum { flex: 1; min-width: 0; color: #c4cad6; font-size: calc(var(--mm) * 3.6); line-height: calc(var(--mm) * 4.4); }
  .sr-goals-head button, .sr-goal-acts button, .sr-goals-off button { min-width:calc(var(--mm)*12); min-height: calc(var(--mm) * 12); border: 2px solid #333a4a; border-radius: calc(var(--mm) * 1.4); background: #1b202b; color: #dfe4ec; font: inherit; font-size: calc(var(--mm) * 3.5); cursor: pointer; padding: calc(var(--mm) * 0.4) calc(var(--mm) * 1.8); }
  .sr-goals-head button:focus-visible, .sr-goal-acts button:focus-visible, .sr-goals-off button:focus-visible, .sr-goalbar:focus-visible { outline: 3px solid #6bc7f2; outline-offset: 1px; }
  .sr-goals-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: calc(var(--mm) * 1.2); padding-right: calc(var(--mm) * 0.5); }
  .sr-goals-group { color: #8a93a6; font-size: calc(var(--mm) * 3.2); font-weight: 650; letter-spacing: 0.04em; text-transform: uppercase; margin-top: calc(var(--mm) * 0.8); }
  .sr-goal { border: 1px solid #262c3a; border-radius: calc(var(--mm) * 1.2); background: #181d28; padding: calc(var(--mm) * 1.2) calc(var(--mm) * 1.6); display: flex; flex-direction: column; gap: calc(var(--mm) * 0.8); }
  .sr-goal.current { border-color: #f2d16b; background: #212419; }
  .sr-goal.done { opacity: 0.58; background: #131720; }
  .sr-goal-row { min-height:calc(var(--mm)*12); display: flex; align-items: center; gap: calc(var(--mm) * 1.4); width: 100%; background: none; border: none; padding: 0; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .sr-goal-tick { flex: none; width: calc(var(--mm) * 4.2); height: calc(var(--mm) * 4.2); border-radius: 50%; border: 2px solid #6bc7f2; display: inline-flex; align-items: center; justify-content: center; font-size: calc(var(--mm) * 3); font-weight: 700; color: #0b0d12; }
  .sr-goal.current .sr-goal-tick { border-color: #f2d16b; }
  .sr-goal.done .sr-goal-tick { border-color: #56d364; background: #56d364; }
  .sr-goal-title { flex: 1; min-width: 0; font-weight: 650; }
  .sr-goal.done .sr-goal-title { font-weight: 500; color: #9aa3b5; text-decoration: line-through; }
  .sr-goal-tag { flex: none; font-size: calc(var(--mm) * 3); color: #8a93a6; white-space: nowrap; }
  .sr-goal.current .sr-goal-tag { color: #f2d16b; }
  .sr-goal-body { margin: 0; color: #c4cad6; font-size: calc(var(--mm) * 3.5); line-height: calc(var(--mm) * 4.5); }
  .sr-goal-hint { margin: 0; padding: calc(var(--mm) * 0.9) calc(var(--mm) * 1.4); border-left: 3px solid #e8c170; background: #2a241240; color: #f2e2b8; font-size: calc(var(--mm) * 3.4); line-height: calc(var(--mm) * 4.4); }
  .sr-goal-acts { display: flex; flex-wrap: wrap; align-items: center; gap: calc(var(--mm) * 1.2); }
  .sr-goal-acts .sr-goal-note { color: #8a93a6; font-size: calc(var(--mm) * 3.2); }
  .sr-goals-fold { min-height:calc(var(--mm)*12); display: flex; align-items: center; gap: calc(var(--mm) * 1); width: 100%; background: none; border: none; padding: calc(var(--mm) * 1) 0; color: #8a93a6; font: inherit; font-size: calc(var(--mm) * 3.5); font-weight: 650; text-align: left; cursor: pointer; }
  .sr-goals-off { display: flex; flex-direction: column; gap: calc(var(--mm) * 1.5); align-items: flex-start; color: #9aa3b5; }
  .sr-goals.small .sr-goal { padding: calc(var(--mm) * 0.9) calc(var(--mm) * 1.2); }
  .sr-goals.small .sr-goal-title { overflow-wrap:anywhere; white-space:normal; }
  .sr-goals.small .sr-goal.open .sr-goal-title { white-space: normal; }
  .sr-goals.small .sr-goals-head button, .sr-goals.small .sr-goal-acts button { min-height: calc(var(--mm) * 12); }
  .sr-goalbar { min-height:calc(var(--mm)*12); display: flex; align-items: center; gap: calc(var(--mm) * 1.2); width: 100%; box-sizing: border-box; margin-bottom: calc(var(--mm) * 1); padding: calc(var(--mm) * 0.6) calc(var(--mm) * 1.2); border: 1px solid #2d3546; border-radius: calc(var(--mm) * 1); background: #181d28; color: #dfe4ec; font: inherit; font-size: calc(var(--mm) * 3.4); line-height: calc(var(--mm) * 4.4); text-align: left; cursor: pointer; overflow: hidden; }
  .sr-goalbar.fresh { border-color: #2f6b3c; background: #1d2a1f; color: #b7f0c0; }
  .sr-goalbar b { flex: none; font-weight: 650; color: #f2d16b; }
  .sr-goalbar.fresh b { color: #b7f0c0; }
  .sr-goalbar span { flex: 1; min-width: 0; white-space:normal; overflow-wrap:anywhere; }
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** Whether Goals are shown (on by default). */
export function goalsEnabled(read?: (key: string) => string | null): boolean {
  try {
    const v = read ? read(GOALS_STORAGE_KEY) : localStorage.getItem(GOALS_STORAGE_KEY);
    return v !== "0";
  } catch {
    return true;
  }
}

export function setGoalsEnabled(on: boolean, write?: (key: string, val: string) => void): void {
  try {
    if (write) write(GOALS_STORAGE_KEY, on ? "1" : "0");
    else localStorage.setItem(GOALS_STORAGE_KEY, on ? "1" : "0");
  } catch {
    // storage unavailable: preference lasts for this session
  }
}

export function goalStatusLabel(g: GoalView, isCurrent: boolean): string {
  if (g.state === "done") return g.doneHow === "player" ? "Ticked" : "Done";
  if (isCurrent) return g.manual ? "Now · manual" : "Now";
  return g.manual ? "Manual" : "";
}

/** One-line text for the Duo bottom screen / compact goal bar. */
export function goalSummaryLine(v: GoalsView, freshTitle = ""): { prefix: string; text: string; fresh: boolean } | null {
  if (!v.on) return null;
  if (freshTitle) return { prefix: "New goal:", text: freshTitle, fresh: true };
  if (v.current) return { prefix: "Goal:", text: v.current.title, fresh: false };
  if (v.done > 0) return { prefix: "Goals:", text: `All ${v.done} open goals done.`, fresh: false };
  return null;
}

/** Draw the one-line goal strip (used on Duo bottom screen and as a quiet new-goal note on second screens). */
export function drawGoalStrip(
  host: HTMLElement,
  v: GoalsView,
  opts: { enabled: boolean; small: boolean; freshTitle: string; onOpen: () => void },
): void {
  const line = opts.enabled && (opts.small || opts.freshTitle) ? goalSummaryLine(v, opts.freshTitle) : null;
  host.hidden = !line;
  if (!line) {
    host.replaceChildren();
    return;
  }
  if (host.firstElementChild?.getAttribute("aria-label") === `${line.prefix} ${line.text}. Open Goals`) return;
  const btn = el("button", `sr-goalbar${line.fresh ? " fresh" : ""}`);
  btn.type = "button";
  btn.setAttribute("aria-label", `${line.prefix} ${line.text}. Open Goals`);
  btn.append(el("b", "", line.prefix), el("span", "", line.text));
  btn.addEventListener("click", opts.onOpen);
  host.replaceChildren(btn);
}

export interface DrawGoalsOptions {
  enabled: boolean;
  small: boolean;
  narrow?: boolean;
  openIds: Set<string>;
  doneFolded: boolean;
  onAction: (action: GoalAction) => void;
  onToggleOpen: (id: string) => void;
  onToggleDoneFold: () => void;
  onToggleEnabled: (on: boolean) => void;
}

function renderGoalCard(g: GoalView, isCurrent: boolean, opts: DrawGoalsOptions): HTMLElement {
  const done = g.state === "done";
  // On roomy screens active goals stay open so what & where are visible at a glance;
  // on Duo (`small`) and for completed goals, tap to expand into details.
  const expanded = opts.small ? opts.openIds.has(g.id) : !done || opts.openIds.has(g.id);
  const card = el("div", `sr-goal${isCurrent && !done ? " current" : ""}${done ? " done" : ""}${expanded ? " open" : ""}`);
  card.dataset.gid = g.id;

  const row = el("button", "sr-goal-row");
  row.type = "button";
  row.setAttribute("aria-expanded", String(expanded));
  const tick = el("span", "sr-goal-tick", done ? "✓" : "");
  tick.setAttribute("aria-hidden", "true");
  const title = el("span", "sr-goal-title", g.title);
  const tag = goalStatusLabel(g, isCurrent);
  row.append(tick, title);
  if (tag) row.append(el("span", "sr-goal-tag", tag));
  if (opts.small || done) row.append(el("span", "sr-goal-tag", expanded ? "▾" : "▸"));
  row.addEventListener("click", () => {
    if (opts.small || done) opts.onToggleOpen(g.id);
  });
  card.append(row);

  if (expanded) {
    card.append(el("p", "sr-goal-body", g.body));
    if (g.hintShown) {
      card.append(el("div", "sr-goal-hint", `Hint: ${g.hint}`));
    }
    const acts = el("div", "sr-goal-acts");
    const hintBtn = el("button", "", g.hintShown ? "Hide hint" : "Hint");
    hintBtn.type = "button";
    hintBtn.setAttribute("aria-pressed", String(g.hintShown));
    hintBtn.addEventListener("click", () => opts.onAction({ do: "hint", id: g.id, show: !g.hintShown }));
    acts.append(hintBtn);

    if (done) {
      const undo = el("button", "", "Not done");
      undo.type = "button";
      undo.addEventListener("click", () => opts.onAction({ do: "mark", id: g.id, done: false }));
      acts.append(undo);
      acts.append(el("span", "sr-goal-note", g.doneHow === "player" ? "Ticked by you." : "Ticked from game flags."));
    } else if (g.manual) {
      const mark = el("button", "", "✓ Mark done");
      mark.type = "button";
      mark.addEventListener("click", () => opts.onAction({ do: "mark", id: g.id, done: true }));
      acts.append(mark);
      acts.append(el("span", "sr-goal-note", "Manual goal."));
    } else {
      const mark = el("button", "", "✓ Mark done");
      mark.type = "button";
      mark.addEventListener("click", () => opts.onAction({ do: "mark", id: g.id, done: true }));
      acts.append(mark);
    }
    card.append(acts);
  }
  return card;
}

/**
 * Draw the Goals tab: current goal highlighted on top, remaining open goals grouped below,
 * completed goals greyed underneath, hints behind a tap, manual ticks, and Goals on/off toggle.
 */
export function drawGoals(root: HTMLElement, v: GoalsView, opts: DrawGoalsOptions): void {
  const host = el("div", `sr-goals${opts.small ? " small" : ""}${opts.narrow ? " skinny" : ""}`);

  if (!opts.enabled) {
    const off = el("div", "sr-goals-off");
    off.append(el("div", "", "Goals are off. Turn them back on to follow the story checklist."));
    const onBtn = el("button", "", "Turn goals on");
    onBtn.type = "button";
    onBtn.addEventListener("click", () => opts.onToggleEnabled(true));
    off.append(onBtn);
    host.append(off);
    root.replaceChildren(host);
    return;
  }

  const head = el("div", "sr-goals-head");
  const summary = !v.on ? "Start a game to see this." : `${v.active} open, ${v.done} done.`;
  head.append(el("div", "sr-sum", summary));

  const toggleBtn = el("button", "sr-goals-toggle", "Goals: On");
  toggleBtn.type = "button";
  toggleBtn.setAttribute("aria-label", "Turn Goals off");
  toggleBtn.addEventListener("click", () => opts.onToggleEnabled(false));
  head.append(toggleBtn);

  if (v.on) {
    const resetBtn = el("button", "", "Reset");
    resetBtn.type = "button";
    resetBtn.setAttribute("aria-label", "Clear manual ticks and revealed hints");
    let armed = 0;
    resetBtn.addEventListener("click", () => {
      if (Date.now() - armed < 4000) {
        armed = 0;
        resetBtn.textContent = "Reset";
        opts.onAction({ do: "reset" });
      } else {
        armed = Date.now();
        resetBtn.textContent = "Press again";
        setTimeout(() => {
          if (armed && Date.now() - armed >= 4000) resetBtn.textContent = "Reset";
        }, 4100);
      }
    });
    head.append(resetBtn);
  }

  host.append(head);

  if (!v.on) {
    root.replaceChildren(host);
    return;
  }

  const list = el("div", "sr-goals-list");
  const curId = v.current?.id ?? null;
  const active = v.goals.filter((g) => g.state === "active");
  const done = v.goals.filter((g) => g.state === "done");

  if (v.current) {
    list.append(el("div", "sr-goals-group", "Current goal"));
    list.append(renderGoalCard(v.current, true, opts));
  } else if (done.length) {
    list.append(el("div", "sr-dim", "Every open goal is done."));
  }

  const restActive = active.filter((g) => g.id !== curId);
  for (const group of ["start", "main", "side"] as const) {
    const items = restActive.filter((g) => g.group === group);
    if (!items.length) continue;
    list.append(el("div", "sr-goals-group", GROUP_LABELS[group]));
    for (const g of items) list.append(renderGoalCard(g, false, opts));
  }

  if (done.length) {
    const fold = el("button", "sr-goals-fold", `${opts.doneFolded ? "▸" : "▾"} Completed (${done.length})`);
    fold.type = "button";
    fold.setAttribute("aria-expanded", String(!opts.doneFolded));
    fold.addEventListener("click", () => opts.onToggleDoneFold());
    list.append(fold);
    if (!opts.doneFolded) {
      for (const g of done) list.append(renderGoalCard(g, false, opts));
    }
  }

  host.append(list);
  root.replaceChildren(host);
}
