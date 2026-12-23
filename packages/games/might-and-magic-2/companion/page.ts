// The automap, the world map, the fight, the bestiary, what's here, the skills check, the party
// and its gear, the journal and the quest log (with the Last time card on top) beside the game.
// Browser only. All come from /companion/panels; the drawing is one function per panel (draw.ts,
// shared with pagepanels.ts) and each panel is one section of the page, so a later window or second
// screen can show one alone (?panels=1 shows the panels without the game; &panel=map, world,
// battle, bestiary, here, skills, party, journal, quests, spells, hirelings, town or codex shows
// just that one, filling the page).

import { FOE_LEVELS, compareOn, foeLevel } from "../foes.ts";
import type { BattleView, BestiaryView, FoeLevel, GearView } from "../foes.ts";
import { AUTOMAP_MODES, SIZE, automapMode, routeTo } from "../panels.ts";
import type { AutomapMode, AutomapView, MemberView } from "../panels.ts";
import { NOTES_LEVELS, notesLevel } from "../places.ts";
import type { NotesLevel } from "../places.ts";
import type { CalendarView, HereView, SkillLine, WorldView } from "../world.ts";
import { JOURNAL_FILTERS, journalFilter } from "../story.ts";
import type { JournalFilter, JournalView, RecapView } from "../story.ts";
import { QUEST_LEVELS, questLevel } from "../quests.ts";
import type { QuestLevel, QuestView } from "../quests.ts";
import { SPELL_LEVELS, spellLevel } from "../spells.ts";
import type { SpellBookView, SpellLevel } from "../spells.ts";
import { HIRE_LEVELS, hireLevel } from "../town.ts";
import type { HireLevel, HireView, TownView } from "../town.ts";
import { LAYOUT_OFF, layoutOn } from "../layout.ts";
import type { LayoutView } from "../layout.ts";
import { Walker, walkOn, walkRefusal, wayFor } from "../walk.ts";
import { codexOn, codexSection } from "../codex.ts";
import type { CodexSection, CodexView } from "../codex.ts";
import { layoutLine } from "./panels/map.ts";
import {
  drawAutomap,
  drawBattle,
  drawBestiary,
  drawCodexDetail,
  drawCodexList,
  drawCodexTabs,
  drawGear,
  drawHere,
  drawHirelings,
  drawJournal,
  drawParty,
  drawQuests,
  drawRecap,
  drawSkills,
  drawSpells,
  drawTown,
  drawWorldMap,
} from "./draw.ts";

const $ = (id: string) => document.getElementById(id)!;
const query = new URLSearchParams(location.search);
const alone = query.get("panels") === "1";
const one = query.get("panel");
if (
  one === "map" ||
  one === "world" ||
  one === "battle" ||
  one === "bestiary" ||
  one === "here" ||
  one === "skills" ||
  one === "party" ||
  one === "journal" ||
  one === "quests" ||
  one === "spells" ||
  one === "hirelings" ||
  one === "town" ||
  one === "codex"
)
  document.body.classList.add("one", `one-${one}`);

