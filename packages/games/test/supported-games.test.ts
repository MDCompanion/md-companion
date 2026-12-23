// docs/SUPPORTED-GAMES.md against the games in the app: each game once, under one of three
// headings, in title order, naming a Tweak exactly when the game has one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { GAMES, type KnownGame } from "../index.ts";

const page = readFileSync(resolve(import.meta.dirname, "../../../docs/SUPPORTED-GAMES.md"), "utf8");
const TIERS = ["Enhanced", "Supported", "Preliminary"];

const rows: { tier: string; title: string; extras: string }[] = [];
const headings: string[] = [];
for (const line of page.split(/\r?\n/)) {
  if (line.startsWith("## ")) headings.push(line.slice(3).trim());
  const cells = line.split("|").map((c) => c.trim());
  if (cells.length > 3 && cells[1] !== "Game" && !/^:?-+:?$/.test(cells[1]))
    rows.push({ tier: headings.at(-1) ?? "", title: cells[1], extras: cells[2] });
}

/** A title without its article, case and punctuation. */
const key = (title: string) =>
  title
    .toLowerCase()
    .replaceAll("&", "and")
    .replace(/^the /, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** The page's rows for a game: its exact title or, failing that, a longer or shorter form no other game has exactly. */
const exact = new Set(GAMES.map((g) => key(g.game.title)));
function rowsOf(known: KnownGame) {
  const k = key(known.game.title);
  const same = rows.filter((r) => key(r.title) === k);
  if (same.length > 0) return same;
  return rows.filter((r) => {
    const t = key(r.title);
    return !exact.has(t) && (t.startsWith(`${k} `) || k.startsWith(`${t} `));
  });
}

/** A game's Tweaks are its house rules and its wide view's picture aid, which only a running view holds: read from its source. */
function hasTweak(known: KnownGame): boolean {
  const view = resolve(import.meta.dirname, "../../..", dirname(known.path), "wideview.ts");
  return (known.game.houseRules?.length ?? 0) > 0 || (existsSync(view) && /^\s*(?:readonly )?aid = \{/m.test(readFileSync(view, "utf8")));
}

test("every game has one row, and every row is a game", () => {
  const listed = GAMES.map((g) => {
    const found = rowsOf(g);
    assert.equal(found.length, 1, `${g.game.title}: ${found.length} rows`);
    return found[0];
  });
  assert.equal(new Set(listed).size, GAMES.length, "two games share a row");
  assert.deepEqual(
    rows.filter((r) => !listed.includes(r)).map((r) => r.title),
    [],
    "rows that are no game of the app",
  );
});

test("the games stand under the three tiers, best first, and a count the page gives for a tier is right", () => {
  assert.deepEqual([...new Set(rows.map((r) => r.tier))], TIERS);
  for (const [, tier, count] of page.matchAll(/\b(Enhanced|Supported|Preliminary) \((\d+)\)/g))
    assert.equal(rows.filter((r) => r.tier === tier).length, Number(count), tier);
});

test("each tier lists its games by title, leaving out a leading The", () => {
  for (const tier of TIERS) {
    const titles = rows.filter((r) => r.tier === tier).map((r) => r.title.replace(/^The /, ""));
    assert.deepEqual(
      titles,
      [...titles].sort((a, b) => a.localeCompare(b, "en", { numeric: true })),
      tier,
    );
  }
});

test("a row names a Tweak exactly when the game has one", () => {
  const wrong = GAMES.flatMap((g) => {
    const named = rowsOf(g).some((r) => /\bTweaks?\b/.test(r.extras));
    return named === hasTweak(g)
      ? []
      : [`${g.game.title}: the app has ${hasTweak(g) ? "a" : "no"} Tweak, the page names ${named ? "one" : "none"}`];
  });
  assert.deepEqual(wrong, []);
});
