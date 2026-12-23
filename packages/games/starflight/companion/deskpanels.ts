// Starflight's Map, Goals, Leads, Systems, Journal, Ship and Crew panels. Browser only; what they say
// is html.ts and html/, the map's picture map.ts, the look style.ts.
//
// The PC page beside the game (page.ts) mounts every panel at once, each in the section that page
// gives it (`ui.keys` is set: there are keys to type notes and searches with). The panel surfaces
// draw `screen/` instead (pagepanels.ts). The branches without `ui.keys` lay one panel out alone on
// a surface: the status line above it, "Last time" over it after a break, text of 5 layout units and
// targets of 10 at Panel text Large (3.8 and 8.5 at Compact, the default). The panels draw the session's view (session.ts) and send its actions back
// (PanelTools.act). What the player has opened or picked is one `ui` for the page, so a lead picked
// in one panel is the one shown on the map in another.
//
// What the panels share (storage, `ui`, the mounted panels, moving between them) is panelstate.ts;
// the Map panel is mappanel.ts, the Panel text setting paneltext.ts and the pages pager.ts.

import type { PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import type { SessionView } from "../session.ts";
import { headerHtml } from "./html.ts";
import { bridgeHtml } from "./html/bridge.ts";
import { goalsHtml } from "./html/goals.ts";
import { journalHtml } from "./html/journal.ts";
import { leadsHtml, routeHtml } from "./html/leads.ts";
import { recapHtml } from "./html/recap.ts";
import { closeRecap, noteCampaign, openRecap, recapShown, recapTabChange } from "./recapcard.ts";
import { crewHtml, shipHtml } from "./html/ship.ts";
import { systemsHtml } from "./html/systems.ts";
import { panelStyle } from "./style.ts";
import {
  keep,
  ui,
  mounts,
  refresh,
  act,
  show,
  put,
  $,
  drawnHtml,
  pending,
  planTo,
  showOnMap,
  showLeadOnMap,
  openLeadInList,
} from "./panelstate.ts";
import type { Mount } from "./panelstate.ts";
import { keptPanelText, listenPanelTextStorage } from "./paneltext.ts";
import { paged, pagedFill } from "./pager.ts";
import { buildMap, fillMap, mapTabLabel } from "./mappanel.ts";

export { closeRecap, noteCampaign, openRecap, recapShown, recapTabChange };
/** A click inside a recap card: close, the "by itself" switch, or a lead to show on the map. */
export function recapClick(ev: Event): void {
  const t = ev.target as HTMLElement;
  if (t.closest("[data-rauto]")) {
    ui.recapAuto = !ui.recapAuto;
    keep("sfc.recapAuto", ui.recapAuto ? "1" : "0");
  } else if (t.closest("[data-rclose]")) closeRecap();
  const l = t.closest<HTMLElement>("[data-rlead]");
  if (l) {
    closeRecap();
    showLeadOnMap(l.dataset.rlead!);
  }
  refresh();
}

function panel(id: string, title: string, cls: string, build: (m: Mount) => void, fill: (m: Mount) => void): PagePanel<SessionView> {
  return {
    id,
    title,
    draw(root, views, size, tools) {
      recapTabChange(root, id);
      noteCampaign(views);
      let m = mounts.get(id);
      if (!m || m.root !== root || !root.contains(m.el) || (ui.keys && !root.firstChild)) {
        let el = root;
        if (ui.keys) root.replaceChildren();
        else {
          listenPanelTextStorage();
          const wrap = document.createElement("div");
          wrap.className = `sf touch ts-${keptPanelText()}`;
          wrap.innerHTML = '<div class="sfstatus"></div><section class="recap" hidden aria-label="Last time"></section>';
          el = document.createElement("section");
          wrap.appendChild(el);
          root.replaceChildren(wrap);
          // A button reached with the pad may be out of sight in a list: bring it in.
          wrap.addEventListener("focusin", (ev) => (ev.target as HTMLElement).scrollIntoView?.({ block: "nearest" }));
          wrap.querySelector(".recap")!.addEventListener("click", recapClick);
        }
        if (!ui.keys) el.classList.add(...cls.split(" "));
        const made: Mount = { root, el, views, size, tools, fill: () => fill(made) };
        m = made;
        mounts.set(id, m);
        build(m);
        if (!ui.keys) for (const box of el.querySelectorAll<HTMLElement>(".scroll")) paged(box);
      }
      m.views = views;
      m.size = size;
      m.tools = tools;
      if (!ui.keys) {
        const wrap = m.el.parentElement!;
        const sizeClass = `ts-${keptPanelText()}`;
        if (!wrap.classList.contains(sizeClass)) {
          wrap.classList.remove("ts-compact", "ts-medium", "ts-large");
          wrap.classList.add(sizeClass);
        }
        put(wrap.querySelector(".sfstatus")!, headerHtml(views));
        const card = wrap.querySelector<HTMLElement>(".recap")!;
        const open = recapShown();
        card.hidden = !open;
        if (open) put(card, recapHtml(open.recap, ui, views));
      }
      fill(m);
      if (!ui.keys) for (const box of m.el.querySelectorAll<HTMLElement>(".scroll")) pagedFill(box);
    },
  };
}

function buildJournal(m: Mount): void {
  m.el.innerHTML =
    '<div class="jtools">' +
    (ui.keys ? '<input class="jfilter" type="search" placeholder="Search the journal" aria-label="Search journal">' : "") +
    '<span class="jcount dim"></span>' +
    (ui.keys
      ? '<a class="jexport" href="/companion/journal.md" title="Export journal as Markdown (in the game\'s own capitals)">Export</a>'
      : "") +
    (ui.keys ? JTEXT : "") +
    '</div><div class="scroll lines"></div>';
  m.el.querySelector(".jfilter")?.addEventListener("input", (ev) => {
    ui.jfilter = (ev.target as HTMLInputElement).value;
    m.fill();
  });
  // Text: Easy to read (the default) or As in the game: every panel that shows the game's lines follows it.
  // On the PC page the switch is beside the search; on a surface it ends the list, so the lines keep the room.
  m.el.addEventListener("click", (ev) => {
    if (!(ev.target as HTMLElement).closest(".jtext")) return;
    ui.textEasy = !ui.textEasy;
    keep("sfc.text", ui.textEasy ? "easy" : "game");
    refresh();
  });
}
const JTEXT = '<button type="button" class="jtext" title="The game\'s capitals in sentence case, or as the game shows them"></button>';
function fillJournal(m: Mount): void {
  const box = $(m, ".lines"),
    j = journalHtml(m.views, ui);
  const first = !drawnHtml.has(box),
    atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  $(m, ".jcount").textContent = j.count;
  const text = "Text: " + (ui.textEasy ? "Easy to read" : "As in the game");
  const tools = m.el.querySelector(".jtools .jtext");
  if (tools && tools.textContent !== text) tools.textContent = text;
  const input = m.el.querySelector<HTMLInputElement>(".jfilter");
  if (input && input.value !== ui.jfilter) input.value = ui.jfilter;
  const html = ui.keys ? j.html : j.html + '<div class="jfoot">' + JTEXT.replace("></button>", ">" + text + "</button>") + "</div>";
  if (put(box, html) && (first || atEnd)) box.scrollTop = box.scrollHeight;
  if (pending.line != null) {
    // Open the journal at the message a line belongs to, and mark it for a moment.
    const seq = pending.line;
    pending.line = null;
    const el = [...box.querySelectorAll<HTMLElement>(".msg")].find((x) => Number(x.dataset.first) <= seq && seq <= Number(x.dataset.last));
    if (el) {
      el.scrollIntoView({ block: "center" });
      el.style.boxShadow = "inset 3px 0 0 var(--ok)";
      setTimeout(() => (el.style.boxShadow = ""), 4000);
    }
  }
}

function buildGoals(m: Mount): void {
  m.el.innerHTML = '<div class="gtools"></div><div class="scroll goals"></div>';
  $(m, ".goals").addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-oact]");
    if (!b) return;
    const id = b.closest<HTMLElement>(".obj")?.dataset.oid,
      a = b.dataset.oact;
    if (a === "fold") {
      ui.objFold = !ui.objFold;
      keep("sfc.objFold", ui.objFold ? "1" : "0");
    } else if (!id) return;
    else if (a === "toggle") {
      if (ui.objOpen.has(id)) ui.objOpen.delete(id);
      else ui.objOpen.add(id);
      if (ui.objConfirm === id) ui.objConfirm = null;
    } else if (a === "ask") ui.objConfirm = id;
    else if (a === "cancel") ui.objConfirm = null;
    else if (a === "reveal") {
      ui.objConfirm = null;
      act({ on: "objectives", body: { do: "hint", id, n: Number(b.dataset.n) } });
    } else if (a === "done" || a === "undone") act({ on: "objectives", body: { do: "mark", id, done: a === "done" } });
    else if (a === "plan") {
      const l = m.views.campaign.leads.find((x) => x.id === b.dataset.lead);
      if (l && l.system) return planTo(l.system.x, l.system.y, "lead", l.id);
    } else if (a === "lead") return openLeadInList(b.dataset.lead!);
    else if (a === "journal") {
      ui.jfilter = "";
      pending.line = Number(b.dataset.seq);
      return show("journal");
    }
    refresh();
  });
}
function fillGoals(m: Mount): void {
  const c = m.views.campaign;
  if (!c.objectivesOn || !ui.objShow) {
    $(m, ".gtools").textContent = "";
    put(
      $(m, ".goals"),
      '<div class="empty">' + (c.objectivesOn ? "Goals are switched off (Options)." : "No goals for this copy of the game.") + "</div>",
    );
    return;
  }
  const g = goalsHtml(m.views, ui);
  put($(m, ".gtools"), g.tools);
  put($(m, ".goals"), g.html);
}

