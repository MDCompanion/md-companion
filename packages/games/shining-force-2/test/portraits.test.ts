// Speaker names from portrait indexes (portraits.ts), with invented member names.

import { test } from "node:test";
import assert from "node:assert/strict";
import { portraitMember, speakerName } from "../portraits.ts";

const view = (roster: { index: number; name: string }[], ally: Record<number, string> = {}, speaker: Record<number, string> = {}) =>
  ({ labels: { map: {}, speaker }, roster, names: { ally } }) as unknown as Parameters<typeof speakerName>[0];

test("members' portraits, plain and promoted, give the member", () => {
  assert.equal(portraitMember(0), 0);
  assert.equal(portraitMember(29), 29);
  assert.equal(portraitMember(48), 7);
  assert.equal(portraitMember(30), null);
  assert.equal(portraitMember(33), null);
});

test("a speaker's name: own label, member, name table, person, then Portrait n", () => {
  const v = view([{ index: 7, name: "Ann" }], { 3: "Bob" }, { 34: "Mine" });
  assert.equal(speakerName(v, 48), "Ann");
  assert.equal(speakerName(v, 3), "Bob");
  assert.equal(speakerName(v, 33), "Merchant");
  assert.equal(speakerName(v, 34), "Mine");
  assert.equal(speakerName(v, 35), "Portrait 35");
  assert.equal(speakerName(v, 5), "Portrait 5");
  assert.equal(speakerName(v, null), "");
});
