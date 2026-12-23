// Shadowrun goals checklist (shared/goals.ts, goals.ts, companion/goalsdraw.ts):
// invented RAM images covering every condition type, manual ticks/hints/persistence,
// and (when the ROM and saved states exist) live opening-route progression by buttons only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { localPath } from "../../shared/localdata.ts";
import { newActiveGoals, validateGoals } from "../../shared/goals.ts";
import { AREA } from "../map.ts";
import { CONTACTS } from "../notebook.ts";
import { AreaTracker, NAME, NUYEN, RECORD, RECORD_BYTES, RECORD_FLAGS, RECORD_IN_USE, panelViews } from "../panels.ts";
import {
  GROUP_ITEMS,
  GoalTracker,
  JOHNSONS,
  NO_GOALS,
  PASSCODES,
  PLAYER_FLAGS,
  RUNNER_ATTITUDES,
  SHADOWRUN_GOALS,
  STORY_FLAGS,
  TIPS_0,
  TIPS_1,
  TIPS_2,
  parseGoalAction,
} from "../goals.ts";
import { goalStatusLabel, goalSummaryLine, goalsEnabled, setGoalsEnabled } from "../companion/goalsdraw.ts";
import { Follower } from "../bot/follow.ts";
import { enterJumpHouse, takeDelivery } from "../bot/route.ts";
import { shadowrunRom, startAt, stateFile } from "../bot/run.ts";

function put16(buf: Uint8Array, at: number, v: number): void {
  buf[at] = (v >> 8) & 0xff;
  buf[at + 1] = v & 0xff;
}

function put32(buf: Uint8Array, at: number, v: number): void {
  buf[at] = (v >>> 24) & 0xff;
  buf[at + 1] = (v >>> 16) & 0xff;
  buf[at + 2] = (v >>> 8) & 0xff;
  buf[at + 3] = v & 0xff;
}

function setBit32(buf: Uint8Array, at: number, bit: number): void {
  const cur = ((buf[at] << 24) | (buf[at + 1] << 16) | (buf[at + 2] << 8) | buf[at + 3]) >>> 0;
  put32(buf, at, (cur | (1 << bit)) >>> 0);
}

function makeRam(area = 2): Uint8Array {
  const ram = new Uint8Array(0x10000);
  ram.set(
    [..."JOSHUA    "].map((c) => c.charCodeAt(0)),
    RECORD + NAME,
  );
  put16(ram, AREA, area);
  put32(ram, TIPS_0, 1);
  return ram;
}

test("goal definitions are well formed with unique IDs and no dependency cycles", () => {
  assert.deepEqual(validateGoals(SHADOWRUN_GOALS), []);
  assert.ok(SHADOWRUN_GOALS.length >= 20);
  assert.ok(
    SHADOWRUN_GOALS.some((g) => g.complete === null),
    "at least one manual goal",
  );
  assert.ok(
    SHADOWRUN_GOALS.some((g) => g.complete !== null),
    "at least one auto-tracked goal",
  );
});

