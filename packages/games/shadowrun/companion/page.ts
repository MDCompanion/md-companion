// Shadowrun's status, area map and other panels beside the game. Browser only. Read from /companion/panels
// (?panels=1 shows the panels without the game); drawn by draw.ts and the panels of pagepanels.ts,
// the same as the panel page.

import { TERMINAL_STYLE } from "./terminal.ts";
import type { FieldGuide } from "../fieldguide.ts";
import { newActiveGoals } from "../../shared/goals.ts";
import type { AreaMapView, StatusView } from "../panels.ts";
import type { LogView, RunView, TaxiView } from "../runs.ts";
import type { GoalsView } from "../goals.ts";
import { NO_GOALS } from "../goals.ts";
import { STYLE, drawParty } from "./draw.ts";
import { goalsPanel, logPanel, mapPanel, notebookPanel, runnersPanel, shopsPanel, taxiPanel } from "./pagepanels.ts";
import { GOALS_STYLE, goalsEnabled, setGoalsEnabled } from "./goalsdraw.ts";
import { SHOPS_STYLE, drawDanger } from "./shopsdraw.ts";
import { RUNNERS_STYLE } from "./runnersdraw.ts";
import type { DangerView } from "../panels.ts";
import type { ShopsView } from "../shops.ts";
import type { RunnersView } from "../runners.ts";
import { RUNS_STYLE } from "./runsdraw.ts";
import { NOTEBOOK_STYLE } from "./notebookdraw.ts";
import type { NotebookView } from "../notebook.ts";

interface Panels {
  guide?: FieldGuide;
  party: StatusView[];
  map: AreaMapView;
  run: RunView;
  taxi: TaxiView;
  log: LogView;
  notebook: NotebookView;
  shops: ShopsView;
  runners: RunnersView;
  goals?: GoalsView;
  danger: DangerView;
}

const $ = (id: string) => document.getElementById(id)!;
const alone = new URLSearchParams(location.search).get("panels") === "1";
/** CSS pixels to a layout unit (`--mm`) in the column: the panel page's sizes, a little smaller for a desk. */
const MM = 3.6;
document.head.appendChild(
  Object.assign(document.createElement("style"), {
    textContent: TERMINAL_STYLE + STYLE + RUNS_STYLE + NOTEBOOK_STYLE + SHOPS_STYLE + RUNNERS_STYLE + GOALS_STYLE,
  }),
);
const ROOTS = ["maproot", "goalsroot", "taxiroot", "logroot", "peopleroot", "shopsroot", "runnersroot"];
let shown = "maproot";
let last: Panels | null = null;
let seenGoals: Set<string> | null = null;
let noteTimer = 0;

function selectTab(id: string): void {
  if (id === "goalsroot" && !goalsEnabled()) id = "maproot";
  shown = id;
  for (const o of document.querySelectorAll<HTMLButtonElement>("#tabs button"))
    o.setAttribute("aria-pressed", String(o.dataset.show === shown));
  for (const r of ROOTS) $(r).hidden = r !== shown;
  if (last) drawShown(last);
}

function syncGoalsOption(): void {
  const on = goalsEnabled();
  const opt = $("goalopt");
  opt.textContent = on ? "Goals: On" : "Goals: Off";
  opt.setAttribute("aria-pressed", String(on));
  $("goalstab").hidden = !on;
  if (!on) {
    $("goalnote").hidden = true;
    if (shown === "goalsroot") selectTab("maproot");
  }
}

for (const b of document.querySelectorAll<HTMLButtonElement>("#tabs button")) {
  b.addEventListener("click", () => selectTab(b.dataset.show!));
}
$("goalopt").addEventListener("click", () => {
  setGoalsEnabled(!goalsEnabled());
  syncGoalsOption();
  if (last) drawShown(last);
});
$("goalnote").addEventListener("click", () => {
  $("goalnote").hidden = true;
  selectTab("goalsroot");
});
syncGoalsOption();
$("companion").style.setProperty("--mm", `${MM}px`);

let picture = { stamp: "", text: "" };
let drawn = "";

