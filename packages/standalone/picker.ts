// The ROM picker page: the files chosen, what each became, and an archive's list of ROMs.

import { ARCHIVE_WORDS } from "../archive/index.ts";
import { likelyExtras } from "../games/shown.ts";
import { pageFoot } from "./foot.ts";
import { answerCopy, answerPick, keepPicked, storedGames } from "./library.ts";
import type { ArchiveQuestion, PickLine } from "./library.ts";
import type { KeyStore } from "./routes.ts";
import type { FolderRoms, RomFile, RomFolderApi } from "./desktop.ts";
import { ask, dialogOf, esc, footAgain, nav, quitRow, setNavAgain, wireQuit } from "./nav.ts";
import { folderBridge } from "./savesfolder.ts";

/** More files than this ticked at once are added with no questions: the best copy of each game in an archive. */
const ASK_UP_TO = 8;
/** Rows shown at once in the ROM folder's list; typing in its box narrows a longer one. */
const ROWS_SHOWN = 3000;

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

export function picker(
  host: HTMLElement,
  store: KeyStore,
  message = "",
  haveGames = false,
  api: RomFolderApi | null = null,
  folder: FolderRoms | null = null,
): void {
  document.title = "Add games";
  const intro =
    api && folder
      ? "Keep your ROMs in their folder. Games run from there."
      : `Choose ROMs or ${ARCHIVE_WORDS} containing them. The app keeps a copy.`;
  host.innerHTML = `<main class="psc-page"><h1>Add games</h1>
<p>${message ? `${esc(message)} ` : ""}${esc(intro)}</p>
<input type="file" multiple hidden data-id="file">
<ul><li><button class="psc-item" data-id="every" hidden><span class="t"></span><span class="n">Only files the app hasn't checked yet.</span></button></li>
<li><button class="psc-item" data-id="extras" hidden><span class="t"></span><span class="n">File names suggest widescreen, panels or Tweaks.</span></button></li>
<li><button class="psc-item" data-id="choose"><span class="t">Choose files</span><span class="n"></span></button></li>
<li><button class="psc-item" data-id="folder" hidden><span class="t">Choose a ROM folder</span><span class="n"></span></button></li>
<li><button class="psc-item" data-id="once" hidden><span class="t">Play without adding</span></button></li>
<li><a class="psc-item" href="/?choose=1" data-id="done"${haveGames ? "" : " hidden"}><span class="t">Back</span></a></li></ul>
<ul data-id="report"></ul>
<ul><li><a class="psc-item" href="/?saves=1" data-id="saves"><span class="t">Saves</span></a></li>
<li><a class="psc-item" href="/?about=1" data-id="about"><span class="t">About</span></a></li>${quitRow()}</ul></main>`;
  const part = (id: string) => host.querySelector(`[data-id="${id}"]`) as HTMLElement;
  const input = part("file") as HTMLInputElement;
  const done = part("done");
  const report = part("report");
  const quitBtn = host.querySelector<HTMLElement>('[data-id="quit"]');
  wireQuit(host);
  const items = () => [
    ...["every", "extras"].map(part).filter((row) => !row.hidden),
    part("choose"),
    ...(part("folder").hidden ? [] : [part("folder")]),
    ...(part("once").hidden ? [] : [part("once")]),
    ...(done.hidden ? [] : [done]),
    ...report.querySelectorAll<HTMLElement>(".psc-item"),
    part("saves"),
    part("about"),
    ...(quitBtn ? [quitBtn] : []),
  ];
  /** Where "Add games" (or "Choose files") stands: a row never starts on "Add all". */
  const own = () => items().indexOf(part("choose"));
  /** The mark on this row; B goes back to the games once there are some. */
  const move = (start = 0) => nav(items(), start, done.hidden ? {} : { back: () => done.click() });
  pageFoot();
  // After a question the mark is where it was.
  setNavAgain(() => {
    const at = items().findIndex((row) => row.classList.contains("sel"));
    move(at < 0 ? own() : at);
  });

  /** Says what became of each file, and wires the questions some lines ask. */
  const show = async (lines: PickLine[], summary = "") => {
    report.innerHTML = (summary ? `<li class="line">${esc(summary)}</li>` : "") + lines.map((l, i) => lineHtml(l, i)).join("");
    for (const [i, l] of lines.entries()) {
      if (l.pick) {
        const li = report.querySelector(`[data-line="${i}"]`)!;
        const choose = async () => {
          const chosen = await pickFromArchive(l.pick!);
          if (!chosen.length) return;
          const said = await answerPick(store, l.pick!, chosen);
          li.innerHTML = said.map((x) => esc(x.text)).join("<br>");
          li.className = `line ${said.every((x) => x.ok) ? "good" : "bad"}`;
          done.hidden = false;
          move(own() + 1);
        };
        li.querySelector("[data-choice]")!.addEventListener("click", () => void choose());
        continue;
      }
      if (!l.ask) continue;
      for (const button of report.querySelectorAll<HTMLElement>(`[data-line="${i}"] [data-choice]`)) {
        button.addEventListener("click", async () => {
          const said = await answerCopy(store, l.ask!, button.dataset.choice as "both" | "new");
          const li = report.querySelector(`[data-line="${i}"]`)!;
          li.innerHTML = `${esc(l.text)}. ${esc(said)}`;
          move(own() + 1);
        });
      }
    }
    if ((await storedGames(store)).length) done.hidden = false;
    // Start on "Back", or on the first question when there is one.
    const asks = report.querySelectorAll(".psc-item").length;
    const back = items().indexOf(done);
    move(asks ? back + 1 : Math.max(0, back));
    // An archive whose best is not clear: its list opens at once (the first such archive).
    const first = lines.findIndex((l) => l.pick);
    if (first >= 0) report.querySelector<HTMLElement>(`[data-line="${first}"] [data-choice]`)!.click();
  };

  if (api && folder) {
    const choose = part("choose");
    const change = part("folder");
    change.hidden = false;
    const openFile = api.openFile;
    if (openFile) {
      const once = part("once");
      once.hidden = false;
      once.addEventListener("click", () => void openFile());
    }
    // "" on Android until the player grants a folder: Add games then asks for one first.
    const where = () => api.folders?.().roms ?? "your ROM folder";
    let whole: RomFile[] = [];
    let extras: RomFile[] = [];
    const describe = async (files: RomFile[]) => {
      choose.querySelector(".t")!.textContent = "Add games";
      choose.querySelector(".n")!.textContent = !where()
        ? "Choose a ROM folder first."
        : files.length
          ? `Select from ${count(files.length, "game file")}.`
          : "No game files found. Check your ROM folder.";
      change.querySelector(".t")!.textContent = where() ? "Change ROM folder" : "Choose a ROM folder";
      change.querySelector(".n")!.textContent = where() ? where() : "None selected";
      whole = await folder.fresh(files);
      extras = whole.filter((f) => likelyExtras(f.name));
      const rows = [
        ["every", `Add all ${whole.length.toLocaleString("en")}`, whole.length > 1],
        ["extras", `Add likely matches (${extras.length.toLocaleString("en")})`, extras.length > 1 && extras.length < whole.length],
      ] as const;
      for (const [id, label, offered] of rows) {
        part(id).hidden = !offered;
        part(id).querySelector(".t")!.textContent = label;
      }
    };
    const none = () =>
      `No game files found in ${where()} or its subfolders. Use .md, .gen, .bin, .smd, .sgd or .68k files, or ${ARCHIVE_WORDS} containing them.`;
    let busy = false;
    void describe([]);
    void folder.files().then(async (files) => {
      await describe(files);
      const marked = items().find((row) => row.classList.contains("sel"));
      // The two rows on top have come in above the mark: it stays on the row it was on.
      if (!busy && marked && !document.querySelector("dialog")) move(Math.max(0, items().indexOf(marked)));
    });
    change.addEventListener("click", () => {
      if (busy) return;
      void api.chooseRomFolder().then(async (chosen) => {
        if (!chosen) return;
        const files = await folder.files(true);
        await describe(files);
        report.innerHTML =
          (files.length
            ? `<li class="line good">${esc(count(files.length, "game file"))} found in ${esc(chosen)}.</li>`
            : `<li class="line bad">${esc(none())}</li>`) + savesHint();
        move(own());
      });
    });
    choose.addEventListener("click", async () => {
      if (busy) return;
      const first = !where();
      if (first && !(await api.chooseRomFolder())) return;
      const files = await folder.files(true);
      await describe(files);
      if (!files.length) {
        report.innerHTML = `<li class="line bad">${esc(none())}</li>`;
        move(own() + 1);
        return;
      }
      await addFiles(await pickFromFolder(files, where()), first);
    });
    part("every").addEventListener("click", () => void addFiles(whole));
    part("extras").addEventListener("click", () => void addFiles(extras));
    const addFiles = async (ticked: RomFile[], first = false) => {
      if (busy || !ticked.length) return;
      busy = true;
      // Read and recognised one file at a time, so the page stays live and Stop works between files.
      const quiet = ticked.length > ASK_UP_TO;
      let stop = false;
      report.innerHTML = `<li class="line" data-id="progress">Adding ${count(ticked.length, "file")}</li><li><button class="psc-item" data-id="stop" data-does="Stop adding"><span class="t">Stop adding</span><span class="n">Games added so far are kept.</span></button></li>`;
      part("stop").addEventListener("click", () => {
        stop = true;
      });
      host.querySelector(".sel")?.classList.remove("sel"); // the row that started it: one mark on the page
      nav([part("stop")], 0);
      let looked = 0;
      const lines = await folder.sorting(async () => {
        const said: PickLine[] = [];
        const read: RomFile[] = [];
        for (const file of ticked) {
          if (stop) break;
          const name = file.name.slice(file.name.lastIndexOf("/") + 1);
          part("progress").textContent = `Adding ${(looked + 1).toLocaleString("en")} of ${ticked.length.toLocaleString("en")}: ${name}`;
          await new Promise((painted) => setTimeout(painted, 0));
          const bytes = await api.readRom(file.name).catch(() => null);
          looked++;
          if (!bytes) {
            said.push({
              name,
              ok: false,
              text: `Could not read ${name}. Check the file and folder access, then try Add games again.`,
            });
            continue;
          }
          // Unpacked once: the same ROMs are recognised and kept.
          const unpacked = await folder.adding(file, bytes);
          const kept = await keepPicked(store, [{ name, bytes, looked: unpacked }], { several: quiet ? "all" : "ask" });
          if (!kept.some((l) => l.pick)) read.push(file); // an archive still to be asked about is not done with
          // Many files at once: the better copy is simply played, and no file's bytes are held for a question.
          for (const line of kept) said.push(quiet ? { name: line.name, ok: line.ok, text: line.text, added: line.added } : line);
        }
        return { read, said };
      });
      busy = false;
      await describe(await folder.files());
      const added = lines.filter((l) => l.added).length;
      const refused = lines.filter((l) => !l.ok);
      const summary = [
        `${count(added, "game")} added from ${count(looked, "file")}.`,
        refused.length ? `${count(refused.length, "file")} not added (listed below).` : "",
        stop ? `Stopped: ${count(ticked.length - looked, "file")} not looked at.` : "",
      ]
        .filter(Boolean)
        .join(" ");
      // A short list says what each file became; a long one says only what needs the player's eye.
      const shown = lines.length > 12 ? lines.filter((l) => !l.ok || l.ask || l.pick) : lines;
      await show([...shown.filter((l) => l.ok), ...shown.filter((l) => !l.ok)], summary);
      if (first) report.insertAdjacentHTML("beforeend", savesHint());
    };
    move(own());
    return;
  }

  part("choose").addEventListener("click", () => input.click());
  move();
  input.addEventListener("change", async () => {
    const files = await Promise.all(
      [...(input.files ?? [])].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
    );
    if (!files.length) return;
    const lines = await keepPicked(store, files);
    // Every file taken and nothing to ask or tell: straight to the list.
    if (lines.some((l) => l.added) && lines.every((l) => l.ok && !l.ask && !l.pick && !l.told)) {
      location.href = "/?choose=1";
      return;
    }
    await show(lines);
  });
}

