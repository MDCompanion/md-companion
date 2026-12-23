// Which ROM to take from an archive that holds several (several versions of one game, or several
// games): plain logic over what the caller made of each ROM (packages/games/copies.ts, classify),
// so nothing here depends on the rest of the project. Browser and Node alike.
//
// The rule is the library's rank (packages/games/identify.ts): a verified copy first, then a
// recognised one, then one for the plain player. It is clear, and taken without asking, when one
// copy of one recognised game ranks above every other ROM inside (the rest being other copies of
// it, or copies no game here recognises). Otherwise the player is asked: two recognised games,
// two copies of equal rank at the top, or nothing recognised.

/** One ROM of the archive as the caller recognised it. */
export interface Judged {
  /** Its name inside the archive. */
  name: string;
  /** The game's id ("rom-<crc>" for a copy played with the plain player: each is its own game). */
  game: string;
  /** Higher is better (identify.ts, rank; 0.5 for the plain player). */
  rank: number;
  /** True when it plays with the plain player. */
  plain: boolean;
  /** What tells two copies apart (SHA-1, or the plain id): the same file twice is one copy. */
  sum: string;
}

export type ArchiveChoice =
  /** One is clearly best: `take` is its index; `others` the other ROMs (by index) not added. */
  | { kind: "take"; take: number; others: number[] }
  /** Not clear: every different ROM, by index, the recommended one first. */
  | { kind: "ask"; order: number[]; why: "games" | "equal" | "unknown" }
  | { kind: "none" };

/** The different ROMs (the first of a file found twice), by index. */
function distinct(all: Judged[]): number[] {
  const seen = new Set<string>();
  const out: number[] = [];
  all.forEach((j, i) => {
    if (seen.has(j.sum)) return;
    seen.add(j.sum);
    out.push(i);
  });
  return out;
}

/** Best first by rank; of equal ones, what their names say (dumpScore), then the archive's order. */
function byRank(all: Judged[], idx: number[]): number[] {
  return [...idx].sort((a, b) => all[b].rank - all[a].rank || dumpScore(all[b].name) - dumpScore(all[a].name) || a - b);
}

/** A file's name with no folder, ending, or bracketed marks: what variants of one game share. */
export function titlePart(name: string): string {
  const file = name.slice(name.lastIndexOf("/") + 1).replace(/\.[A-Za-z0-9]{1,4}$/, "");
  return file
    .replace(/[([].*$/, "")
    .trim()
    .toLowerCase();
}

/**
 * How good a dump its name says it is, by the marks ROM collections put in file names: "[!]" is a
 * verified good dump; "[b]" bad, "[h]" hacked, "[t]" trained, "[f]" fixed, "[p]" pirate, "[o]"
 * overdumped, "[a]" an alternate; "(Beta)", "(Proto)", "(Demo)" and "(Sample)" are not the released
 * game. Among equals a version for the USA or the world comes before Europe, then Japan. Higher is
 * better. A name with no marks scores 0, so it never beats or loses to another by this alone.
 */
export function dumpScore(name: string): number {
  const file = name.slice(name.lastIndexOf("/") + 1);
  let score = 0;
  if (/\[!\]/.test(file)) score += 100;
  if (/\[[bhtfpo]\d*[^\]]*\]/i.test(file)) score -= 200;
  if (/\[T[+-][^\]]*\]/.test(file)) score -= 150;
  if (/\((beta|proto|prototype|demo|sample)[^)]*\)/i.test(file)) score -= 120;
  if (/\[a\d*\]/i.test(file)) score -= 20;
  const region = /\(([^)]*)\)/.exec(file)?.[1] ?? "";
  if (/^(U|UE|JU|JUE|W|UEB|4|F)$|USA|World/.test(region)) score += 30;
  else if (/^E$|Europe/.test(region)) score += 20;
  else if (/^J$|Japan/.test(region)) score += 10;
  return score;
}

/**
 * The ROMs named as the archive is ("Sonic The Hedgehog.7z" holds "Sonic The Hedgehog (W) [!].gen"
 * beside hacks under other names): the game the player chose the archive for. All of them when no
 * name matches the archive's.
 */
function ownTitle(all: Judged[], idx: number[], archive: string): number[] {
  const title = titlePart(archive);
  const own = title ? idx.filter((i) => titlePart(all[i].name) === title) : [];
  return own.length ? own : idx;
}

