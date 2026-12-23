// Sentence case for capitals-only game text (sentencecase.ts), on invented sentences only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { includesAnyCase, paragraphs, sentenceCase, titleCase } from "../sentencecase.ts";

const NAMES = ["ZORA", "Velta Prime", "QUILLON", "Harbor", "Nexa"];
const cases: [string, string, string][] = [
  ["one sentence", "THE SHIP IS READY.", "The ship is ready."],
  ["full stop starts the next", "WE LANDED. THE AIR IS THIN.", "We landed. The air is thin."],
  ["exclamation", "WATCH OUT! IT MOVES.", "Watch out! It moves."],
  ["question", "WHERE ARE YOU? WE WAIT.", "Where are you? We wait."],
  ["I alone", "YESTERDAY I SAW IT.", "Yesterday I saw it."],
  ["I'm and I'll", "I'M HERE AND I'LL STAY.", "I'm here and I'll stay."],
  ["a name inside a sentence", "ASK ZORA ABOUT IT.", "Ask Zora about it."],
  ["a name of two words in the given form", "WE FLEW TO VELTA PRIME AT DAWN.", "We flew to Velta Prime at dawn."],
  ["a possessive name", "QUILLON'S CREW IS TIRED.", "Quillon's crew is tired."],
  ["a name at the start", "NEXA SENDS WORD.", "Nexa sends word."],
  ["coordinates", "GO TO 123,45 AND WAIT.", "Go to 123,45 and wait."],
  ["a decimal is not a sentence end", "IT COSTS 12.5 EACH. BUY TEN.", "It costs 12.5 each. Buy ten."],
  ["words with digits stay", "FUEL 30 M3 LEFT.", "Fuel 30 M3 left."],
  ["ordinals go lower", "ON THE 3RD DAY WE LEFT.", "On the 3rd day we left."],
  ["Roman numerals stay", "THE MARK IV DRIVE FAILED.", "The mark IV drive failed."],
  ["compass letter before a number", "LAND AT N 12 E 40.", "Land at N 12 E 40."],
  ["abbreviation does not end a sentence", "ASK DR. QUILLON. HE KNOWS.", "Ask Dr. Quillon. He knows."],
  ["e.g. stays lower", "BRING TOOLS, E.G. A PROBE.", "Bring tools, e.g. a probe."],
  ["ellipsis goes on", "WAIT... THERE IS MORE.", "Wait... there is more."],
  ["quoted speech", 'HE SAID "COME IN. SIT DOWN."', 'He said "Come in. Sit down."'],
  ["after a closing quote", '"GO NOW." THEN SILENCE.', '"Go now." Then silence.'],
  ["line break after a stop", "DONE.\nNEXT TASK.", "Done.\nNext task."],
  ["a line break alone does not start a sentence", "THE LONG\nROAD.", "The long\nroad."],
  ["hyphenated words", "A WELL-KNOWN PLACE.", "A well-known place."],
  ["a name inside a hyphenated word", "THE HARBOR-SIDE DOCK.", "The Harbor-side dock."],
  ["mixed case is left alone", "Already Mixed TEXT.", "Already Mixed TEXT."],
  ["no letters", "123,45 - 67", "123,45 - 67"],
  ["empty", "", ""],
  ["no stop at the end", "STILL GOING", "Still going"],
  ["a single A is lower", "IT IS A TEST.", "It is a test."],
  ["a date at the start leaves the capital to the first word", "01-02-4620 GOOD DAY. IT IS TIME.", "01-02-4620 Good day. It is time."],
  ["a numbered list", "TASKS - 1. LOOK 2. LISTEN", "Tasks - 1. Look 2. Listen"],
  ["initials with points stay capitals", "PAID IN M.U. TODAY.", "Paid in M.U. today."],
  ["initials closed by a bracket then a stop end the sentence", "IN UNITS (M.U.). THEN GO.", "In units (M.U.). Then go."],
  ["leading spaces kept", "  HELLO THERE.", "  Hello there."],
];