function buildSystems(m: Mount): void {
  m.el.innerHTML =
    '<div class="ttools"><div class="ttotals"></div>' +
    (ui.keys
      ? '<input class="tfilter" type="search" placeholder="Find a system: x, y" aria-label="Find a system by its coordinates" autocomplete="off">'
      : "") +
    '<div class="seg tshow" role="group" aria-label="Which systems"><button type="button" data-tshow="all" title="Every system you have been in">All</button><button type="button" data-tshow="open" title="Only systems with planets you have not visited yet">Unvisited planets</button></div></div><div class="scroll planets free"></div>';
  m.el.querySelector(".tfilter")?.addEventListener("input", (ev) => {
    ui.tfilter = (ev.target as HTMLInputElement).value;
    m.fill();
  });
  $(m, ".tshow").addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-tshow]");
    if (!b) return;
    ui.travelShow = b.dataset.tshow === "open" ? "open" : "all";
    keep("sfc.travelShow", ui.travelShow);
    m.fill();
  });
  $(m, ".planets").addEventListener("click", (ev) => {
    const el = (ev.target as HTMLElement).closest<HTMLElement>("[data-tact]"),
      row = (ev.target as HTMLElement).closest<HTMLElement>(".sys");
    if (!el || !row) return;
    const key = row.dataset.sys!,
      s = m.views.campaign.travel?.systems.find((x) => x.key === key);
    if (!s) return;
    const a = el.dataset.tact;
    if (a === "toggle") ui.openSystems.set(key, !row.classList.contains("open"));
    else if (a === "show") {
      // Centre the galaxy map on the system and pick it, so its box shows what is known about it.
      showOnMap(s.x, s.y);
      ui.picked = { x: s.x, y: s.y, star: m.views.stars.some((t) => t.x === s.x && t.y === s.y), lead: null };
      return show("map");
    } else if (a === "plan") return planTo(s.x, s.y, "star");
    else if (a === "planet") {
      const id = el.closest<HTMLElement>(".prow")!.dataset.pid!;
      if (ui.openPlanets.has(id)) ui.openPlanets.delete(id);
      else ui.openPlanets.add(id);
    }
    m.fill();
  });
}
function fillSystems(m: Mount): void {
  const s = systemsHtml(m.views, ui);
  for (const b of $(m, ".tshow").children) b.classList.toggle("on", (b as HTMLElement).dataset.tshow === ui.travelShow);
  put($(m, ".ttotals"), s.totals);
  put($(m, ".planets"), s.html);
}