/** Best first by what the names say (dumpScore); of equal ones, the archive's order. */
function byName(all: Judged[], idx: number[]): number[] {
  return [...idx].sort((a, b) => dumpScore(all[b].name) - dumpScore(all[a].name) || a - b);
}

/** What to do with the ROMs of an archive (see the top of this file). */
export function chooseRom(all: Judged[], archive = ""): ArchiveChoice {
  const idx = distinct(all);
  if (!idx.length) return { kind: "none" };
  if (idx.length === 1) return { kind: "take", take: idx[0], others: [] };
  const order = byRank(all, idx);
  const games = new Set(idx.filter((i) => !all[i].plain).map((i) => all[i].game));
  if (games.size === 0) {
    // Versions of one game no game here recognises: the one its name marks as the best dump is
    // taken when it stands alone at the top. Different games, or no clear best, are asked about.
    const named = byName(all, ownTitle(all, idx, archive));
    const rest = byName(all, idx).filter((i) => !named.includes(i));
    const oneGame = new Set(named.map((i) => titlePart(all[i].name))).size === 1;
    const clear = named.length === 1 || dumpScore(all[named[0]].name) > dumpScore(all[named[1]].name);
    if (oneGame && clear) return { kind: "take", take: named[0], others: [...named.slice(1), ...rest] };
    return { kind: "ask", order: [...named, ...rest], why: "unknown" };
  }
  if (games.size > 1) return { kind: "ask", order, why: "games" };
  const [best, next] = order;
  if (all[next].rank === all[best].rank) return { kind: "ask", order, why: "equal" };
  return { kind: "take", take: best, others: order.slice(1) };
}

/**
 * Every game of the archive with no question asked (the PC server's folder scan, the PC program's
 * ROM folder): the best copy of each recognised game; when nothing inside is recognised, every
 * different ROM (each is a game of its own for the plain player). Indexes in the archive's order.
 */
export function bestPerGame(all: Judged[]): number[] {
  const idx = distinct(all);
  const known = idx.filter((i) => !all[i].plain);
  if (!known.length) return idx;
  const best = new Map<string, number>();
  for (const i of byRank(all, known)) if (!best.has(all[i].game)) best.set(all[i].game, i);
  return [...best.values()].sort((a, b) => a - b);
}

/**
 * Every game of an archive the player chose among many files, with no question asked (the PC
 * program's Add games): the best copy of each recognised game, and of the others the best-named
 * version of each title (dumpScore). Indexes in the archive's order.
 */
export function bestPerTitle(all: Judged[], archive = ""): number[] {
  const every = distinct(all);
  // With nothing recognised inside, only the ROMs named as the archive is: not the hacks packed beside them.
  const idx = every.some((i) => !all[i].plain) ? every : ownTitle(all, every, archive);
  const best = new Map<string, number>();
  const order = [...idx].sort((a, b) => all[b].rank - all[a].rank || dumpScore(all[b].name) - dumpScore(all[a].name) || a - b);
  for (const i of order) {
    const key = all[i].plain ? `title:${titlePart(all[i].name)}` : `game:${all[i].game}`;
    if (!best.has(key)) best.set(key, i);
  }
  // A recognised game's own versions are not also added as games of the plain player.
  const known = new Set([...best.keys()].filter((key) => key.startsWith("game:")));
  const taken = known.size ? [...best].filter(([key]) => known.has(key)).map(([, i]) => i) : [...best.values()];
  return taken.sort((a, b) => a - b);
}

/** Why a copy was taken, in a few words. */
export function takenBecause(j: Judged): string {
  if (j.plain) return dumpScore(j.name) > 0 ? "the best copy by its name" : "the only Mega Drive ROM";
  return j.rank >= 1.5 ? "the verified copy" : "a recognised copy";
}

/** The one line said when a copy is taken from several: "Jungle Strike (UE) [!].gen: the verified copy; 6 other versions in the archive were not added". */
export function takenLine(file: string, j: Judged, others: number): string {
  const rest = others ? `; ${others} other version${others === 1 ? " in the archive was" : "s in the archive were"} not added` : "";
  return `${file}: ${takenBecause(j)}${rest}`;
}
