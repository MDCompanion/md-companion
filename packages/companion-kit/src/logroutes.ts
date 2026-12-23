// The playthrough log by URL, so that a
// companion running in the page asks for its log the way the page asks for its saves: on the PC
// the player's server answers from files (packages/player/routes.ts), with no server the page's
// stand-in answers from IndexedDB (packages/standalone/routes.ts). This file is what both share.
//
//   GET  /companion/playthroughs                 every playthrough kept, oldest first (JSON)
//   GET  /companion/log?p=<key>                  its lines, as written (JSON lines), or 404
//   POST /companion/log?p=<key>[&label=<name>][&tagged=1]
//        body: JSON lines, each an object with a `type` and a whole `seq`; appended as they are,
//        with `t` (the real time, ms since 1970) added to a line that has none. The first post to a
//        key makes its description (label, tagged, createdAt). Answers {"added": n}.
//
// The lines are the companion's own (it numbers them and logs a seen line once); the routes only
// keep them, append-only, and never rewrite or delete one. On disk: <folder>/<key>/events.jsonl
// and campaign.json (store.ts's layout). In IndexedDB: the companion kit's page log layout
// (pagelog.ts: log/<key>/meta and log/<key>/events/<nnnnnn> of CHUNK lines), so a log a page
// companion kept with PageShelf and one kept through these routes are the same keys.

import { CHUNK, chunkKey, safeName } from "./pagelog.ts";
import type { PanelStore } from "./pagepanels.ts";
import type { CampaignMeta } from "./store.ts";

/** The largest body one post may carry. */
export const LOG_BODY_MAX = 256 << 10;

export function isLogRoute(path: string): boolean {
  return path === "/companion/log" || path === "/companion/playthroughs";
}

/** Which playthrough a request names, and how a new one is described. */
export function logTarget(query: URLSearchParams): { key: string; label: string; tagged: boolean } | { error: string } {
  const key = query.get("p") ?? "";
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this removes or rejects
  if (!key || key.length > 120 || /[\u0000-\u001f]/.test(key)) return { error: "bad playthrough" };
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this removes or rejects
  const label = (query.get("label") ?? key).replace(/[\u0000-\u001f]+/g, " ").slice(0, 120);
  return { key, label, tagged: query.get("tagged") === "1" };
}

/** The body's lines, checked, with `t` added where missing; or why it was refused (nothing is then kept). */
export function checkLines(body: Uint8Array, now: number): { lines: string[] } | { error: string } {
  const out: string[] = [];
  for (const raw of new TextDecoder().decode(body).split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (!line.trim()) continue;
    let v: unknown;
    try {
      v = JSON.parse(line);
    } catch {
      return { error: "a line is not JSON" };
    }
    if (!v || typeof v !== "object" || Array.isArray(v)) return { error: "a line is not an object" };
    const o = v as Record<string, unknown>;
    if (typeof o.type !== "string" || !Number.isInteger(o.seq)) return { error: "a line has no type or seq" };
    out.push(typeof o.t === "number" ? line : JSON.stringify({ ...o, t: now }));
  }
  if (!out.length) return { error: "no lines" };
  return { lines: out };
}

export function newMeta(target: { key: string; label: string; tagged: boolean }, now: number): CampaignMeta {
  return { key: target.key, label: target.label, tagged: target.tagged, createdAt: new Date(now).toISOString() };
}

/** What the playthrough list shows of a description (a page log's own `writtenAt` is left out). */
export function listed(m: CampaignMeta): CampaignMeta {
  return { key: m.key, label: m.label, tagged: m.tagged, createdAt: m.createdAt };
}

/** The complete lines of a log's text: a torn last line (a write cut short) is left out, never repaired. */
export function wholeLines(text: string): string {
  const end = text.lastIndexOf("\n");
  return end < 0 ? "" : text.slice(0, end + 1);
}

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const dirOf = (key: string) => `log/${safeName(key)}`;

export async function chunkedList(store: PanelStore): Promise<CampaignMeta[]> {
  const out: CampaignMeta[] = [];
  for (const key of await store.keys("log/")) {
    if (!/^log\/[^/]+\/meta$/.test(key)) continue;
    try {
      out.push(listed(JSON.parse(dec((await store.get(key))!)) as CampaignMeta));
    } catch {
      // unreadable: left out, never deleted
    }
  }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** A log's lines from its chunks, or null when there is no such playthrough. */
export async function chunkedRead(store: PanelStore, key: string): Promise<string | null> {
  const dir = dirOf(key);
  if (!(await store.get(`${dir}/meta`))) return null;
  let text = "";
  for (const k of await store.keys(`${dir}/events/`)) {
    if (!/\/events\/\d{6}$/.test(k)) continue;
    const bytes = await store.get(k);
    if (bytes) text += wholeLines(dec(bytes));
  }
  return text;
}

/** Appends lines: fills the last chunk to CHUNK lines, then new chunks; only the last chunk is written again. */
export async function chunkedAppend(
  store: PanelStore,
  target: { key: string; label: string; tagged: boolean },
  lines: string[],
  now: number,
): Promise<void> {
  const dir = dirOf(target.key);
  if (!(await store.get(`${dir}/meta`))) await store.set(`${dir}/meta`, enc(JSON.stringify(newMeta(target, now))));
  const chunks = (await store.keys(`${dir}/events/`)).filter((k) => /\/events\/\d{6}$/.test(k));
  let n = chunks.length ? Number(chunks[chunks.length - 1].slice(-6)) : 0;
  let text = chunks.length ? wholeLines(dec((await store.get(chunkKey(dir, n))) ?? new Uint8Array(0))) : "";
  let count = text ? text.split("\n").length - 1 : 0;
  let at = 0;
  while (at < lines.length) {
    if (count >= CHUNK) {
      n++;
      text = "";
      count = 0;
    }
    const take = lines.slice(at, at + (CHUNK - count));
    text += take.join("\n") + "\n";
    count += take.length;
    at += take.length;
    await store.set(chunkKey(dir, n), enc(text));
  }
}