function buildLeads(m: Mount): void {
  m.el.innerHTML =
    '<div class="ltools"><button type="button" class="rwarn ldone"><span class="box"></span>Show finished <span class="ldonecount dim"></span></button>' +
    (ui.keys ? '<button type="button" class="laddbtn" aria-expanded="false">Add a lead</button>' : "") +
    "</div>" +
    (ui.keys
      ? '<form class="laddform" hidden autocomplete="off"><input name="x" type="number" min="0" max="250" step="1" inputmode="numeric" placeholder="x" aria-label="x coordinate" required><input name="y" type="number" min="0" max="220" step="1" inputmode="numeric" placeholder="y" aria-label="y coordinate" required><input name="note" type="text" maxlength="200" placeholder="Note (optional)" aria-label="Note"><button type="submit">Add</button><button type="button" class="laddcancel">Cancel</button></form>'
      : "") +
    '<div class="scroll leadscroll"><section class="route" aria-label="Route"></section><div class="leads"></div></div>';
  $(m, ".ldone").addEventListener("click", () => {
    ui.showDone = !ui.showDone;
    keep("sfc.leadsDone", ui.showDone ? "1" : "0");
    m.fill();
  });
  const form = m.el.querySelector<HTMLFormElement>(".laddform");
  if (form) {
    const fields = form.elements as unknown as Record<string, HTMLInputElement>;
    const shut = () => {
      form.reset();
      form.hidden = true;
      $(m, ".laddbtn").setAttribute("aria-expanded", "false");
    };
    $(m, ".laddbtn").addEventListener("click", () => {
      form.hidden = !form.hidden;
      $(m, ".laddbtn").setAttribute("aria-expanded", String(!form.hidden));
      if (form.hidden) return;
      // A star picked on the map is the likely place: offer its coordinates.
      if (ui.picked && !fields.x.value && !fields.y.value) {
        fields.x.value = String(ui.picked.x);
        fields.y.value = String(ui.picked.y);
      }
      fields.x.focus();
    });
    $(m, ".laddcancel").addEventListener("click", shut);
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      act({ on: "leads", body: { do: "add", x: fields.x.value, y: fields.y.value, note: fields.note.value } });
      shut();
    });
  }
  $(m, ".route").addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("button[data-ract]");
    if (!b) return;
    const a = b.dataset.ract;
    if (a === "clear") act({ on: "plan", body: { do: "clear" } });
    else if (a === "remove")
      act({ on: "plan", body: { do: "remove", at: Number(b.dataset.at), x: Number(b.dataset.x), y: Number(b.dataset.y) } });
    else if (a === "homereset") act({ on: "plan", body: { do: "home", reset: true } });
    else if (a === "warn") {
      ui.homeWarnOn = !ui.homeWarnOn;
      keep("sfc.homeWarn", ui.homeWarnOn ? "1" : "0");
    }
    refresh();
  });
  const leads = $(m, ".leads");
  leads.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-act]"),
      row = (ev.target as HTMLElement).closest<HTMLElement>(".lead");
    if (!b || !row || b.tagName === "FORM") return;
    const id = row.dataset.id!,
      a = b.dataset.act,
      mark = (state: string) => act({ on: "leads", body: { do: "mark", lead: id, state } });
    if (a === "show") return showLeadOnMap(id);
    if (a === "plan") {
      const l = m.views.campaign.leads.find((x) => x.id === id);
      if (l && l.system) planTo(l.system.x, l.system.y, "lead", id);
      return;
    }
    if (a === "more") {
      if (ui.openMessages.has(id)) ui.openMessages.delete(id);
      else ui.openMessages.add(id);
    } else if (a === "tick") mark("visited");
    else if (a === "untick" || a === "restore") mark("new");
    else if (a === "dismiss") {
      if (ui.selLead === id) ui.tip = null;
      mark("dismissed");
    } else if (a === "note") ui.editingNote = id;
    else if (a === "cancelnote") ui.editingNote = null;
    refresh();
  });
  leads.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const row = (ev.target as HTMLElement).closest<HTMLElement>(".lead")!,
      note = ((ev.target as HTMLFormElement).elements as unknown as Record<string, HTMLInputElement>).note.value;
    ui.editingNote = null;
    act({ on: "leads", body: { do: "note", lead: row.dataset.id, note } });
    refresh();
  });
  leads.addEventListener("keydown", (ev) => {
    if ((ev as KeyboardEvent).key === "Escape" && ui.editingNote) {
      ui.editingNote = null;
      m.fill();
    }
  });
}
function fillLeads(m: Mount): void {
  const box = $(m, ".leads");
  put($(m, ".route"), routeHtml(m.views, ui));
  // A note being typed is not swept away; the list catches up when it is saved.
  const typing = ui.editingNote && box.querySelector(".lnoteedit") && drawnHtml.has(box);
  const l = leadsHtml(m.views, ui);
  $(m, ".ldone .box").classList.toggle("on", ui.showDone);
  $(m, ".ldone").setAttribute("aria-pressed", String(ui.showDone));
  $(m, ".ldonecount").textContent = l.done ? "(" + l.done + ")" : "";
  if (!typing && put(box, l.html) && ui.editingNote) {
    const i = box.querySelector<HTMLInputElement>(".lnoteedit input");
    if (i) {
      i.focus();
      i.setSelectionRange(i.value.length, i.value.length);
    }
  }
  if (pending.lead) {
    const id = pending.lead;
    pending.lead = null;
    [...box.querySelectorAll<HTMLElement>(".lead")].find((e) => e.dataset.id === id)?.scrollIntoView({ block: "nearest" });
  }
}