/**
 * On Android, while saves are kept only inside the app: where to keep them as files too, as other
 * emulators do (the Saves page's folder row). "" everywhere else.
 */
function savesHint(): string {
  const saves = folderBridge();
  try {
    if (!saves || saves.savesFolderName()) return "";
  } catch {
    return "";
  }
  return `<li class="line">Back up before uninstalling. For a second copy, use Saves &gt; Sync folder.</li>`;
}

/** What the rows of one folder of the ROM folder are: the folders inside it, then its game files. */
export function folderRows(
  files: RomFile[],
  dir: string,
  filter = "",
  extrasOnly = false,
): { folders: { name: string; files: number }[]; files: RomFile[] } {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const wanted = (f: RomFile) => {
    const name = f.name.toLowerCase();
    return words.every((w) => name.includes(w)) && (!extrasOnly || likelyExtras(f.name));
  };
  const inside = files.filter((f) => f.name.startsWith(dir));
  // Text in the box, or "extras only", looks through every folder below this one at once.
  if (words.length || extrasOnly) return { folders: [], files: inside.filter(wanted) };
  const folders = new Map<string, number>();
  const here: RomFile[] = [];
  for (const f of inside) {
    const rest = f.name.slice(dir.length);
    const cut = rest.indexOf("/");
    if (cut < 0) here.push(f);
    else folders.set(rest.slice(0, cut), (folders.get(rest.slice(0, cut)) ?? 0) + 1);
  }
  return { folders: [...folders].map(([name, n]) => ({ name, files: n })), files: here };
}

