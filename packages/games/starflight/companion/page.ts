// Starflight's companion beside the game on the PC: every panel of deskpanels.ts mounted at once
// (status line, the map, and the rest in tabs, or side by side where there is room). Browser only.
// ?panels=1 in the address shows the panels without the game, for a second window or monitor.
//
// The session runs in the server's host (../host.ts): this page reads its view at
// /companion/view four times a second, only the parts that changed, and posts what the panels
// ask to /companion/act.

import type { PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { Pilot, isPilotAction } from "../pilot.ts";
import { Typist, readPrompt, typistPad } from "../typist.ts";
import { REV00, REV01 } from "../addresses.ts";
import type { Addresses } from "../addresses.ts";
import type { SessionView } from "../session.ts";
import { headerParts, homeWarning } from "./html.ts";
import { goalsHtml } from "./html/goals.ts";
import { leadsHtml } from "./html/leads.ts";
import { recapHtml } from "./html/recap.ts";
import { systemsHtml } from "./html/systems.ts";
import { STYLE, closeRecap, deskPanels, noteCampaign, openRecap, recapClick, recapShown } from "./deskpanels.ts";
import { ui } from "./panelstate.ts";

type Status = SessionView["status"] & { connected?: boolean; detail?: string };
interface Reply {
  status: Status;
  s: string;
  c: string;
  state?: SessionView["state"];
  campaign?: SessionView["campaign"];
  stars?: SessionView["stars"];
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const alone = new URLSearchParams(location.search).get("panels") === "1";
const keep = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // no storage: the choice lasts as long as the page
  }
};
document.head.appendChild(Object.assign(document.createElement("style"), { textContent: STYLE }));
ui.keys = true;
const companion = $("companion"),
  main = document.querySelector("main")!;
/** CSS pixels to a layout unit (`--mm`) here: 4, so that the panels' base text is this page's 16 pixels. */
const MM = 4;
companion.style.setProperty("--mm", `${MM}px`);

let views: SessionView | null = null;

// The touch bridge and "Fly here" (pilot.ts). Beside the Node host the pilot runs here, in the page
// that owns the player: it reads the player's work RAM and its presses go through the player's own
// input path (PlayerHandle.setAutoPad). The addresses are revision 01's, so it is made once the
// host has said which copy is playing.
let pilot: Pilot | null = null;
let playerRam: (() => Uint8Array | null) | null = null;
let pilotKey = "";
const pilotView = () => (pilot && playerRam ? pilot.view(playerRam()) : undefined);
// Typing names with the keyboard (typist.ts): an option, off by default (the keys then stay the
// pad's, as the game has them). While it is on and the game shows a name prompt, letters, Space,
// Backspace and Enter are taken from the player and typed on the game's own letter row.
const typist = new Typist();
/** The addresses of the revision being played, as the session names it (revision 01's until it is known). */
const addresses = (): Addresses => (views?.status.rom.revision === "REV00" ? REV00 : REV01);
let typeNames = false;
try {
  typeNames = localStorage.getItem("sfc.typeNames") === "1";
} catch {
  // storage unavailable: keep the default
}
typist.onNote = (text) => notice(text, true);
let have = { s: "", c: "", stars: false };
let answered = false;

// ---- tabs and layout: how much is on show at once depends on the room the companion has
//   roomy   map, ship and crew always on show; Journal, Goals, Systems and Leads as tabs
//   wide    map beside the tabs (Journal, Goals, Systems, Leads, Ship, Crew)
//   tall    map above the same tabs
//   single  one panel at a time: the map is a tab too
const MODES = ["roomy", "wide", "tall", "single"];
let mode = "",
  tab = "journal";
try {
  tab = localStorage.getItem("sfc.tab") || tab;
} catch {
  // storage unavailable: keep the default
}
const goalsOn = () => !!views?.campaign.objectivesOn && ui.objShow;
function tabsOffered(): string[] {
  const t =
    mode === "single"
      ? ["map", "journal", "goals", "systems", "leads", "ship", "crew", "bridge"]
      : mode === "roomy"
        ? ["journal", "goals", "systems", "leads", "bridge"]
        : ["journal", "goals", "systems", "leads", "bridge", "ship", "crew"];
  return goalsOn() ? t : t.filter((x) => x !== "goals"); // objectives switched off: no tab
}
function showTab(): void {
  const offered = tabsOffered(),
    shown = offered.includes(tab) ? tab : "journal";
  for (const b of $("tabs").children as HTMLCollectionOf<HTMLElement>) {
    b.hidden = !offered.includes(b.dataset.tab!);
    b.classList.toggle("on", b.dataset.tab === shown);
  }
  for (const el of main.querySelectorAll<HTMLElement>("[data-panel]")) el.classList.toggle("on", el.dataset.panel === shown);
  draw();
}
function layout(): void {
  const w = companion.clientWidth,
    h = companion.clientHeight;
  if (!w || !h) return; // hidden: nothing to lay out
  const m = w >= 1500 && h >= 800 ? "roomy" : w >= 760 && w > h * 1.1 ? "wide" : h >= 640 ? "tall" : "single";
  if (m !== mode) {
    mode = m;
    for (const x of MODES) companion.classList.toggle("m-" + x, x === m);
  }
  showTab();
}
$("tabs").addEventListener("click", (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLElement>("button[data-tab]");
  if (!b) return;
  tab = b.dataset.tab!;
  keep("sfc.tab", tab);
  showTab();
});

