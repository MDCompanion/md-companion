// The Hunters' Guild's jobs (quests.ts) and the story's steps behind the goal (goals.ts): first from a
// made-up cartridge table and story flags, then the cartridge's own table when there is one.
import assert from "node:assert/strict";
import test from "node:test";
import { goalsBefore, GOALS, STORY_FLAGS } from "../goals.ts";
import { journalOf, questsOf } from "../quests.ts";
import { questsHtml, hasQuests } from "../companion/questspanel.ts";
import type { PS4More } from "../screen.ts";
import type { PanelViews } from "../panels.ts";
import { BAG } from "../sheets.ts";
import { loadRom } from "../tools/sweep.ts";

const JOBS = 0x71d74;
/** The table's flags as the public disassembly lists them: taken, done, paid, three texts, opens, closes. */
const TABLE = [
  [0x19, 0x1b, 0x1d, 0x14, 0x16, 0x18, 0x08, 0xd9],
  [0x1e, 0x24, 0x25, 0x1a, 0x1c, 0x1e, 0x44, 0xeb],
  [0x26, 0x2a, 0x2b, 0x1f, 0x21, 0x23, 0x65, 0xeb],
  [0x2c, 0x2f, 0x3d, 0x24, 0x26, 0x27, 0x65, 0xeb],
  [0x78, 0x7d, 0x7e, 0x28, 0x2a, 0x2c, 0xc0, 0xeb],
  [0xa8, 0xab, 0xac, 0x2d, 0x2f, 0x30, 0xc0, 0xeb],
  [0xad, 0xaf, 0xb0, 0x31, 0x33, 0x34, 0xc0, 0xeb],
  [0xb1, 0xb6, 0xb8, 0x35, 0x37, 0x39, 0xc0, 0xd9],
];
const REWARDS = [5, 2, 3, 5, 50, 10, 0, 80];
const cart = new Uint8Array(0x72000);
cart.set(TABLE.flat(), JOBS);
cart.set(REWARDS, 0x71db4);
const set = (ram: Uint8Array, ...flags: number[]) => {
  for (const n of flags) ram[STORY_FLAGS + (n >> 3)]! |= 0x80 >> (n & 7);
};

test("the journal shows only accepted work and its status, never a later save's hints or rewards", () => {
  const early = new Uint8Array(0x10000);
  set(early, 0x08, 0x44);
  const render = (ram: Uint8Array) => {
    const more = { journal: journalOf(cart, ram), quests: [], before: [] } as unknown as PS4More;
    assert.equal(hasQuests({ more } as PanelViews), !!more.journal?.length);
    return questsHtml(more, { width: 1280, height: 960, mm: 8 });
  };
  assert.equal(render(early), "");
  const later = early.slice();
  set(later, 0x1e, 0x1f);
  const html = render(later);
  assert.match(html, /Tinkerbell.*In progress/);
  assert.doesNotMatch(html, /Ranch Owner|Shortcake|meseta|Guild|Opens|missing|\?/i);
  set(later, 0x24, 0x19, 0xd9);
  assert.match(render(later), /Ready to report/);
  assert.doesNotMatch(render(later), /Ranch Owner/);
  set(later, 0x25);
  assert.match(render(later), /Finished/);
  assert.equal(render(early), "");
});

test("a job opens, is taken, moves on step by step, and is paid", () => {
  const ram = new Uint8Array(0x10000);
  const dog = () => questsOf(cart, ram)[1]!;
  assert.deepEqual([dog().state, dog().reward], ["later", 2000]);
  set(ram, 0x44);
  assert.equal(dog().state, "open");
  set(ram, 0x1e);
  assert.match(dog().next, /Rocky's owner/);
  set(ram, 0x1f);
  assert.match(dog().next, /Buy a Shortcake/);
  // With the cake in the bag the next thing is to find the dog.
  ram[BAG + 3] = 0x91;
  assert.match(dog().next, /Find Rocky/);
  set(ram, 0x24);
  assert.deepEqual([dog().state, dog().next], ["taken", "Go back to the Hunters' Guild in Aiedo to finish the job."]);
  set(ram, 0x25);
  assert.equal(dog().state, "paid");
});

test("a job the story has closed is no longer offered, unless it was done", () => {
  const ram = new Uint8Array(0x10000);
  set(ram, 0x08, 0xd9);
  assert.equal(questsOf(cart, ram)[0]!.state, "gone");
  set(ram, 0x19, 0x1b, 0x1d);
  assert.equal(questsOf(cart, ram)[0]!.state, "paid");
});

test("the steps behind the goal are the story's, the latest first", () => {
  assert.deepEqual(goalsBefore(0), []);
  assert.deepEqual(goalsBefore(5), [GOALS[4], GOALS[3]]);
  // Each ending's entry follows the shared one, not another ending's; the Anger Tower's is out of order.
  for (let n = 45; n < 50; n++) assert.deepEqual(goalsBefore(n), [GOALS[44], GOALS[43]]);
  assert.deepEqual(goalsBefore(50), []);
});

const rom = loadRom();
test("the cartridge's own table is the one these jobs were written for", { skip: !rom }, () => {
  assert.deepEqual(Array.from(rom!.subarray(JOBS, JOBS + 64)), TABLE.flat());
  assert.deepEqual(Array.from(rom!.subarray(0x71db4, 0x71dbc)), REWARDS);
});
