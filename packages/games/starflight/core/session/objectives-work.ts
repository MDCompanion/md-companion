// The working form of the objective data: plain strings, and text written out
// as the phrase itself, for editing under the gitignored local/ folder. The stored form has every
// string encoded and every phrase replaced by the span of the ROM that holds it, so the repository
// carries no story text and no game text. These two functions turn one into the other; both need
// a ROM in the library. Pure: the caller reads and writes the files.

import {
  decodeString,
  encodeString,
  normText,
  romPhrase,
  starKey,
  type Cond,
  type ObjectiveDef,
  type ObjectiveFile,
  type Span,
} from "./objectives.ts";

/** A phrase as written in the working file; `at` (hex) picks one place when the ROM has it more than once. */
export interface WorkSpan {
  text: string;
  at?: string;
  k?: number;
}
export type WorkCond =
  | { all: WorkCond[] }
  | { any: WorkCond[] }
  | { start: true }
  | { text: string; at?: string }
  | { visit: string; at?: string; k?: number }
  | { system: number }
  | { land: string; at?: string; k?: number }
  | { lead: string; at?: string; k?: number }
  | { planet: string; did: "orbited" | "scanned" | "landed" }
  | { event: string; n?: number; screen?: string; gain?: boolean }
  | { ship: Record<string, number | boolean> }
  | { crew: Record<string, number | boolean> }
  | { balance: number }
  | { done: string }
  // A star's index (system), and the game's own story state: numbers and neutral names, the same in both forms.
  | { item: number }
  | { place: number | "any"; is: "a" | "b" }
  | { flag: "f1" | "f2" | "f3" }
  | { surface: number }
  | { cargo: number };
export interface WorkObjective {
  id: string;
  group: ObjectiveDef["group"];
  title: string;
  body: string;
  unlock: WorkCond;
  complete: WorkCond | null;
  leads?: (string | WorkSpan)[];
  hints?: string[];
}
export interface WorkFile {
  format: 1;
  objectives: WorkObjective[];
}

/** Every run of printable bytes in the ROM, normalised as the companion logs text, with a map back to addresses. */
export class RomTextIndex {
  private runs: { text: string; addr: number[] }[] = [];
  constructor(rom: Uint8Array) {
    let i = 0;
    while (i < rom.length) {
      let j = i;
      while (j < rom.length && rom[j] >= 0x20 && rom[j] <= 0x7e) j++;
      if (j - i >= 8) {
        // Normalise as normText does, keeping where each kept character came from.
        let text = "",
          addr: number[] = [],
          space = true;
        for (let a = i; a < j; a++) {
          const b = rom[a],
            keep = b > 0x20 && b < 0x60;
          if (keep) {
            text += String.fromCharCode(b);
            addr.push(a);
            space = false;
          } else if (!space) {
            text += " ";
            addr.push(a);
            space = true;
          }
        }
        if (text.endsWith(" ")) {
          text = text.slice(0, -1);
          addr.pop();
        }
        this.runs.push({ text, addr });
      }
      i = j + 1;
    }
  }
  /** Every span of the ROM that reads as this phrase. */
  find(phrase: string): Span[] {
    const p = normText(phrase),
      out: Span[] = [];
    if (!p) return out;
    for (const r of this.runs) {
      for (let at = r.text.indexOf(p); at >= 0; at = r.text.indexOf(p, at + 1)) {
        const a = r.addr[at],
          b = r.addr[at + p.length - 1];
        out.push([a, b - a + 1]);
      }
    }
    return out;
  }
}

const hex = (n: number) => "0x" + n.toString(16).padStart(6, "0");

/** Working file -> stored file. Problems (phrases not in the ROM) are returned, never thrown. */
export function encodeWork(work: WorkFile, rom: Uint8Array): { file: ObjectiveFile; problems: string[]; notes: string[] } {
  const index = new RomTextIndex(rom),
    problems: string[] = [],
    notes: string[] = [];
  const toSpan = (id: string, phrase: string, at: string | undefined, k: number | undefined): Span => {
    const all = index.find(phrase);
    let s = at ? all.find((x) => x[0] === parseInt(at, 16)) : all[0];
    if (!s) {
      problems.push(`${id}: a phrase is not in the ROM${at ? ` at ${at}` : ""}`);
      s = [0, 0];
    } else if (!at && all.length > 1) notes.push(`${id}: a phrase is in the ROM ${all.length} times; the first was used`);
    return k ? [s[0], s[1], k] : [s[0], s[1]];
  };
  const cond = (id: string, c: WorkCond): Cond => {
    if ("all" in c) return { all: c.all.map((x) => cond(id, x)) };
    if ("any" in c) return { any: c.any.map((x) => cond(id, x)) };
    if ("text" in c) return { text: toSpan(id, c.text, c.at, undefined) };
    if ("visit" in c) return { visit: toSpan(id, c.visit, c.at, c.k) };
    if ("land" in c) return { land: toSpan(id, c.land, c.at, c.k) };
    if ("lead" in c) return { lead: toSpan(id, c.lead, c.at, c.k) };
    if ("planet" in c) return { planet: encodeString(c.planet), did: c.did };
    return c as Cond;
  };
  const file: ObjectiveFile = {
    format: 1,
    objectives: work.objectives.map((o) => {
      const d: ObjectiveDef = {
        id: o.id,
        group: o.group,
        title: encodeString(o.title),
        body: encodeString(o.body),
        unlock: cond(o.id, o.unlock),
        complete: o.complete ? cond(o.id, o.complete) : null,
      };
      if (o.leads?.length)
        d.leads = o.leads.map((l) => (typeof l === "string" ? toSpan(o.id, l, undefined, undefined) : toSpan(o.id, l.text, l.at, l.k)));
      if (o.hints?.length) d.hints = o.hints.map(encodeString);
      return d;
    }),
  };
  return { file, problems, notes };
}

