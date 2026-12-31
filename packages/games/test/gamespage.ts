// Reads the supported games page: one table of all games, or the overview that links each Enhanced
// game's own guide and lists the discs with their controls further down.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export interface GameRow {
  tier: string;
  title: string;
  extras: string;
}

/** The page's text, its games, and the titles of its discs, which are listed apart and count as no game. */
export function readGamesPage(path: string): { page: string; rows: GameRow[]; discs: string[] } {
  const page = readFileSync(path, "utf8");
  const rows: GameRow[] = [];
  const discs: string[] = [];
  let tier = "";
  let within = false;
  for (const line of page.split(/\r?\n/)) {
    if (line.startsWith("## ")) [tier, within] = [line.slice(3).trim(), false];
    else if (line.startsWith("### ")) within = true;
    // A guide's table gives a Tweak the default Normal, and no other option.
    const guide = /^- \[([^\]]+)\]\((games\/[\w-]+\.md)\)/.exec(line);
    if (guide) {
      const tweak = /^\| [^|]+ \| Normal \|/m.test(readFileSync(join(dirname(path), guide[2]), "utf8"));
      rows.push({ tier, title: guide[1], extras: tweak ? "Tweaks" : "" });
    }
    const cells = line.split("|").map((c) => c.trim());
    if (cells.length <= 3 || cells[1] === "Game" || /^:?-+:?$/.test(cells[1])) continue;
    if (tier !== "Sega CD") rows.push({ tier, title: cells[1], extras: cells[2] });
    // The tables under a disc's own heading list its controls.
    else if (!within) discs.push(cells[1].split(" · [")[0]);
  }
  return { page, rows, discs };
}