test("invented RAM: opening goals unlock and tick in sequence, and newActiveGoals flags transitions", () => {
  const tracker = new GoalTracker();
  assert.deepEqual(tracker.view(new Uint8Array(0x10000)), NO_GOALS);

  const ram = makeRam(2);
  let v = tracker.view(ram);
  assert.equal(v.on, true);
  assert.deepEqual(
    v.goals.map((g) => [g.id, g.state]),
    [
      ["start-01", "active"],
      ["side-01", "active"],
    ],
  );
  assert.equal(v.current?.id, "start-01");
  // First snapshot never fires a quiet "new goal" note.
  assert.deepEqual(newActiveGoals(null, v.goals), []);
  let seen = new Set(v.goals.map((g) => g.id));

  // Meet Mr. Gunderson ($FFFC27 bit 0).
  ram[JOHNSONS] |= 1 << 0;
  v = tracker.view(ram);
  assert.equal(v.goals.find((g) => g.id === "start-01")?.state, "done");
  assert.equal(v.goals.find((g) => g.id === "start-01")?.doneHow, "game");
  assert.deepEqual(newActiveGoals(seen, v.goals), ["start-02", "side-04"]);
  assert.equal(v.current?.id, "start-02");
  seen = new Set(v.goals.map((g) => g.id));

  // Pay Stoker's 250 nuyen ($FFFC1E bit 0) and receive Michael's cyberdeck ($FF018F bit 0).
  setBit32(ram, STORY_FLAGS, 0);
  ram[PLAYER_FLAGS] |= 1 << 0;
  put32(ram, NUYEN, 500);
  v = tracker.view(ram);
  assert.equal(v.goals.find((g) => g.id === "start-02")?.state, "done");
  assert.equal(v.goals.find((g) => g.id === "side-01")?.state, "done");
  assert.equal(v.current?.id, "start-03");
  assert.ok(newActiveGoals(seen, v.goals).includes("main-01"));
  assert.ok(newActiveGoals(seen, v.goals).includes("main-02"));
  assert.ok(newActiveGoals(seen, v.goals).includes("main-04"));

  // Ride a taxi to Renraku Arcology (area 5), then return to Redmond (area 2) with visited memory.
  put16(ram, AREA, 5);
  v = tracker.view(ram);
  assert.equal(v.goals.find((g) => g.id === "start-03")?.state, "done");
  put16(ram, AREA, 2);
  const visited = new Set([2, 5]);
  v = tracker.view(ram, (a) => visited.has(a));
  assert.equal(v.goals.find((g) => g.id === "start-03")?.state, "done");
  assert.equal(v.current?.id, "main-01");
});

test("invented RAM: main story branches, Stark, five passcode fragments, Shiawase virus, contacts and runners", () => {
  const tracker = new GoalTracker();
  const ram = makeRam(5);
  setBit32(ram, STORY_FLAGS, 0);
  ram[PLAYER_FLAGS] |= 1 << 0;

  // Contacts: high bits (26..31) in $FFFC2C must not count toward contacts (0..12).
  put32(ram, CONTACTS, 0xfc000003); // 2 contacts + high bits 26..31
  assert.equal(tracker.view(ram).goals.find((g) => g.id === "side-03")?.state, "active");
  put32(ram, CONTACTS, 0xfc000007); // 3 contacts
  assert.equal(tracker.view(ram).goals.find((g) => g.id === "side-03")?.state, "done");

  // Hired runner: slot 1 active or runner attitude > 0.
  assert.equal(tracker.view(ram).goals.find((g) => g.id === "side-02")?.state, "active");
  ram[RECORD + RECORD_BYTES + RECORD_FLAGS] = RECORD_IN_USE;
  assert.equal(tracker.view(ram).goals.find((g) => g.id === "side-02")?.state, "done");
  ram[RECORD + RECORD_BYTES + RECORD_FLAGS] = 0;
  ram[RUNNER_ATTITUDES] = 1;
  assert.equal(tracker.view(ram).goals.find((g) => g.id === "side-02")?.state, "done");

  // Five corporate passcode fragments ($FFFC38 bits 26..30) and Shiawase virus (bit 31).
  for (const b of [26, 27, 28, 29]) setBit32(ram, TIPS_2, b);
  assert.equal(tracker.view(ram).goals.find((g) => g.id === "side-06")?.state, "active");
  setBit32(ram, TIPS_2, 30);
  let v = tracker.view(ram);
  assert.equal(v.goals.find((g) => g.id === "side-06")?.state, "done");
  assert.equal(v.goals.find((g) => g.id === "side-07")?.state, "active");
  setBit32(ram, TIPS_2, 31);
  assert.equal(tracker.view(ram).goals.find((g) => g.id === "side-07")?.state, "done");

  // Stark cyber-heart side quest ($FFFC1E bits 24 -> 29).
  assert.equal(
    tracker.view(ram).goals.find((g) => g.id === "side-05"),
    undefined,
  );
  setBit32(ram, STORY_FLAGS, 24);
  assert.equal(tracker.view(ram).goals.find((g) => g.id === "side-05")?.state, "active");
  setBit32(ram, STORY_FLAGS, 29);
  assert.equal(tracker.view(ram).goals.find((g) => g.id === "side-05")?.state, "done");

  // Main story branches converging at Harlequin -> Ellisia's Tomb.
  setBit32(ram, STORY_FLAGS, 1); // Tabatha
  setBit32(ram, STORY_FLAGS, 23); // Dr. Haversheen
  setBit32(ram, STORY_FLAGS, 10); // Boris
  setBit32(ram, STORY_FLAGS, 13); // Caleb
  setBit32(ram, GROUP_ITEMS, 1); // Indian Lands Visa
  setBit32(ram, STORY_FLAGS, 2); // Owlfeather
  setBit32(ram, STORY_FLAGS, 3); // Aragorn freed from Mitsuhama
  setBit32(ram, STORY_FLAGS, 5); // Spirit Eyes consulted
  setBit32(ram, STORY_FLAGS, 9); // Spirit Eyes components done
  setBit32(ram, STORY_FLAGS, 18); // Red Buffalo Woman gift
  setBit32(ram, STORY_FLAGS, 19); // Ilene Two-Fists rescued from Hollywood Correctional
  setBit32(ram, STORY_FLAGS, 30); // Frosty
  setBit32(ram, STORY_FLAGS, 11); // Mako Sochou
  put16(ram, PASSCODES, 1 << 11); // Ito's passcode
  setBit32(ram, STORY_FLAGS, 12); // Renraku Offices Map Overlay
  setBit32(ram, STORY_FLAGS, 21); // Harlequin
  setBit32(ram, STORY_FLAGS, 22); // Rat's Nest Landmark Map
  v = tracker.view(ram);
  assert.equal(v.goals.find((g) => g.id === "main-18")?.state, "active");
  assert.equal(
    v.goals.find((g) => g.id === "main-19"),
    undefined,
  );
  setBit32(ram, STORY_FLAGS, 27); // Harlequin transport arranged
  v = tracker.view(ram);
  assert.equal(v.goals.find((g) => g.id === "main-18")?.state, "done");
  const finale = v.goals.find((g) => g.id === "main-19");
  assert.equal(finale?.state, "active");
  assert.equal(finale?.manual, true);
  assert.equal(v.current?.id, "main-19");

  // Unlocking via Tips & Clues bit ($FFFC34 bit 13) also works independently.
  const tipRam = makeRam(2);
  setBit32(tipRam, TIPS_1, 13);
  assert.equal(tracker.view(tipRam).goals.find((g) => g.id === "main-17")?.state, "active");
});

