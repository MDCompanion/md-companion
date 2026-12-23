// The log panel's pure parts, on invented lines (no game text, no DOM).

import { test } from "node:test";
import assert from "node:assert/strict";
import type { JournalLine } from "../panels.ts";
import { filterLines, highlight, matcher, panel, turnsOf } from "../companion/panels/journal.ts";

let seq = 0;
const line = (text: string, o: Partial<JournalLine> = {}): JournalLine => ({
  seq: ++seq,
  at: null,
  frame: 0,
  map: 1,
  battle: null,
  kind: "dialogue",
  speaker: null,
  text,
  ...o,
});

test("battle messages show only when asked for", () => {
  const lines = [line("Aaa."), line("Bbb.", { kind: "battle" }), line("Ccc.", { kind: "system" })];
  const texts = (battle: boolean) => filterLines(lines, battle, null).map((l) => l.text);
  assert.deepEqual(texts(false), ["Aaa.", "Ccc."]);
  assert.deepEqual(texts(true), ["Aaa.", "Bbb.", "Ccc."]);
});

test("search: case-insensitive, literal, across line breaks", () => {
  const lines = [line("Aaa bbb."), line("AAA\nBBB ccc."), line("Ccc (ddd)."), line("")];
  const found = (q: string) => filterLines(lines, true, matcher(q)).map((l) => lines.indexOf(l));
  assert.equal(matcher("   "), null);
  assert.deepEqual(found("aaa b"), [0, 1]);
  assert.deepEqual(found("(ddd)"), [2]);
  assert.deepEqual(found(".*"), []);
  assert.deepEqual(filterLines(undefined as unknown as JournalLine[], true, null), []);
});

test("highlight: escapes the text, marks every match, and runs lines on", () => {
  assert.equal(highlight("Aaa <b>bbb</b> & ccc", null), "Aaa &lt;b&gt;bbb&lt;/b&gt; &amp; ccc");
  assert.equal(highlight("Aaa bbb aaa", matcher("AAA")), "<mark>Aaa</mark> bbb <mark>aaa</mark>");
  assert.equal(highlight("Aaa\nbbb", matcher("a b")), "Aa<mark>a b</mark>bb");
  assert.equal(highlight("x <b> y", matcher("<b>")), "x <mark>&lt;b&gt;</mark> y");
  assert.equal(highlight(undefined, matcher("a")), "");
});

test("turns to speak: one for lines in a row by the same speaker, a heading where the place or battle changes", () => {
  const lines = [
    line("Aaa.", { speaker: 4 }),
    line("Bbb.", { speaker: 4 }),
    line("Ccc.", { speaker: 5 }),
    line("Ddd.", { speaker: 5, map: 2 }),
    line("Eee.", { speaker: 5, map: 2, battle: 7 }),
  ];
  assert.deepEqual(
    turnsOf(lines).map((t) => [t.heading, t.speaker, t.lines.length]),
    [
      [true, 4, 2],
      [false, 5, 1],
      [true, 5, 1],
      [true, 5, 1],
    ],
  );
  assert.equal(panel.id, "journal");
});