function buildBridge(m: Mount): void {
  m.el.innerHTML = '<div class="bridge"></div>';
  m.el.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b || b.disabled) return;
    if (b.dataset.station) ui.station = Number(b.dataset.station);
    else if (b.dataset.cmd === "stop") act({ on: "pilot", do: "stop" });
    else if (b.dataset.cmd) act({ on: "pilot", do: "command", id: b.dataset.cmd });
    else if (b.dataset.door) act({ on: "pilot", do: "door", id: b.dataset.door, fast: ui.roomsFast });
    else if (b.dataset.rooms) {
      // Go to rooms: Fast (the default) or Normal speed.
      ui.roomsFast = !ui.roomsFast;
      keep("sfc.rooms", ui.roomsFast ? "fast" : "normal");
    } else if (b.dataset.planet) act({ on: "pilot", do: "planet", index: Number(b.dataset.planet) });
    else if (b.dataset.leave) act({ on: "pilot", do: "leave" });
    else return;
    refresh();
  });
}

export const mapPanel: PagePanel<SessionView> = { ...panel("map", "Map", "map", buildMap, fillMap), tabLabel: mapTabLabel };
export const bridgePanel = panel(
  "bridge",
  "Bridge",
  "pane on p-bridge",
  buildBridge,
  (m) => void put($(m, ".bridge"), bridgeHtml(m.views, ui)),
);
export const goalsPanel = panel("goals", "Goals", "pane on p-goals", buildGoals, fillGoals);
export const leadsPanel = panel("leads", "Leads", "pane on p-leads", buildLeads, fillLeads);
export const systemsPanel = panel("systems", "Systems", "pane on p-planets", buildSystems, fillSystems);
export const journalPanel = panel("journal", "Journal", "pane on p-journal", buildJournal, fillJournal);
export const shipPanel = panel(
  "ship",
  "Ship",
  "pane on p-ship",
  (m) => (m.el.innerHTML = '<h3>Ship</h3><div class="scroll ship"></div>'),
  (m) => void put($(m, ".ship"), shipHtml(m.views, ui)),
);
export const crewPanel = panel(
  "crew",
  "Crew",
  "pane on p-crew",
  (m) => (m.el.innerHTML = '<h3>Crew</h3><div class="scroll crewbox"></div>'),
  (m) => void put($(m, ".crewbox"), crewHtml(m.views, ui)),
);