/**
 * The ROM folder's game files as a list to tick, moved through like the page (D-pad, A; L1 and R1
 * a page at a time; B or Esc cancels). Folders open in place, the box narrows the list as the
 * player types, and ticks are kept across both. Resolves with the files ticked, none when cancelled.
 */
async function pickFromFolder(files: RomFile[], where: string): Promise<RomFile[]> {
  const ticked = new Set<string>();
  let dir = "";
  let extrasOnly = false;
  const d = dialogOf(`<form method="dialog" class="psc-folder"><h2 data-id="where"></h2>
<div class="psc-buttons psc-tools"><input class="psc-item" type="search" data-id="filter" placeholder="Type part of a name" autocomplete="off" spellcheck="false"><button type="button" class="psc-item" data-id="extras"></button><button type="button" class="psc-item" data-id="all"></button></div>
<ul class="psc-scroll" data-id="rows"></ul>
<div class="psc-buttons"><button class="psc-item" value="add" data-id="add"></button><button class="psc-item" value=""><span class="t">Cancel</span></button></div></form>`);
  const part = (id: string) => d.querySelector(`[data-id="${id}"]`) as HTMLElement;
  const filter = part("filter") as HTMLInputElement;
  const rows = part("rows");
  let shown: RomFile[] = [];
  const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const label = () => {
    part("add").innerHTML = `<span class="t">Add selected (${ticked.size.toLocaleString("en")})</span>`;
    part("all").textContent =
      shown.length && shown.every((f) => ticked.has(f.name)) ? "Untick all shown" : `Tick all shown (${shown.length.toLocaleString("en")})`;
    part("extras").textContent = extrasOnly ? "Show all game files" : "Show likely matches";
    footAgain();
  };
  const draw = (focus: "rows" | "keep" = "rows") => {
    const view = folderRows(files, dir, filter.value, extrasOnly);
    shown = view.files.slice(0, ROWS_SHOWN);
    // A Windows folder is shown with backslashes; Android's folder name and Linux paths with slashes.
    const sep = where.includes("\\") ? "\\" : "/";
    part("where").textContent = `${where}${dir ? `${sep}${dir.slice(0, -1).replaceAll("/", sep)}` : ""}`;
    const up =
      dir && !filter.value && !extrasOnly
        ? `<li><button type="button" class="psc-item" data-up="1"><span class="t">Up one folder</span></button></li>`
        : "";
    const folders = view.folders
      .map(
        (f) =>
          `<li><button type="button" class="psc-item" data-dir="${esc(f.name)}"><span class="t">${esc(f.name)}</span> <span class="n">Folder, ${esc(count(f.files, "game file"))}</span></button></li>`,
      )
      .join("");
    const list = shown
      .map((f, i) => {
        const name = f.name.slice(dir.length);
        const mark = likelyExtras(f.name) ? ` <span class="g">Likely supported</span>` : "";
        return `<li><label class="psc-item psc-check" tabindex="0"><input type="checkbox" data-i="${i}"${ticked.has(f.name) ? " checked" : ""}> <span class="t">${esc(name)}</span>${mark} <span class="n">${size(f.size)}</span></label></li>`;
      })
      .join("");
    const more =
      view.files.length > shown.length
        ? `<li class="line">${esc(count(view.files.length - shown.length, "more file"))}: type part of a name to narrow the list.</li>`
        : "";
    const empty = !view.folders.length && !shown.length ? `<li class="line">No game file here matches.</li>` : "";
    rows.innerHTML = up + folders + list + more + empty;
    label();
    const items = [...d.querySelectorAll<HTMLElement>(".psc-item")];
    const first = items.findIndex((el) => rows.contains(el));
    const at = focus === "keep" ? items.indexOf(filter) : first >= 0 ? first : items.indexOf(part("add"));
    nav(items, Math.max(0, at), {
      back: () => d.close(""),
      backWord: "Cancel",
      start: { word: () => (ticked.size ? `Add ${ticked.size.toLocaleString("en")}` : ""), run: () => d.close("add") },
    });
    if (focus === "keep") filter.focus();
  };
  rows.addEventListener("change", (e) => {
    const box = e.target as HTMLInputElement;
    const file = shown[Number(box.dataset.i)];
    if (!file) return;
    if (box.checked) ticked.add(file.name);
    else ticked.delete(file.name);
    label();
  });
  rows.addEventListener("click", (e) => {
    const button = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!button) return;
    if (button.dataset.up) dir = dir.slice(0, dir.lastIndexOf("/", dir.length - 2) + 1);
    else if (button.dataset.dir !== undefined) dir += `${button.dataset.dir}/`;
    else return;
    draw();
  });
  filter.addEventListener("input", () => draw("keep"));
  // Enter in the box moves to the list; it never adds.
  filter.addEventListener("keydown", (e) => {
    if (e.key === "Enter") e.preventDefault();
  });
  part("extras").addEventListener("click", () => {
    extrasOnly = !extrasOnly;
    draw();
  });
  part("all").addEventListener("click", () => {
    const every = shown.every((f) => ticked.has(f.name));
    for (const f of shown) every ? ticked.delete(f.name) : ticked.add(f.name);
    draw();
  });
  const asked = ask(d, 0);
  draw();
  return (await asked) === "add" ? files.filter((f) => ticked.has(f.name)) : [];
}