let noticeTimer = 0;
function notice(text: string, warn = false): void {
  const n = $("notice");
  n.textContent = text;
  n.className = "notice" + (warn ? " warn" : "");
  n.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => (n.hidden = true), 15000);
}
const tools: PanelTools = {
  store: null,
  act(action) {
    if (isPilotAction(action)) {
      pilot?.ask(action);
      return;
    }
    void fetch("/companion/act", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(action) })
      .then((r) =>
        r.json().then((j: { error?: string }) => {
          if (!r.ok) notice(j.error || "not saved", true);
        }),
      )
      .catch(() => notice("The panels cannot reach the game.", true))
      .then(() => poll());
  },
  redraw: () => draw(),
  show(id) {
    if (tabsOffered().includes(id)) {
      tab = id;
      showTab();
    }
  },
};

let seenGoals: Set<string> | null = null;
let noteTimer = 0;
function draw(): void {
  if (views && playerRam) {
    if (!pilot) pilot = new Pilot(views.status.rom.support === "supported", addresses());
    views = { ...views, pilot: pilotView() };
  }
  const v = views;
  if (!v) return;
  const c = v.campaign,
    fresh = noteCampaign(v);
  const h = headerParts(v);
  $("date").textContent = h.date;
  $("where").textContent = h.where;
  $("pos").innerHTML = h.pos;
  $("camp").textContent = h.campaign;
  const st = v.status as Status,
    on = !!st.connected;
  $("dot").className = "dot" + (on ? " on" : "");
  $("conn").textContent = on ? "" : st.detail || "not connected";
  $("linkinfo").textContent =
    "Source: own runtime" + (on ? "" : " (" + (st.detail || "not connected") + ")") + (st.rom.message ? " · " + st.rom.message : "");
  $("split").hidden = !c.campaign || !!c.tagged;
  $("recapbtn").hidden = !c.campaign;
  if (fresh) {
    seenGoals = null;
    $("objnote").hidden = true;
    if (c.campaign && c.isNew)
      notice(
        "New playthrough log started for captain " +
          c.captain +
          "." +
          (c.otherLogsForCaptain ? " " + c.otherLogsForCaptain + " earlier log(s) for this captain name are kept separately." : ""),
      );
    else if (c.campaign && !c.tagged && c.otherLogsForCaptain === 0 && c.journal.length + c.planets.length > 0)
      notice(
        "Continuing the existing log for captain " +
          c.captain +
          ". A new game with the same captain name would share it. Use “Separate log” to keep them apart.",
        true,
      );
  }
  // A new objective while playing: a quiet note in the status line, nothing that interrupts.
  const before = seenGoals;
  seenGoals = new Set(c.objectives.map((o) => o.id));
  if (before && goalsOn() && c.objectives.some((o) => !before.has(o.id) && o.state === "active")) {
    $("objnote").hidden = false;
    clearTimeout(noteTimer);
    noteTimer = window.setTimeout(() => ($("objnote").hidden = true), 60000);
  }
  const warn = homeWarning(v, ui),
    box = $("fuelwarn");
  if (box.textContent !== warn) box.textContent = warn;
  box.hidden = !warn;
  const card = $("recap"),
    recap = recapShown();
  if (recap) {
    const html = recapHtml(recap.recap, ui, v);
    if (card.dataset.html !== html) {
      card.dataset.html = html;
      card.innerHTML = html;
    }
  }
  card.hidden = !recap;
  $("optobj").hidden = $("opthint").hidden = !c.objectivesOn;
  $("optobj").querySelector(".box")!.classList.toggle("on", ui.objShow);
  $("opthint").querySelector(".box")!.classList.toggle("on", ui.hintButtons);
  $("opttype").querySelector(".box")!.classList.toggle("on", typeNames);
  const goals = goalsOn() ? goalsHtml(v, ui).active : 0,
    open = leadsHtml(v, ui).open,
    systems = systemsHtml(v, ui).count;
  $("gcount").textContent = goals ? String(goals) : "";
  $("lcount").textContent = open ? String(open) : "";
  $("pcount").textContent = systems ? String(systems) : "";
  const offered = tabsOffered();
  for (const b of $("tabs").children as HTMLCollectionOf<HTMLElement>) b.hidden = !offered.includes(b.dataset.tab!);
  for (const p of deskPanels) {
    const root = main.querySelector<HTMLElement>(`[data-panel="${p.id}"]`);
    if (root) p.draw(root, v, { width: root.clientWidth, height: root.clientHeight, mm: MM }, tools);
  }
}
tools.redraw = draw;