const MODE_KEY = "sfp.might-and-magic-2.automap";
let mode: AutomapMode = automapMode(localStorage.getItem(MODE_KEY));
// Off, as the original game: the whole area is drawn only when asked for, and only drawn (layout.ts).
const LAYOUT_KEY = "sfp.might-and-magic-2.layout";
let layoutSetting = layoutOn(localStorage.getItem(LAYOUT_KEY));
let layout: LayoutView = LAYOUT_OFF;
// Off, as the original game: no place notes until the player asks for them.
const NOTES_KEY = "sfp.might-and-magic-2.notes";
let level: NotesLevel = notesLevel(localStorage.getItem(NOTES_KEY));
type Tab = "area" | "world" | "battle" | "bestiary";
let tab: Tab = one === "world" || one === "battle" || one === "bestiary" ? one : "area";
// Off, as the original game: no foe details and no item compare until asked for.
const FOES_KEY = "sfp.might-and-magic-2.foes";
let foes: FoeLevel = foeLevel(localStorage.getItem(FOES_KEY));
const COMPARE_KEY = "sfp.might-and-magic-2.compare";
let compare = compareOn(localStorage.getItem(COMPARE_KEY));
let pickedItem = 0;
// The quest log shows only what the party has met (Seen) until the player asks for more.
const QUESTS_KEY = "sfp.might-and-magic-2.quests";
let quests: QuestLevel = questLevel(localStorage.getItem(QUESTS_KEY));
const JOURNAL_KEY = "sfp.might-and-magic-2.journal";
let journal: JournalFilter = journalFilter(localStorage.getItem(JOURNAL_KEY));
let search = "";
// The spell book and the hireling roster are off, as the original game, until asked for.
const SPELLS_KEY = "sfp.might-and-magic-2.spells";
let spells: SpellLevel = spellLevel(localStorage.getItem(SPELLS_KEY));
const HIRE_KEY = "sfp.might-and-magic-2.hirelings";
let hirelings: HireLevel = hireLevel(localStorage.getItem(HIRE_KEY));
// The codex (codex.ts) is off, as the original game: no panel on the page until asked for.
const CODEX_KEY = "sfp.might-and-magic-2.codex";
let codex = codexOn(localStorage.getItem(CODEX_KEY));
let codexSec: CodexSection = "foes";
let codexQ = "";
let codexEntry = -1;
// Tap to walk (walk.ts) is off, as the original game, until asked for. Beside the Node host the
// walk runs here, in the page that owns the player: the way comes from the automap the host sent,
// and the presses go through the player's own input path (PlayerHandle.setAutoPad).
const WALK_KEY = "sfp.might-and-magic-2.walk";
let walk = walkOn(localStorage.getItem(WALK_KEY));
const walker = new Walker();
/** The player on this page (none on the panels-only page: the game is then in another page). */
let playerRam: (() => Uint8Array | null) | null = null;
const openLists = new Set<string>();
/** The Last time card closed in this page (its id). */
let recapClosed = 0;
/** The tab to go back to when a fight ends, and whether a fight was on at the last look. */
let before: Tab | null = null;
let fighting = false;
let calendar = "";
let last: AutomapView | null = null;
let target: { area: number; x: number; y: number } | null = null;

const select = $("mode") as HTMLSelectElement;
for (const m of AUTOMAP_MODES) select.add(new Option(m.label, m.value));
select.value = mode;
select.addEventListener("change", () => {
  mode = automapMode(select.value);
  localStorage.setItem(MODE_KEY, mode);
});

const layoutSelect = $("layoutmode") as HTMLSelectElement;
layoutSelect.value = layoutSetting ? "on" : "off";
layoutSelect.addEventListener("change", () => {
  layoutSetting = layoutOn(layoutSelect.value);
  localStorage.setItem(LAYOUT_KEY, layoutSetting ? "on" : "off");
});

const notesSelect = $("notes") as HTMLSelectElement;
for (const n of NOTES_LEVELS) notesSelect.add(new Option(n.label, n.value));
notesSelect.value = level;
notesSelect.addEventListener("change", () => {
  level = notesLevel(notesSelect.value);
  localStorage.setItem(NOTES_KEY, level);
});

const foesSelect = $("foes") as HTMLSelectElement;
for (const f of FOE_LEVELS) foesSelect.add(new Option(f.label, f.value));
foesSelect.value = foes;
foesSelect.addEventListener("change", () => {
  foes = foeLevel(foesSelect.value);
  localStorage.setItem(FOES_KEY, foes);
});
const compareSelect = $("comparemode") as HTMLSelectElement;
compareSelect.value = compare ? "on" : "off";
compareSelect.addEventListener("change", () => {
  compare = compareOn(compareSelect.value);
  localStorage.setItem(COMPARE_KEY, compare ? "on" : "off");
});