/**
 * A working file used directly, with no ROM: each phrase gets a made-up span and is its own
 * phrase. For tests and page checks with invented objectives only; real data is never kept this way.
 * `stars` is an invented star table for system conditions (index -> coordinates); without it they
 * never hold.
 */
export function workForEngine(
  work: WorkFile,
  stars: { index: number; x: number; y: number }[] = [],
): { file: ObjectiveFile; phrases: Map<string, string> } {
  const phrases = new Map<string, string>(),
    spans = new Map<string, number>();
  for (const s of stars) phrases.set(starKey(s.index), `${s.x},${s.y}`);
  const toSpan = (phrase: string, k?: number): Span => {
    const p = normText(phrase);
    if (!spans.has(p)) spans.set(p, 0x7f000000 + spans.size * 0x1000);
    const s: Span = [spans.get(p)!, p.length];
    phrases.set(`${s[0]}:${s[1]}`, p);
    return k ? [s[0], s[1], k] : s;
  };
  const cond = (c: WorkCond): Cond => {
    if ("all" in c) return { all: c.all.map(cond) };
    if ("any" in c) return { any: c.any.map(cond) };
    if ("text" in c) return { text: toSpan(c.text) };
    if ("visit" in c) return { visit: toSpan(c.visit, c.k) };
    if ("land" in c) return { land: toSpan(c.land, c.k) };
    if ("lead" in c) return { lead: toSpan(c.lead, c.k) };
    if ("planet" in c) return { planet: encodeString(c.planet), did: c.did };
    return c as Cond;
  };
  const file: ObjectiveFile = {
    format: 1,
    objectives: work.objectives.map((o) => ({
      id: o.id,
      group: o.group,
      title: encodeString(o.title),
      body: encodeString(o.body),
      unlock: cond(o.unlock),
      complete: o.complete ? cond(o.complete) : null,
      ...(o.leads?.length ? { leads: o.leads.map((l) => (typeof l === "string" ? toSpan(l) : toSpan(l.text, l.k))) } : {}),
      ...(o.hints?.length ? { hints: o.hints.map(encodeString) } : {}),
    })),
  };
  return { file, phrases };
}

/** Stored file -> working file, every phrase read back from the ROM and pinned to its address. */
export function decodeStored(file: ObjectiveFile, rom: Uint8Array): WorkFile {
  const phrase = (s: Span) => romPhrase(rom, s) ?? "";
  const ws = (s: Span) => ({ at: hex(s[0]), ...(s[2] ? { k: s[2] } : {}) });
  const cond = (c: Cond): WorkCond => {
    if ("all" in c) return { all: c.all.map(cond) };
    if ("any" in c) return { any: c.any.map(cond) };
    if ("text" in c) return { text: phrase(c.text), at: hex(c.text[0]) };
    if ("visit" in c) return { visit: phrase(c.visit), ...ws(c.visit) };
    if ("land" in c) return { land: phrase(c.land), ...ws(c.land) };
    if ("lead" in c) return { lead: phrase(c.lead), ...ws(c.lead) };
    if ("planet" in c) return { planet: decodeString(c.planet), did: c.did };
    return c as WorkCond;
  };
  return {
    format: 1,
    objectives: file.objectives.map((d) => {
      const o: WorkObjective = {
        id: d.id,
        group: d.group,
        title: decodeString(d.title),
        body: decodeString(d.body),
        unlock: cond(d.unlock),
        complete: d.complete ? cond(d.complete) : null,
      };
      if (d.leads?.length) o.leads = d.leads.map((s) => ({ text: phrase(s), ...ws(s) }));
      if (d.hints?.length) o.hints = d.hints.map(decodeString);
      return o;
    }),
  };
}
