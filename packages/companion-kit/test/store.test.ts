import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CampaignStore, listCampaigns } from "../src/store.ts";

test("a playthrough's log is appended to, read back on reopening, and logs an id once", () => {
  const dir = mkdtempSync(join(tmpdir(), "kit-store-"));
  const store = new CampaignStore(dir, "tag one", "First game", true);
  assert.equal(store.isNew, true);
  assert.ok(store.append({ type: "seen", id: "a", where: 3 }, "s1", "native"));
  assert.equal(store.append({ type: "seen", id: "a", where: 3 }, "s1", "native"), null); // seen before
  assert.ok(store.append({ type: "moved", to: 7 }, "s1", "native"));
  assert.ok(store.append({ type: "moved", to: 8 }, "s1", "native")); // no id: logged every time
  assert.equal(readFileSync(store.file, "utf8").trim().split("\n").length, 3);

  const again = new CampaignStore(dir, "tag one");
  assert.equal(again.isNew, false);
  assert.equal(again.meta.label, "First game");
  assert.deepEqual(
    again.events.map((e) => e.seq),
    [1, 2, 3],
  );
  assert.equal(again.append({ type: "seen", id: "a" }, "s2", "native"), null);
  assert.equal(again.append({ type: "seen", id: "b" }, "s2", "native")!.seq, 4);
  assert.deepEqual(
    again.ofType("moved").map((e) => e.to),
    [7, 8],
  );
  assert.deepEqual(
    listCampaigns(dir).map((c) => c.key),
    ["tag one"],
  );
  assert.deepEqual(listCampaigns(join(dir, "nowhere")), []);
});

test("a half-written campaign.json does not stop the playthrough opening: its events are kept", () => {
  const dir = mkdtempSync(join(tmpdir(), "store-half-"));
  const first = new CampaignStore(dir, "cart-1");
  first.append({ type: "seen", id: "a" }, "s1", "test");
  writeFileSync(join(first.dir, "campaign.json"), '{"key":"cart-1","lab');
  const again = new CampaignStore(dir, "cart-1");
  assert.equal(again.meta.key, "cart-1");
  assert.equal(again.ids.has("a"), true);
});

test("a campaign.json that parses but is not a playthrough is written again, and the list skips such entries", () => {
  const dir = mkdtempSync(join(tmpdir(), "store-shape-"));
  const first = new CampaignStore(dir, "cart-1");
  writeFileSync(join(first.dir, "campaign.json"), "{}");
  assert.deepEqual(listCampaigns(dir), []);
  const again = new CampaignStore(dir, "cart-1");
  assert.equal(again.meta.key, "cart-1");
  assert.equal(listCampaigns(dir).length, 1);
});

test("after a line cut short by a stop, the next event still reads back at the next start", () => {
  const dir = mkdtempSync(join(tmpdir(), "store-torn-"));
  const store = new CampaignStore(dir, "torn");
  store.append({ type: "seen", id: "a" }, "s1", "native");
  appendFileSync(store.file, '{"type":"seen","id":"b","se'); // the app stopped mid-write
  assert.ok(new CampaignStore(dir, "torn").append({ type: "seen", id: "c" }, "s2", "native"));
  assert.deepEqual(
    new CampaignStore(dir, "torn").events.map((e) => e.id),
    ["a", "c"],
  );
});