const questSelect = $("questlevel") as HTMLSelectElement;
for (const q of QUEST_LEVELS) questSelect.add(new Option(q.label, q.value));
questSelect.value = quests;
questSelect.addEventListener("change", () => {
  quests = questLevel(questSelect.value);
  localStorage.setItem(QUESTS_KEY, quests);
});
const journalSelect = $("journalfilter") as HTMLSelectElement;
for (const f of JOURNAL_FILTERS) journalSelect.add(new Option(f.label, f.value));
journalSelect.value = journal;
journalSelect.addEventListener("change", () => {
  journal = journalFilter(journalSelect.value);
  localStorage.setItem(JOURNAL_KEY, journal);
});
const spellSelect = $("spelllevel") as HTMLSelectElement;
for (const l of SPELL_LEVELS) spellSelect.add(new Option(l.label, l.value));
spellSelect.value = spells;
spellSelect.addEventListener("change", () => {
  spells = spellLevel(spellSelect.value);
  localStorage.setItem(SPELLS_KEY, spells);
});
const hireSelect = $("hirelevel") as HTMLSelectElement;
for (const l of HIRE_LEVELS) hireSelect.add(new Option(l.label, l.value));
hireSelect.value = hirelings;
hireSelect.addEventListener("change", () => {
  hirelings = hireLevel(hireSelect.value);
  localStorage.setItem(HIRE_KEY, hirelings);
});
const codexSelect = $("codexmode") as HTMLSelectElement;
codexSelect.value = codex ? "on" : "off";
codexSelect.addEventListener("change", () => {
  codex = codexOn(codexSelect.value);
  localStorage.setItem(CODEX_KEY, codex ? "on" : "off");
  if (!codex) codexEntry = -1;
});
const codexBox = $("codexsearch") as HTMLInputElement;
codexBox.addEventListener("input", () => {
  codexQ = codexBox.value;
  codexEntry = -1;
});
// Typing a search must not reach the game's keys.
for (const type of ["keydown", "keyup", "keypress"]) codexBox.addEventListener(type, (e) => e.stopPropagation());
const walkSelect = $("walkmode") as HTMLSelectElement;
walkSelect.value = walk ? "on" : "off";
walkSelect.addEventListener("change", () => {
  walk = walkOn(walkSelect.value);
  localStorage.setItem(WALK_KEY, walk ? "on" : "off");
  if (!walk) walker.stop("Stopped: Tap to walk was turned off.");
  if (last) show(last);
});
/** Asks for a walk to a square of the area on the map; the reason it cannot start becomes the walk's line. */
function walkTo(x: number, y: number): void {
  if (!last) return;
  const refused = walkRefusal(walk, last);
  if (refused) walker.refuse(refused);
  else walker.start(playerRam ? playerRam() : null, wayFor(last, { x, y }));
  show(last);
}
$("walkthere").addEventListener("click", () => target && walkTo(target.x, target.y));
$("walkstop").addEventListener("click", () => {
  walker.stop("Stopped.");
  if (last) show(last);
});
const searchBox = $("search") as HTMLInputElement;
searchBox.addEventListener("input", () => (search = searchBox.value));
for (const type of ["keydown", "keyup", "keypress"]) searchBox.addEventListener(type, (e) => e.stopPropagation());

function showTab(): void {
  $("tab-area").classList.toggle("on", tab === "area");
  $("tab-world").classList.toggle("on", tab === "world");
  $("tab-battle").classList.toggle("on", tab === "battle");
  $("tab-bestiary").classList.toggle("on", tab === "bestiary");
  ($("foepanel") as HTMLElement).hidden = tab !== "battle" && tab !== "bestiary";
  ($("battle") as HTMLElement).hidden = tab !== "battle";
  ($("bestiary") as HTMLElement).hidden = tab !== "bestiary";
  ($("map") as HTMLElement).hidden = tab !== "area";
  ($("world") as HTMLElement).hidden = tab !== "world";
  ($("worldkey") as HTMLElement).hidden = tab !== "world";
  ($("picked") as HTMLElement).hidden = tab !== "area";
  if (tab !== "area") ($("noterow") as HTMLElement).hidden = true;
}
$("tab-area").addEventListener("click", () => {
  tab = "area";
  showTab();
});
$("tab-world").addEventListener("click", () => {
  tab = "world";
  showTab();
});
$("tab-battle").addEventListener("click", () => {
  tab = "battle";
  showTab();
});
$("tab-bestiary").addEventListener("click", () => {
  tab = "bestiary";
  showTab();
});

const openCards = new Set<number>();