for (const [what, input, want] of cases) {
  test(`sentence case: ${what}`, () => {
    assert.equal(sentenceCase(input, NAMES), want);
  });
}

test("sentence case: a name given in capitals is shown with a capital first letter, the last form given wins over capitals", () => {
  assert.equal(sentenceCase("MEET MARLO.", ["MARLO"]), "Meet Marlo.");
  assert.equal(sentenceCase("MEET MCRAE.", ["MCRAE", "McRae"]), "Meet McRae.");
});

test("sentence case: without names every word but the first of a sentence is lower case", () => {
  assert.equal(sentenceCase("ASK ZORA."), "Ask zora.");
});

test("search matches either form", () => {
  assert.ok(includesAnyCase("WE FLEW TO VELTA PRIME.", "velta"));
  assert.ok(includesAnyCase("We flew to Velta Prime.", "VELTA"));
  assert.ok(!includesAnyCase("We flew.", "zora"));
});

test("a name on its own gets a capital to each word, Roman numerals kept", () => {
  assert.equal(titleCase("STAR RIDER"), "Star Rider");
  assert.equal(titleCase("NOVA II"), "Nova II");
  assert.equal(titleCase("O'BRIEN"), "O'Brien");
});

test("numbered items each start a paragraph", () => {
  const lines = [
    "WELCOME ABOARD.  YOUR ORDERS:",
    "1. CHECK THE CARGO",
    "HOLD TWICE.",
    "2. FEED THE CAT.",
    "3) LOCK THE DOOR",
    "BEHIND YOU.",
  ];
  assert.deepEqual(paragraphs(lines), [
    "WELCOME ABOARD.  YOUR ORDERS:",
    "1. CHECK THE CARGO HOLD TWICE.",
    "2. FEED THE CAT.",
    "3) LOCK THE DOOR BEHIND YOU.",
  ]);
});

test("no list, one paragraph, as before", () => {
  assert.deepEqual(paragraphs(["THE PRICE IS", "12.5 UNITS TODAY."]), ["THE PRICE IS 12.5 UNITS TODAY."]);
  assert.deepEqual(paragraphs(["01-01-4620  HELLO", "1. ONLY ONE ITEM."]), ["01-01-4620  HELLO 1. ONLY ONE ITEM."]);
  assert.deepEqual(paragraphs(["WE COUNTED", "3. THEN WE LEFT.", "IT WAS LATE."]), ["WE COUNTED 3. THEN WE LEFT. IT WAS LATE."]);
  assert.deepEqual(paragraphs([]), [""]);
});

test("a list that opens the message", () => {
  assert.deepEqual(paragraphs(["1. FIRST THING.", "2. SECOND THING."]), ["1. FIRST THING.", "2. SECOND THING."]);
});

test("a possessive keeps a small s, and names with hyphens or points are matched whole", () => {
  assert.equal(titleCase("KIRK'S PRIDE"), "Kirk's Pride");
  assert.equal(titleCase("O'BRIEN"), "O'Brien");
  assert.equal(titleCase("U.S.S. KIRK"), "U.S.S. Kirk");
  assert.equal(titleCase("DON'T PANIC"), "Don't Panic");
  assert.equal(titleCase("I'LL BE BACK"), "I'll Be Back");
  assert.equal(titleCase("D'ARCY"), "D'Arcy");
  assert.equal(titleCase("O’BRIEN’S"), "O’Brien’s");
  assert.equal(sentenceCase("WE MET THE NOVA-II CREW.", ["NOVA-II"]), "We met the Nova-II crew.");
  assert.equal(sentenceCase("THE U.S.S. KIRK IS HERE.", ["U.S.S. KIRK"]), "The U.S.S. Kirk is here.");
  assert.equal(sentenceCase("THE STAR-RIDER'S HULL HOLDS.", ["STAR-RIDER"]), "The Star-Rider's hull holds.");
});
