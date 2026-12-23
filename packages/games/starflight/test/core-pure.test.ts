// Starflight's companion core stays pure. Nothing in core/, and nothing it imports by a relative path
// (followed to the end), may import a `node:` module or a bare package, so that the same files run in
// the browser page.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const CORE = resolve(import.meta.dirname, "../core");

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (name.endsWith(".ts")) out.push(path);
  }
  return out;
}

/** Every module specifier in a file: static imports and re-exports, and dynamic imports. */
function specifiers(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s*["']([^"']+)["']/g)) out.push(m[1]);
  for (const m of source.matchAll(/(?:^|\n)\s*import\s*["']([^"']+)["']/g)) out.push(m[1]);
  for (const m of source.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)) out.push(m[1]);
  return out;
}

test("nothing in the core imports node: or a package, directly or through what it imports", () => {
  const start = files(CORE);
  assert.ok(start.length >= 15, `${start.length} files in core/`);
  const seen = new Set<string>();
  const todo = [...start];
  const bad: string[] = [];
  while (todo.length) {
    const file = todo.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of specifiers(readFileSync(file, "utf8"))) {
      if (spec.startsWith("./") || spec.startsWith("../")) {
        const target = resolve(dirname(file), spec);
        assert.ok(existsSync(target), `${relative(CORE, file)} imports ${spec}, which does not exist`);
        todo.push(target);
      } else bad.push(`${relative(CORE, file)}: ${spec}`);
    }
  }
  assert.deepEqual(bad, []);
  // The companion kit's portability seam is the one file reached outside core/.
  assert.ok([...seen].some((f) => f.endsWith(join("companion-kit", "src", "memory", "source.ts"))));
});

test("the goals data is plain JSON beside the code, read by whoever loads it (no file access in the core)", () => {
  const data = JSON.parse(readFileSync(join(CORE, "data/objectives.json"), "utf8"));
  assert.ok(Array.isArray(data.objectives) && data.objectives.length > 0);
});

test("the session in the page (step 7) is pure too: session.ts, pagecompanion.ts, actions.ts and all they import", () => {
  // Type-only imports are removed with the types before the page runs a file (the kit's pagelog.ts
  // takes its types from the Node store this way), so only the others are followed.
  const runtime = (source: string) => specifiers(source.replace(/(?:^|\n)\s*import\s+type\b[^;]*;/g, "\n"));
  const seen = new Set<string>();
  const todo = ["session.ts", "pagecompanion.ts", "actions.ts"].map((n) => resolve(CORE, "..", n));
  const bad: string[] = [];
  while (todo.length) {
    const file = todo.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of runtime(readFileSync(file, "utf8"))) {
      if (spec.startsWith("./") || spec.startsWith("../")) todo.push(resolve(dirname(file), spec));
      else bad.push(`${relative(CORE, file)}: ${spec}`);
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(seen.size > 20, `${seen.size} files`);
});