test("manual ticks, unticks, hints, persistence round-trip, and drawing helpers", () => {
  const ram = makeRam(2);
  ram[JOHNSONS] = 1; // start-01 done -> unlocks start-02 and manual side-04
  ram[PLAYER_FLAGS] = 1; // side-01 done by game

  const tracker = new GoalTracker();
  assert.equal(tracker.view(ram).goals.find((g) => g.id === "side-04")?.manual, true);
  assert.equal(tracker.view(ram).goals.find((g) => g.id === "side-04")?.hintShown, false);

  assert.deepEqual(parseGoalAction({ do: "hint", id: "side-04", show: true }), { do: "hint", id: "side-04", show: true });
  assert.deepEqual(parseGoalAction({ do: "mark", id: "side-04", done: true }), { do: "mark", id: "side-04", done: true });
  assert.deepEqual(parseGoalAction({ do: "reset" }), { do: "reset" });
  assert.equal(parseGoalAction({ do: "mark", id: 123, done: true }), null);
  assert.equal(parseGoalAction(null), null);

  tracker.apply({ do: "hint", id: "side-04", show: true });
  tracker.apply({ do: "mark", id: "side-04", done: true });
  tracker.apply({ do: "mark", id: "side-01", done: false }); // untick game-completed goal

  const restored = new GoalTracker(JSON.parse(JSON.stringify(tracker.record())));
  const v = restored.view(ram);
  assert.equal(v.goals.find((g) => g.id === "side-04")?.hintShown, true);
  assert.equal(v.goals.find((g) => g.id === "side-04")?.state, "done");
  assert.equal(v.goals.find((g) => g.id === "side-04")?.doneHow, "player");
  assert.equal(v.goals.find((g) => g.id === "side-01")?.state, "active");

  // Status labels and one-line summary helper.
  assert.equal(goalStatusLabel(v.goals.find((g) => g.id === "side-04")!, false), "Ticked");
  assert.equal(goalStatusLabel(v.goals.find((g) => g.id === "start-02")!, true), "Now");
  assert.deepEqual(goalSummaryLine(v), { prefix: "Goal:", text: v.current!.title, fresh: false });
  assert.deepEqual(goalSummaryLine(v, "Fresh title"), { prefix: "New goal:", text: "Fresh title", fresh: true });
  assert.equal(goalSummaryLine(NO_GOALS), null);

  // Goals on/off preference defaults to on.
  const store = new Map<string, string>();
  assert.equal(
    goalsEnabled((k) => store.get(k) ?? null),
    true,
  );
  setGoalsEnabled(false, (k, val) => store.set(k, val));
  assert.equal(
    goalsEnabled((k) => store.get(k) ?? null),
    false,
  );
  setGoalsEnabled(true, (k, val) => store.set(k, val));
  assert.equal(
    goalsEnabled((k) => store.get(k) ?? null),
    true,
  );

  restored.apply({ do: "reset" });
  const afterReset = restored.view(ram);
  assert.equal(afterReset.goals.find((g) => g.id === "side-01")?.state, "done");
  assert.equal(afterReset.goals.find((g) => g.id === "side-04")?.state, "active");
  assert.equal(afterReset.goals.find((g) => g.id === "side-04")?.hintShown, false);
});