function show(v: AutomapView): void {
  last = v;
  $("where").textContent = v.on ? `Automap: ${v.title}` : "Automap";
  if (tab === "area") $("why").textContent = layout.on ? layoutLine(layout, v.on, v.why).trim() : v.why;
  $("at").textContent =
    (v.on && v.party ? `x ${v.party.x}, y ${v.party.y}, facing ${v.party.facing}` : "") +
    (calendar ? `${v.on ? "  " : ""}${calendar}` : "");
  if (target && (!v.on || target.area !== v.area)) target = null;
  // With tap to walk on in a town the way shown is the one a walk takes (round a service's square when it can); a walk under way shows what is left.
  const going = walker.state === "walking";
  const able = walk && !walkRefusal(walk, v) && !!playerRam;
  const way = going
    ? walker.way()
    : v.on && v.party && target
      ? able
        ? wayFor(v, target)
        : routeTo(v.cells, v.party, target, v.outdoor)
      : null;
  drawAutomap($("map") as HTMLCanvasElement, v, way, going ? walker.target : target, layout);
  ($("walkrow") as HTMLElement).hidden = tab !== "area" || !playerRam;
  ($("walkstop") as HTMLElement).hidden = !going;
  const there = $("walkthere") as HTMLButtonElement;
  there.hidden = !walk || !target || going;
  there.disabled = !able || !way || (!!target && !!v.party && v.party.x === target.x && v.party.y === target.y);
  $("walkline").textContent = !walk || tab !== "area" ? "" : walker.state !== "idle" ? walker.text : target ? walkRefusal(walk, v) : "";
  ($("noterow") as HTMLElement).hidden = !target || tab !== "area";
  if (target) {
    const note = v.notes.find((n) => n.x === target!.x && n.y === target!.y);
    const here = v.party && v.party.x === target.x && v.party.y === target.y;
    $("picked").textContent =
      `Square ${target.x}, ${target.y}: ` +
      (here ? "the party is here." : way ? `${way.length} steps by the way shown.` : "no way known yet through the squares on the map.") +
      (note ? ` Note: ${note.text}` : "");
  } else {
    $("picked").textContent = v.on ? "Click a square for the way there and a note." : "";
  }
}

$("map").addEventListener("click", (e) => {
  if (!last || !last.on) return;
  const canvas = $("map") as HTMLCanvasElement;
  const box = canvas.getBoundingClientRect();
  const x = Math.floor(((e.clientX - box.left) / box.width) * SIZE);
  const y = SIZE - 1 - Math.floor(((e.clientY - box.top) / box.height) * SIZE);
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  target = { area: last.area, x, y };
  ($("note") as HTMLInputElement).value = last.notes.find((n) => n.x === x && n.y === y)?.text ?? "";
  show(last);
});
$("save").addEventListener("click", () => {
  if (!target) return;
  void fetch("/companion/note", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...target, text: ($("note") as HTMLInputElement).value }),
  });
});
$("clear").addEventListener("click", () => {
  target = null;
  if (last) show(last);
});
// Typing a note must not reach the game's keys.
for (const type of ["keydown", "keyup", "keypress"]) $("note").addEventListener(type, (e) => e.stopPropagation());

