// Builds the player with no server: a folder of plain files that any web view can show, with no
// Node on the device. Node only; uses nothing but Node itself.
//
//   node packages/standalone/cli/build.ts [--out dist/standalone] [--handheld]
//
// It starts from packages/standalone/boot.ts and follows every relative import, as the server
// does when it hands out the page's scripts (packages/player/routes.ts): each file keeps its path
// in the repository, its types removed by Node. Unlike the server, each file is renamed .js and
// the imports are changed to match, because an Android web view (and many other file servers)
// say what a file is by its name, and a ".ts" file is not taken as a script.
//
// --handheld  the page starts with a handheld's settings where the player has chosen none
//             (packages/standalone/library.ts, HANDHELD_DEFAULTS). Without it the player's own
//             defaults apply, as on the PC.
//
// No ROM, save or other game data is ever put in the folder: only the page and its scripts.

import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, relative, resolve, sep } from "node:path";

const ROOT = resolve(import.meta.dirname, "../../..");
const ENTRY = "packages/standalone/boot.ts";

/** Every import specifier in a script: `from "x"`, `import "x"`, `import("x")`. */
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])([^"'\n]+)\2/g;

export interface BuildResult {
  /** The files written, relative to the output folder, with forward slashes. */
  files: string[];
}

const slash = (p: string) => p.split(sep).join("/");

/** The page's scripts as plain JavaScript and the page itself, into `out` (emptied first). */
export function build(out: string, options: { handheld?: boolean } = {}): BuildResult {
  const target = resolve(out);
  if (target === ROOT || ROOT.startsWith(target + sep)) throw new Error("refusing to build over the repository");
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  const files: string[] = [];
  const seen = new Set<string>();
  const queue = [resolve(ROOT, ENTRY)];
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const name = slash(relative(ROOT, file));
    if (!name.startsWith("packages/") || /\/(test|cli)\//.test(name)) throw new Error(`not a page script: ${name}`);
    const js = stripTypeScriptTypes(readFileSync(file, "utf8")).replace(SPECIFIER, (all, lead: string, quote: string, spec: string) => {
      if (spec.startsWith("node:")) throw new Error(`${name} imports ${spec}: the page cannot run Node`);
      if (!spec.startsWith("./") && !spec.startsWith("../")) return all; // in a comment or a string: left as it is
      if (!spec.endsWith(".ts")) throw new Error(`${name} imports ${spec}: every page import names its .ts file`);
      const dep = resolve(dirname(file), spec);
      if (!existsSync(dep)) return all; // a path quoted in a comment
      queue.push(dep);
      return `${lead}${quote}${spec.slice(0, -3)}.js${quote}`;
    });
    const outName = name.slice(0, -3) + ".js";
    mkdirSync(dirname(resolve(target, outName)), { recursive: true });
    writeFileSync(resolve(target, outName), js);
    files.push(outName);
  }
  let page = readFileSync(resolve(ROOT, "packages/standalone/index.html"), "utf8").replace(
    `src="/${ENTRY}"`,
    `src="/${ENTRY.slice(0, -3)}.js"`,
  );
  if (options.handheld) page = page.replace('<html lang="en">', '<html lang="en" data-defaults="handheld">');
  writeFileSync(resolve(target, "index.html"), page);
  files.push("index.html");
  // The licence and the third-party notices go with every build, so the PC and Android apps carry them.
  // The licence is at the top of the source or, failing that, with the release tools.
  const licence = ["LICENSE", "tools/release/LICENSE.gpl-3.0.txt"].map((p) => resolve(ROOT, p)).find((p) => existsSync(p));
  if (!licence) throw new Error("no licence text to put beside the page");
  copyFileSync(licence, resolve(target, "LICENSE.txt"));
  copyFileSync(resolve(ROOT, "docs/THIRD_PARTY.md"), resolve(target, "THIRD_PARTY.md"));
  files.push("LICENSE.txt", "THIRD_PARTY.md");
  return { files: files.sort() };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--out");
  const out = resolve(process.cwd(), at >= 0 ? args[at + 1] : resolve(ROOT, "dist/standalone"));
  const result = build(out, { handheld: args.includes("--handheld") });
  console.log(`${result.files.length} files in ${out}${args.includes("--handheld") ? " (handheld settings)" : ""}`);
}