$("objnote").onclick = () => {
  $("objnote").hidden = true;
  tools.show("goals");
};
$("recapbtn").onclick = () => {
  if (recapShown()) closeRecap();
  else if (views) openRecap(views);
  draw();
};
$("recap").addEventListener("click", (ev) => {
  recapClick(ev);
  draw();
});
$("split").onclick = () => {
  if (confirm("Start a separate log for this game? The earlier log is kept and not changed.")) tools.act({ on: "split" });
};
$("optbtn").onclick = () => {
  const o = $("opts");
  o.hidden = !o.hidden;
  $("optbtn").setAttribute("aria-expanded", String(!o.hidden));
};
$("optobj").onclick = () => {
  ui.objShow = !ui.objShow;
  keep("sfc.objectives", ui.objShow ? "1" : "0");
  showTab();
};
$("opthint").onclick = () => {
  ui.hintButtons = !ui.hintButtons;
  ui.objConfirm = null;
  keep("sfc.hintButtons", ui.hintButtons ? "1" : "0");
  draw();
};
$("opttype").onclick = () => {
  typeNames = !typeNames;
  if (!typeNames) typist.cancel("switched off");
  keep("sfc.typeNames", typeNames ? "1" : "0");
  draw();
};
// The connection's details (source, the ROM) open from the dot.
$("link").onclick = () => {
  const info = $("linkinfo");
  info.hidden = !info.hidden;
  $("link").setAttribute("aria-expanded", String(!info.hidden));
};

let polling = false;
async function poll(): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    const r = (await (
      await fetch(`/companion/view?s=${encodeURIComponent(have.s)}&c=${encodeURIComponent(have.c)}&stars=${have.stars ? 1 : 0}`)
    ).json()) as Reply;
    const changed =
      !answered || "state" in r || "campaign" in r || "stars" in r || JSON.stringify(r.status) !== JSON.stringify(views?.status);
    const empty = {
      campaign: null,
      journal: [],
      visits: [],
      planets: [],
      travel: null,
      leads: [],
      recap: null,
      plan: null,
      objectives: [],
      objectivesOn: false,
    };
    views = {
      status: r.status,
      state: "state" in r ? r.state! : (views?.state ?? null),
      campaign: r.campaign ?? views?.campaign ?? empty,
      stars: r.stars ?? views?.stars ?? [],
    };
    have = { s: r.s, c: r.c, stars: have.stars || !!r.stars };
    if (!answered) {
      answered = true;
      layout();
    } else if (changed) draw();
  } catch {
    if (views) {
      views = { ...views, status: { ...views.status, connected: false, detail: "companion host not reachable" } as Status };
      draw();
    }
  }
  polling = false;
}

new ResizeObserver(layout).observe(companion);
if (!alone) {
  document.body.classList.add("native");
  const player = (await import("/packages/player/player.ts" as string)) as {
    mountPlayer(
      el: HTMLElement,
      game: unknown,
      place?: { storagePrefix?: string; canChangeGame?: boolean },
    ): {
      machine(): { ram: Uint8Array } | null;
      setAutoPad(fn: ((machine: { ram: Uint8Array }, held: { buttons: number; any: boolean }) => number) | null): void;
      setAutoFast?(fn: (() => boolean) | null): void;
    };
  };
  const chosen = (await import("/game.js" as string)) as {
    game: { title: string };
    place: { storagePrefix?: string; canChangeGame?: boolean };
  };
  document.title = chosen.game.title;
  const handle = player.mountPlayer($("gamehost"), chosen.game, chosen.place);
  playerRam = () => handle.machine()?.ram ?? null;
  handle.setAutoPad((machine, held) =>
    typist.busy ? typistPad(typist, machine.ram, held, addresses()) : pilot ? pilot.pad(machine.ram, held) : 0,
  );
  // Fly here, and a walk to a starport room asked to be fast (Go to rooms: Fast), run at the player's fast-forward speed.
  handle.setAutoFast?.(() => !!pilot && pilot.fast());
  // Keys for a name prompt are taken before the player sees them (capture, on the window), so
  // they neither press the pad nor count as the player's own input.
  window.addEventListener(
    "keydown",
    (e) => {
      if (!typeNames || !pilot?.known || e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const ram = playerRam?.();
      const prompt = ram ? readPrompt(ram, addresses()) : null;
      if (!prompt) return;
      const letter = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : e.code === "Space" ? " " : "";
      if (!letter && e.code !== "Backspace" && e.code !== "Enter") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat && e.code !== "Backspace") return;
      if (pilot.state === "working") pilot.ask({ on: "pilot", do: "stop" });
      if (letter) typist.type(prompt, letter);
      else if (e.code === "Backspace") typist.backspace(prompt);
      else typist.done(prompt);
    },
    true,
  );
  // The pilot's line and what the bridge offers follow the game four times a second.
  setInterval(() => {
    const key = JSON.stringify(pilotView() ?? null);
    if (key !== pilotKey) {
      pilotKey = key;
      draw();
    }
  }, 250);
} else document.title = "Starflight panels";
setInterval(() => void poll(), 250);
void poll();