/** On a panel surface the ship and its crew are one panel, read a page at a time. */
export const shipCrewPanel = panel(
  "ship",
  "Ship",
  "pane on p-ship",
  (m) => (m.el.innerHTML = '<div class="scroll ship"></div>'),
  (m) => void put($(m, ".ship"), shipHtml(m.views, ui) + '<h3 class="crewhead">Crew</h3>' + crewHtml(m.views, ui)),
);

export const STYLE = panelStyle;

/** Every panel of the PC page beside the game (page.ts), each in its own section. */
export const deskPanels: PagePanel<SessionView>[] = [
  mapPanel,
  goalsPanel,
  leadsPanel,
  systemsPanel,
  journalPanel,
  shipPanel,
  crewPanel,
  bridgePanel,
];

/** Which panel suits the place the game is in now: rooms in the starport corridor, goals in Operations, ship in the other starport rooms and in a fight, map in flight and on a planet. */
export function followPanel(views: SessionView): string | null {
  const loc = views.state?.location;
  if (!loc) return null;
  if (views.state?.combat) return "ship";
  if (loc.class === "starport") {
    if (views.pilot?.corridor || loc.screen === "starport.corridor") return "bridge";
    if (loc.screen === "starport.operations") return "goals";
    return "ship";
  }
  if (loc.class === "system" || loc.class === "hyperspace" || loc.class === "surface") return "map";
  return null;
}
