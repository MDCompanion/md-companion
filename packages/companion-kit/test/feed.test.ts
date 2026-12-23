import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis } from "../../machine/src/index.ts";
import { CompanionFeed } from "../src/index.ts";

/** A cartridge of our own that does nothing: reset vectors and an endless loop. */
function cart(): Uint8Array {
  const rom = new Uint8Array(0x10000);
  rom.set([0x00, 0xff, 0xff, 0x00, 0x00, 0x00, 0x02, 0x00], 0);
  rom.set([0x60, 0xfe], 0x200);
  return rom;
}

/** A stand-in for a game module's rule: byte 0 of work RAM is 0 while no game is in progress. */
const atTitle = (m: Genesis) => m.ram[0] === 0;

test("the feed tags a playthrough when a game starts, after a moment, and none at the title", () => {
  const m = new Genesis(cart());
  let made = 0;
  const feed = new CompanionFeed(m, () => `tag${++made}`, atTitle);
  const kinds = () => feed.afterFrame().map((e) => `${e.kind}:${e.fields.id ?? ""}`);
  assert.deepEqual(kinds(), ["campaign:"]); // title screen: no tag
  assert.deepEqual(kinds(), []);
  m.ram[0] = 1; // a game starts
  // For a moment it is not known whether this is a new game or a loaded one: nothing is sent.
  for (let i = 0; i < 90; i++) {
    assert.deepEqual(kinds(), []);
    assert.equal(feed.settling, true);
  }
  assert.deepEqual(kinds(), ["campaign:tag1"]);
  assert.equal(feed.settling, false);
  m.ram[0] = 0; // back at the title: nothing is reported there
  assert.deepEqual(kinds(), ["campaign:"]);
  m.ram[0] = 1;
  for (let i = 0; i < 90; i++) assert.deepEqual(kinds(), []);
  assert.deepEqual(kinds(), ["campaign:tag2"]);
  feed.loaded("from-a-saved-state");
  // The companion is told that time jumped, then which playthrough this is.
  assert.deepEqual(kinds(), ["jump:", "campaign:from-a-saved-state"]);
  assert.deepEqual(kinds(), []);
  assert.equal(made, 2);
});

test("without a title rule a game is in progress from power-on and is tagged at once", () => {
  const feed = new CompanionFeed(new Genesis(cart()), () => "only");
  assert.deepEqual(
    feed.afterFrame().map((e) => `${e.kind}:${e.fields.id ?? ""}`),
    ["campaign:only"],
  );
  assert.equal(feed.settling, false);
});

test("a game module's events are sent after the frame, in order, with their bytes", () => {
  const m = new Genesis(cart());
  const feed = new CompanionFeed(m, () => "t");
  feed.afterFrame();
  feed.push("line", { where: "1A2B" }, [1, 2, 3]);
  feed.push("box", {});
  const events = feed.afterFrame();
  assert.deepEqual(
    events.map((e) => e.kind),
    ["line", "box"],
  );
  assert.deepEqual([...events[0].data], [1, 2, 3]);
  assert.equal(events[0].fields.where, "1A2B");
  assert.deepEqual(feed.afterFrame(), []);
});

test("events not yet sent when a state is loaded or the player rewinds are dropped, not logged under the restored playthrough", () => {
  const m = new Genesis(cart());
  const feed = new CompanionFeed(m, () => "new", atTitle);
  assert.deepEqual(
    feed.afterFrame().map((e) => e.kind),
    ["campaign"],
  ); // title screen
  m.ram[0] = 1; // a game starts: for a moment it is not known which, and events are held
  feed.push("line", {});
  assert.deepEqual(feed.afterFrame(), []);
  assert.equal(feed.settling, true);
  feed.loaded("restored");
  assert.deepEqual(
    feed.afterFrame().map((e) => e.kind),
    ["jump", "campaign"],
  );
});

test("a game loaded from a save slot keeps its playthrough, and a loaded state never makes a new one", () => {
  const m = new Genesis(cart());
  let made = 0;
  const feed = new CompanionFeed(m, () => `new${++made}`, atTitle);
  const campaigns = () =>
    feed
      .afterFrame()
      .filter((e) => e.kind === "campaign")
      .map((e) => e.fields.id);
  assert.deepEqual(campaigns(), [""]);
  // 1. The slot is read at the title screen, then the game starts: that playthrough, at once.
  feed.adopt("slot-a");
  assert.deepEqual(campaigns(), []);
  m.ram[0] = 2;
  assert.deepEqual(campaigns(), ["slot-a"]);
  assert.equal(feed.settling, false);
  // 2. Back to the title; this time the game starts first and the slot read is noticed after.
  m.ram[0] = 0;
  assert.deepEqual(campaigns(), [""]);
  m.ram[0] = 1;
  for (let i = 0; i < 20; i++) assert.deepEqual(campaigns(), []);
  feed.adopt("slot-b");
  assert.deepEqual(campaigns(), ["slot-b"]);
  // 3. A saved state loaded while the title screen shows, holding a game in progress.
  m.ram[0] = 0;
  assert.deepEqual(campaigns(), [""]);
  m.ram[0] = 4;
  feed.loaded("state-c");
  assert.deepEqual(campaigns(), ["state-c"]);
  assert.equal(feed.settling, false);
  // 4. A saved state with no tag: a new playthrough, at once.
  feed.loaded("");
  assert.deepEqual(campaigns(), ["new1"]);
  assert.equal(made, 1);
});

test("`holding` says, during a frame, whether what is pushed now will be held by this frame's report", () => {
  const m = new Genesis(cart());
  let made = 0;
  const feed = new CompanionFeed(m, () => `tag${++made}`, atTitle);
  // Each frame: ask `holding`, push an event, and see whether the report sent it.
  const frame = () => {
    const holding = feed.holding;
    feed.push("probe", {});
    const sent = feed.afterFrame().some((e) => e.kind === "probe");
    return { holding, sent };
  };
  assert.deepEqual(frame(), { holding: false, sent: true }); // title screen
  m.ram[0] = 1; // a new game: held for 90 frames, from this one
  const seen: boolean[] = [];
  for (let i = 0; i < 92; i++) {
    const f = frame();
    seen.push(f.holding);
    if (f.holding) assert.equal(f.sent, false);
  }
  assert.deepEqual(seen.slice(0, 90), Array(90).fill(true));
  assert.deepEqual(seen.slice(90), [false, false], "the frame the tag is made sends at once");
  // A game loaded from a slot at the title: not held at all.
  m.ram[0] = 0;
  frame();
  feed.adopt("slot");
  m.ram[0] = 1;
  assert.equal(feed.holding, false);
  assert.ok(feed.afterFrame().some((e) => e.kind === "campaign" && e.fields.id === "slot"));
});