/**
 * The list of an archive's ROMs when the best is not clear: one line each (game, version, what it
 * gets), the recommended one first, ticked and marked; the player ticks one or several. Resolves
 * with the indexes ticked, none when cancelled.
 */
async function pickFromArchive(q: ArchiveQuestion): Promise<number[]> {
  const rows = q.options
    .map((o, i) => {
      const bits = [o.recommended ? "Recommended" : "", o.version, o.what, o.name.slice(o.name.lastIndexOf("/") + 1)]
        .filter(Boolean)
        .join(" · ");
      return `<li><label class="psc-item psc-check" tabindex="0"><input type="checkbox" data-i="${i}"${o.recommended ? " checked" : ""}> <span class="t">${esc(o.title)}</span> <span class="n">${esc(bits)}</span></label></li>`;
    })
    .join("");
  const d = dialogOf(`<form method="dialog"><h2>${esc(q.archive)}: which to add?</h2><ul class="psc-scroll">${rows}</ul>
<div class="psc-buttons"><button class="psc-item" value="add"><span class="t">Add selected</span></button><button class="psc-item" value=""><span class="t">Cancel</span></button></div></form>`);
  const boxes = [...d.querySelectorAll<HTMLInputElement>("input[data-i]")];
  const ticked = () => boxes.filter((b) => b.checked).length;
  for (const b of boxes) b.addEventListener("change", footAgain);
  const said = await ask(d, 0, {
    backWord: "Cancel",
    start: { word: () => (ticked() ? `Add ${ticked()}` : ""), run: () => d.close("add") },
  });
  return said === "add" ? boxes.filter((b) => b.checked).map((b) => Number(b.dataset.i)) : [];
}

function lineHtml(l: PickLine, i: number): string {
  if (l.pick)
    return `<li class="line good" data-line="${i}">${esc(l.text)}<button class="psc-item" data-choice="pick"><span>Choose which to add</span></button></li>`;
  const choices = (l.ask?.choices ?? [])
    .map((c) => `<button class="psc-item" data-choice="${c}"><span>${c === "both" ? "Keep both" : "Use the new one"}</span></button>`)
    .join("");
  return `<li class="line ${l.ok ? "good" : "bad"}" data-line="${i}">${esc(l.text)}${choices}</li>`;
}
