// The one way to reach local game files under the gitignored local/ folder (config, saved states,
// positions, scripts) from code and tests.
//
// In a git worktree, a file under local/ is looked for there first, then in the main checkout, so a
// test that needs one is not skipped for want of a copy. packages/games/test/localdata.test.ts fails
// on any other route to local/.

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

/** The root of this checkout (the main folder or a worktree). */
export const ROOT = resolve(import.meta.dirname, "../../..");

/**
 * The root of the main checkout. A worktree's `.git` is a file naming
 * `<main>/.git/worktrees/<name>`; in the main checkout `.git` is a folder.
 */
export const MAIN = mainRoot(ROOT);

export function mainRoot(root: string): string {
  const dotGit = join(root, ".git");
  if (!existsSync(dotGit) || statSync(dotGit).isDirectory()) return root;
  const line = readFileSync(dotGit, "utf8").match(/^gitdir:\s*(.+?)\s*$/m);
  if (!line) return root;
  const gitDir = isAbsolute(line[1]) ? line[1] : resolve(root, line[1]);
  // <main>/.git/worktrees/<name> -> <main>
  return dirname(dirname(dirname(gitDir)));
}

/**
 * A path under local/ (for example "states/dune/mission1-start.state"). A file: this checkout's
 * copy if it has one, otherwise the main checkout's. A folder: the main checkout's if it has one,
 * since that is where the saved states live. Neither may exist; callers check.
 */
export function localPath(relative: string, roots: { root: string; main: string } = { root: ROOT, main: MAIN }): string {
  const own = join(roots.root, "local", relative);
  if (roots.main === roots.root) return own;
  const main = join(roots.main, "local", relative);
  if (existsSync(own) && statSync(own).isFile()) return own;
  if (existsSync(main)) return main;
  return own;
}