/** The map fills the room under the status: cut to what has been seen, every sample a whole number of pixels. */
function drawShown(p: Panels): void {
  const root = $(shown);
  const size = { width: Math.max(120, root.clientWidth), height: Math.max(120, root.clientHeight), mm: MM };
  if (shown === "goalsroot") {
    goalsPanel.draw(root, { goals: p.goals ?? NO_GOALS }, size, {
      ...tools,
      act(action) {
        if (action && typeof action === "object" && "goalsEnabled" in action) {
          syncGoalsOption();
          return;
        }
        if (action && typeof action === "object" && "goals" in action) {
          void fetch("/companion/goals", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify((action as { goals: unknown }).goals),
          })
            .then((r) => r.json())
            .then((j: { ok?: boolean; goals?: GoalsView }) => {
              if (j.ok && j.goals && last) {
                last = { ...last, goals: j.goals };
                $("goalstab").textContent = j.goals.active ? `Goals (${j.goals.active})` : "Goals";
                drawShown(last);
              }
            })
            .catch(() => {});
        }
      },
    });
  } else if (shown === "taxiroot") taxiPanel.draw(root, p, size);
  else if (shown === "peopleroot") notebookPanel.draw(root, p, size);
  else if (shown === "shopsroot") shopsPanel.draw(root, p, size);
  else if (shown === "runnersroot") runnersPanel.draw(root, p, size);
  else if (shown === "logroot")
    logPanel.draw(root, p, size, {
      ...tools,
      act: () => void fetch("/companion/clearlog", { method: "POST" }).catch(() => {}),
    });
  else drawMap(p.map, p.run);
}

const tools = { store: null, act: () => {}, redraw: () => {}, show: (id: string) => selectTab(`${id}root`) };

function drawMap(v: AreaMapView, run: RunView): void {
  const root = $("maproot");
  const size = { width: Math.max(120, root.clientWidth), height: Math.max(120, root.clientHeight), mm: MM };
  mapPanel.draw(root, { map: { ...v, picture: picture.stamp === v.stamp ? picture.text : "" }, run }, size, {
    store: null,
    act: () => void fetch("/companion/forget", { method: "POST" }).catch(() => {}),
    redraw: () => {},
    show: () => {},
  });
}

async function tick(): Promise<void> {
  try {
    const panels = (await (await fetch("/companion/panels")).json()) as Panels;
    if (panels.map.on && panels.map.stamp !== picture.stamp) {
      const got = (await (await fetch("/companion/picture")).json()) as { stamp: string; picture: string };
      picture = { stamp: got.stamp, text: got.picture };
    }
    const key = JSON.stringify(panels.party);
    if (key !== drawn) {
      drawn = key;
      drawParty($("status"), panels.party, true);
    }
    // The danger line sits at the top of the column, over the status (the game's picture is never covered).
    drawDanger($("danger"), panels.danger ?? { on: false, members: [], others: 0 });
    // Quiet "New goal" note in the header when a goal turns active during play.
    const gv = panels.goals;
    if (gv && gv.on) {
      const added = newActiveGoals(seenGoals, gv.goals);
      seenGoals = new Set(gv.goals.map((g) => g.id));
      if (added.length && goalsEnabled()) {
        const first = gv.goals.find((g) => g.id === added[0]);
        const note = $("goalnote");
        note.textContent = "New goal";
        note.title = first ? `New goal: ${first.title}` : "A new goal became active";
        note.hidden = false;
        clearTimeout(noteTimer);
        noteTimer = window.setTimeout(() => (note.hidden = true), 60_000);
      }
      const tab = $("goalstab");
      tab.textContent = gv.active ? `Goals (${gv.active})` : "Goals";
    } else {
      seenGoals = null;
      $("goalnote").hidden = true;
      $("goalstab").textContent = "Goals";
    }
    last = panels;
    drawShown(panels);
  } catch {
    // The server is not answering yet: what is drawn stays.
  }
  setTimeout(() => void tick(), 250);
}

if (!alone) {
  document.body.classList.add("native");
  const player = (await import("/packages/player/player.ts" as string)) as {
    mountPlayer(el: HTMLElement, game: unknown, place?: { storagePrefix?: string; canChangeGame?: boolean }): void;
  };
  const chosen = (await import("/game.js" as string)) as {
    game: { title: string };
    place: { storagePrefix?: string; canChangeGame?: boolean };
  };
  document.title = chosen.game.title;
  player.mountPlayer($("gamehost"), chosen.game, chosen.place);
}
void tick();