let bestiaryShown = "";
let journalShown = "";
let questsShown = "";
let spellsShown = "";
let hireShown = "";
let townShown = "";
let codexShown = "";
function showCodex(v: CodexView): void {
  // With the Codex setting off the panel does not exist on the page.
  ($("panel-codex") as HTMLElement).hidden = !v.on;
  if (!v.on) {
    codexShown = "";
    return;
  }
  const key = JSON.stringify(v);
  if (key === codexShown) return;
  codexShown = key;
  drawCodexTabs($("codextabs"), v, (section) => {
    codexSec = codexSection(section);
    codexEntry = -1;
  });
  drawCodexList($("codexlist"), v, codexEntry, (id) => (codexEntry = codexEntry === id ? -1 : id));
  drawCodexDetail($("codexdetail"), v);
  $("codexcount").textContent = v.hidden ? "" : v.query ? `${v.entries.length} of ${v.total}` : `${v.total} entries`;
}
async function tick(): Promise<void> {
  try {
    const panels = (await (
      await fetch(
        `/companion/panels?automap=${mode}${layoutSetting ? "&layout=on" : ""}&notes=${level}&foes=${foes}&compare=${compare ? "on" : "off"}&item=${pickedItem}&quests=${quests}&journal=${journal}&q=${encodeURIComponent(search)}&spells=${spells}&hirelings=${hirelings}${codex ? `&codex=on&cs=${codexSec}&cq=${encodeURIComponent(codexQ)}&ce=${codexEntry}` : ""}`,
      )
    ).json()) as {
      codex: CodexView;
      spells: SpellBookView;
      hirelings: HireView;
      town: TownView;
      party: MemberView[];
      automap: AutomapView;
      layout: LayoutView;
      world: WorldView;
      skills: SkillLine[];
      here: HereView;
      calendar: CalendarView;
      battle: BattleView;
      bestiary: BestiaryView;
      gear: GearView;
      journal: JournalView;
      quests: QuestView;
      recap: RecapView;
    };
    // The journal and the quest log are drawn again only when they change, so their scroll stays put.
    const j = JSON.stringify(panels.journal);
    if (j !== journalShown) {
      journalShown = j;
      drawJournal($("journal"), panels.journal);
      $("journalcount").textContent =
        `${panels.journal.total} lines kept` + (panels.journal.search ? `; ${panels.journal.matched} hold "${panels.journal.search}"` : "");
    }
    const q = JSON.stringify(panels.quests);
    if (q !== questsShown) {
      questsShown = q;
      drawQuests($("quests"), panels.quests);
    }
    // Each drawn again only when it changes, so its scroll and open lists stay put.
    const sp = JSON.stringify(panels.spells);
    if (sp !== spellsShown) {
      spellsShown = sp;
      drawSpells($("spells"), panels.spells);
    }
    const hi = JSON.stringify(panels.hirelings);
    if (hi !== hireShown) {
      hireShown = hi;
      drawHirelings($("hirelings"), panels.hirelings);
    }
    // "Walk" beside each service found, while a walk can be asked for in that town.
    const walkable = walk && !!playerRam && panels.town.inside && walker.state !== "walking" && !walkRefusal(walk, panels.automap);
    const tw = JSON.stringify([panels.town, walkable]);
    if (tw !== townShown) {
      townShown = tw;
      drawTown($("town"), panels.town, openLists, walkable ? walkTo : undefined);
    }
    showCodex(panels.codex);
    const recap = panels.recap;
    const showRecap = recap.on && recap.id !== recapClosed && !one;
    if (showRecap && ($("panel-recap") as HTMLElement).hidden)
      drawRecap($("recap"), recap, () => {
        recapClosed = recap.id;
        ($("panel-recap") as HTMLElement).hidden = true;
      });
    ($("panel-recap") as HTMLElement).hidden = !showRecap;
    drawParty($("party"), panels.party);
    drawGear($("gear"), $("compare"), panels.gear, (index) => (pickedItem = pickedItem === index ? 0 : index));
    // The Battle tab opens itself when a fight starts (unless Foe details is off) and gives way when it ends.
    const inFight = panels.battle.on && panels.battle.state !== "none";
    if (inFight && !fighting && tab !== "battle" && !one) {
      before = tab;
      tab = "battle";
      showTab();
    } else if (!inFight && fighting && before && tab === "battle") {
      tab = before;
      before = null;
      showTab();
    }
    fighting = inFight;
    drawBattle($("battle"), panels.battle);
    // The bestiary is redrawn only when its list changes, so an open card stays open under the pointer.
    const listed = JSON.stringify(panels.bestiary);
    if (listed !== bestiaryShown) {
      bestiaryShown = listed;
      drawBestiary($("bestiary"), panels.bestiary, openCards);
    }
    $("foecount").textContent = panels.bestiary.on ? `${panels.bestiary.metCount} of ${panels.bestiary.total} kinds met` : "";
    calendar = panels.calendar.text;
    $("ages").textContent = panels.calendar.warnings.join(" ");
    layout = panels.layout;
    show(panels.automap);
    drawWorldMap($("world") as HTMLCanvasElement, panels.world);
    if (tab === "world") {
      $("where").textContent = panels.world.on ? `World map: ${panels.world.where}` : "World map";
      $("why").textContent = panels.world.why;
    } else if (tab === "battle" || tab === "bestiary") {
      $("where").textContent = tab === "battle" ? "Battle" : "Bestiary";
      $("why").textContent = "";
    }
    $("heretitle").textContent = drawHere($("here"), panels.here);
    drawSkills($("skills"), panels.skills);
  } catch {
    $("why").textContent = "Waiting for the game";
  }
  setTimeout(() => void tick(), 250);
}

showTab();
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
    };
  };
  const chosen = (await import("/game.js" as string)) as {
    game: { title: string };
    place: { storagePrefix?: string; canChangeGame?: boolean };
  };
  document.title = chosen.game.title;
  const handle = player.mountPlayer($("gamehost"), chosen.game, chosen.place);
  playerRam = () => handle.machine()?.ram ?? null;
  handle.setAutoPad((machine, held) => (walk ? walker.pad(machine.ram, held) : 0));
}
void tick();