const realRom = shadowrunRom();
const startState = stateFile("sr_o2.state");
const hiredState = stateFile("runner-hired.state");
const renrakuState = [join(localPath("bot/shadowrun"), "district_5.state")].find((p) => existsSync(p));

test("opening route steps 1-3 by buttons: meeting Mr. Gunderson ticks start-01 and unlocks start-02", {
  skip: !realRom || !startState ? "no Shadowrun ROM or sr_o2.state" : false,
  timeout: 120000,
}, () => {
  const fw = new Follower(startAt(realRom!, startState!));
  const areaTracker = new AreaTracker(realRom!);
  const goals = new GoalTracker();
  const snap = () => panelViews(areaTracker, fw.ram, undefined, undefined, goals).goals;

  // Step 1: outside Stoker's Coffin Motel, 0 nuyen.
  let v = snap();
  assert.equal(v.on, true);
  assert.equal(v.current?.id, "start-01");
  assert.equal(v.done, 0);
  assert.equal(
    v.goals.find((g) => g.id === "start-02"),
    undefined,
  );
  const seen = new Set(v.goals.map((g) => g.id));

  // Steps 2-3: enter Jump House and take Gunderson's first delivery.
  assert.ok(enterJumpHouse(fw), fw.log.join("\n"));
  assert.ok(takeDelivery(fw), fw.log.join("\n"));
  v = snap();
  assert.equal(v.goals.find((g) => g.id === "start-01")?.state, "done");
  assert.equal(v.goals.find((g) => g.id === "start-01")?.doneHow, "game");
  const fresh = newActiveGoals(seen, v.goals);
  assert.ok(fresh.includes("start-02"));
  assert.ok(fresh.includes("side-04"));
  assert.equal(v.current?.id, "start-02");
});

test("saved route states tick start-01..03, side-01 and side-02 from live RAM", {
  skip: !realRom || !hiredState || !renrakuState ? "no Shadowrun ROM or route saved states" : false,
}, () => {
  // After paying Stoker and hiring Ricky (runner-hired.state).
  const hired = new Follower(startAt(realRom!, hiredState!));
  const vh = panelViews(new AreaTracker(realRom!), hired.ram).goals;
  assert.equal(vh.on, true);
  for (const id of ["start-01", "start-02", "side-01", "side-02"]) {
    const g = vh.goals.find((x) => x.id === id);
    assert.equal(g?.state, "done", `${id} should be done in runner-hired.state`);
    assert.equal(g?.doneHow, "game", `${id} should tick from game flags`);
  }
  assert.equal(vh.current?.id, "start-03");

  // After taking the first taxi out of Redmond to Renraku Arcology (district_5.state).
  const renraku = new Follower(startAt(realRom!, renrakuState!));
  const vr = panelViews(new AreaTracker(realRom!), renraku.ram).goals;
  assert.equal(vr.on, true);
  for (const id of ["start-01", "start-02", "start-03", "side-01"]) {
    const g = vr.goals.find((x) => x.id === id);
    assert.equal(g?.state, "done", `${id} should be done in district_5.state`);
    assert.equal(g?.doneHow, "game", `${id} should tick from game flags`);
  }
  assert.equal(vr.current?.id, "main-01");
});
