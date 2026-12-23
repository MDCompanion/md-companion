// Tests reach files in the gitignored local/ folder only through shared/localdata.ts, so a missing
// file is a clear skip. This test fails on any other route to local/ in the files checked, and
// checks that shared/localdata.ts finds the main checkout's files from a git worktree.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { MAIN, ROOT, localPath, mainRoot } from "../shared/localdata.ts";

/**
 * What is checked: every test file (a folder named test), and the ROM lookup in library.ts. Tools
 * and the player are not: they write their own output (logs, positions, saves) into the checkout
 * they run in.
 */
const CHECKED = (rel: string) => /(^|\/)test\//.test(rel) || rel === "packages/games/library.ts";

/** Checked files allowed to build their own path to local/, with the reason. */
const ALLOWED: Record<string, string> = {
  "packages/games/test/localdata.test.ts": "this check (its patterns name the routes it forbids)",
  "packages/player/test/first-start.test.ts": "builds a made-up checkout of its own under local/, reads none of local game files",
};

/** Ways of building a path into local/ without the helper. */
const ROUTES: [RegExp, string][] = [
  [/\.\.[\\/]+local[\\/"'`]/, `a relative path climbing to local/ ("../../local/...")`],
  [/(?:join|resolve)\(\s*[\w.$()]+\s*,\s*["'`]local["'`\\/]/, `join(ROOT or process.cwd(), "local/...")`],
  [/(?:join|resolve)\(\s*["'`]local[\\/"'`]/, `resolve("local/...") from the working folder`],
  [/["'`]\.\.["'`]\s*,\s*["'`]local["'`]/, `"..", "local" path parts`],
  [/\bworktrees\b/, "its own test for a worktree (use MAIN from shared/localdata.ts)"],
  [/\.\.[\\/]+genesis-roms\b/, `a relative path climbing to genesis-roms/ (use join(MAIN, "genesis-roms"))`],
  [/(?:join|resolve)\(\s*(?:ROOT|root)\s*,\s*["'`]genesis-roms/, `join(ROOT, "genesis-roms") (use MAIN: a worktree has none)`],
  [
    /import\s*\{[^}]*\bDEV\b[^}]*\}\s*from\s*["'`][^"'`]*tools\//,
    'a positions folder imported from a tool, which builds it from its own checkout (use localPath("runtime/dev"))',
  ],
];

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (/\.(ts|mts|js|mjs)$/.test(name)) out.push(path);
  }
  return out;
}

test("no test reaches local/ except through shared/localdata.ts", () => {
  const found: string[] = [];
  for (const top of ["packages", "apps", "tools"]) {
    let files: string[];
    try {
      files = sources(join(ROOT, top));
    } catch {
      continue;
    }
    for (const file of files) {
      const rel = relative(ROOT, file).split("\\").join("/");
      if (!CHECKED(rel) || ALLOWED[rel]) continue;
      readFileSync(file, "utf8")
        .split(/\r?\n/)
        .forEach((line, i) => {
          const code = line.trim();
          if (code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")) return;
          for (const [re, what] of ROUTES) if (re.test(line)) found.push(`${rel}:${i + 1}: ${what}\n    ${code}`);
        });
    }
  }
  assert.deepEqual(found, [], `Use localPath() from packages/games/shared/localdata.ts instead:\n${found.join("\n")}\n`);
});

test("from a worktree, the main checkout's files are found; a worktree's own file comes first", () => {
  // A fixed folder in the system's temp, overwritten each run (nothing is ever deleted).
  const base = join(tmpdir(), "md-companion-localdata-check");
  const main = join(base, "main");
  const tree = join(base, "worktree");
  mkdirSync(join(main, ".git", "worktrees", "W"), { recursive: true });
  mkdirSync(join(main, "local", "states", "game"), { recursive: true });
  mkdirSync(join(tree, "local", "states", "game"), { recursive: true });
  writeFileSync(join(tree, ".git"), `gitdir: ${join(main, ".git", "worktrees", "W")}\n`);
  writeFileSync(join(main, "local", "states", "game", "start.state"), "main");
  writeFileSync(join(main, "local", "config.json"), "{}");
  writeFileSync(join(tree, "local", "config.json"), "{}");

  assert.equal(mainRoot(tree), main);
  assert.equal(mainRoot(main), main);
  const roots = { root: tree, main };
  // A folder the worktree also made: the main checkout's folder wins.
  assert.equal(localPath("states/game", roots), join(main, "local", "states", "game"));
  assert.equal(localPath("states/game/start.state", roots), join(main, "local", "states", "game", "start.state"));
  // A file the worktree has of its own (the copied config): the worktree's.
  assert.equal(localPath("config.json", roots), join(tree, "local", "config.json"));
});

test("this checkout reaches every saved state the main checkout holds", () => {
  const states = join(MAIN, "local", "states");
  let games: string[];
  try {
    games = readdirSync(states).filter((g) => statSync(join(states, g)).isDirectory());
  } catch {
    return; // a PC with no saved states at all (a fresh clone): nothing to reach
  }
  for (const g of games) {
    for (const f of readdirSync(join(states, g)).filter((n) => n.endsWith(".state"))) {
      const p = localPath(`states/${g}/${f}`);
      assert.ok(statSync(p, { throwIfNoEntry: false })?.isFile(), `not reachable from ${ROOT}: ${g}/${f}`);
    }
  }
});
