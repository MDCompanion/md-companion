// Checks the cartridge's name tables (names.ts) against what the game itself does and shows, in
// three independent ways, and prints indexes and counts only (never a name).
//
// 1. The game's own reads. The three button scripts are replayed with every read of the
//    68000 watched. Whenever the game draws a name (a menu, the status screen, a battle
//    message, the small window over a unit) it reads that entry's letters from the table. Every
//    entry whose letters were read is compared with the player's records at that moment
//    (classes of members, items held, spells learned, enemy types on the field). A wrong table,
//    or entry n not being index n, shows up as letters read from entries nobody holds.
// 2. Text. The battle and system messages insert spell and enemy names into their lines as the
//    game types them; each held spell and fought enemy type is looked for in the lines captured.
// 3. The ally table against the names in work RAM of members who have joined.
//
//   node packages/games/shining-force-2/tools/names.ts

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { InputScript } from "../../../machine/src/script.ts";
import { decodeState } from "../decode.ts";
import { NAME_KINDS, findNameTables, readName } from "../names.ts";
import type { NameKind } from "../names.ts";
import { findTextHooks, symbolLetters, symbolsToText, TextCapture } from "../text.ts";
import { ROOT, Session, loadRom } from "./harness.ts";

const rom = loadRom();
const tables = findNameTables(rom);
if (!tables) {
  console.log("name tables not found in this ROM");
  process.exit(1);
}
for (const k of NAME_KINDS) console.log(`${k}: ${tables[k].entries.length} entries at $${tables[k].at.toString(16)}`);
const name = (k: NameKind, i: number) => readName(rom, tables[k], i) ?? "";

/** ROM address of a letter -> [table, entry], for every letter of every entry. */
const letterOf = new Map<number, [NameKind, number]>();
for (const k of NAME_KINDS)
  tables[k].entries.forEach((at, i) => {
    for (let b = 1; b <= rom[at]; b++) letterOf.set(at + b, [k, i]);
  });

const results = new Map<string, { checked: number; found: number }>();
const tally = (what: string, ok: boolean, n = 1) => {
  const r = results.get(what) ?? { checked: 0, found: 0 };
  r.checked += n;
  if (ok) r.found += n;
  results.set(what, r);
};

const hooks = findTextHooks(rom);
const letters = hooks ? symbolLetters(rom, hooks) : [];
for (const scriptName of ["opening", "lost", "retreat"]) {
  const script = JSON.parse(
    readFileSync(resolve(ROOT, `packages/games/shining-force-2/scripts/${scriptName}.script.json`), "utf8"),
  ) as InputScript;
  const s = new Session(rom, false);
  const m = s.machine;
  // Every read the processor makes goes through its bus (the machine); watch the table letters.
  const cpu = m.cpu as unknown as { bus: unknown };
  const reads = new Set<string>();
  cpu.bus = new Proxy(m, {
    get(target, prop) {
      if (prop === "read8" || prop === "read16") {
        return (a: number) => {
          const hit = letterOf.get(a) ?? (prop === "read16" ? letterOf.get(a + 1) : undefined);
          if (hit) reads.add(`${hit[0]}:${hit[1]}`);
          return prop === "read8" ? target.read8(a) : target.read16(a);
        };
      }
      const v = Reflect.get(target, prop, target);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
  const lines: string[] = [];
  new TextCapture(m, (line) => lines.push(symbolsToText(line.symbols, letters)));
  const spells = new Set<number>();
  const enemies = new Set<number>();
  const allies = new Map<number, string>();
  // What the records hold now, per kind, and the entries read since the last look.
  let held: Record<NameKind, Set<number>> | null = null;
  const readHeld = { yes: 0, no: 0 };
  const readHeldEntries = new Set<string>();
  const readNotHeld = new Map<string, number>();
  s.afterFrame = () => {
    const st = decodeState(m.ram);
    const now: Record<NameKind, Set<number>> = { item: new Set(), class: new Set(), spell: new Set(), ally: new Set(), enemy: new Set() };
    for (const p of st.party) {
      now.class.add(p.class);
      now.ally.add(p.index);
      for (const it of p.items) now.item.add(it.index);
      for (const sp of p.spells) {
        now.spell.add(sp.index);
        spells.add(sp.index);
      }
      if (p.index > 0) allies.set(p.index, p.name);
    }
    if (st.battle)
      for (const u of st.battle.units)
        if (u.side === "enemy") {
          now.enemy.add(u.kind);
          enemies.add(u.kind);
        }
    for (const r of reads) {
      const [k, i] = r.split(":");
      // Held now or a moment ago (the frame a used item disappears, its name is still being printed).
      const ok = now[k as NameKind].has(Number(i)) || (held !== null && held[k as NameKind].has(Number(i)));
      if (ok) {
        readHeld.yes++;
        readHeldEntries.add(r.replace(":", " "));
      } else readNotHeld.set(r, (readNotHeld.get(r) ?? 0) + 1);
    }
    reads.clear();
    held = now;
  };
  s.play(script);
  console.log(
    `${scriptName}: frames with letters read from a held entry: ${readHeld.yes}; entries read that nobody held: ${[...readNotHeld.keys()].map((r) => r.replace(":", " ")).join(", ") || "none"}`,
  );
  console.log(`  held entries whose letters the game read: ${[...readHeldEntries].sort().join(", ")}`);
  for (const sp of spells)
    tally(
      "spell held, its name in a captured line",
      lines.some((l) => l.includes(name("spell", sp))),
    );
  for (const e of enemies)
    tally(
      "enemy type fought, its name in a captured line",
      lines.some((l) => l.includes(name("enemy", e))),
    );
  for (const [i, n] of allies) tally("ally table entry equals the name in work RAM", name("ally", i) === n);
}

for (const [what, r] of results) console.log(`${what}: ${r.found} of ${r.checked}`);
