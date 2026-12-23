// Exit states have their own file, separate from every numbered slot.

import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeState, encodeState } from "../../machine/src/state.ts";
import { saveStates } from "../saves.ts";
import { saveRecords } from "../records.ts";
import { newPlayerState, newSaveRecords } from "../state.ts";

(globalThis as { document?: unknown }).document ??= { hidden: false, addEventListener() {} };

test("a failed battery write keeps the original bytes and waits to write the corresponding slot tags", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const state = newPlayerState();
  const battery = new Uint8Array([7]);
  state.machine = { battery, batteryDirty: true } as unknown as typeof state.machine;
  const records = newSaveRecords();
  records.slotTags = ["first"];
  records.slotTagsDirty = true;
  const sent: string[] = [];
  const saves = saveRecords({
    state,
    records,
    unreadable: new Set(),
    fetchBytes: async () => null,
    log() {},
    warnSave() {},
    warnRead() {},
    savedOk() {},
    async send(url, init) {
      sent.push(url);
      if (url === "/save/battery") assert.deepEqual(init.body, new Uint8Array([7]));
      return new Response(null, { status: sent.length === 1 ? 500 : 200 });
    },
  });
  await saves.saveBattery();
  assert.deepEqual(sent, ["/save/battery"]);
  assert.ok(saves.hasPending());
  battery[0] = 2;
  await saves.flushSaves();
  assert.deepEqual(sent, ["/save/battery", "/save/battery", "/save/tags"]);
  assert.equal(saves.hasPending(), false);
});

test("an unreadable Exit file survives hiding or leaving the game", async () => {
  const { saves, sent } = harness({ exitsave: "on", exitload: "on" }, null, new Set(["read"]));
  assert.equal(await saves.loadExitOnStart(), "bad");
  await saves.saveExitState();
  assert.deepEqual(sent, []);
  assert.ok(saves.exitFailed(), "warn before leaving if a read error prevented the Exit save");
  assert.equal(saves.willSaveExit(), false);
});

test("read-only play never promises an Exit save", async () => {
  const { saves, sent } = harness({ exitsave: "on" }, null, new Set(["read-only"]));
  assert.equal(saves.willSaveExit(), false);
  await saves.saveExitState();
  assert.deepEqual(sent, []);
  assert.equal(saves.exitFailed(), false);
});

test("an Exit read that succeeds on retry clears the warning after a successful write", async () => {
  const faults = new Set(["read"]);
  const { saves, sent } = harness({ exitsave: "on", exitload: "on" }, encodeState({ machine: { ram: [1] }, tag: "test" }), faults);
  assert.equal(await saves.loadExitOnStart(), "bad");
  await saves.saveExitState();
  assert.equal(saves.exitFailed(), true);
  faults.clear();
  assert.equal(await saves.loadExitState(), "loaded");
  await saves.saveExitState();
  assert.equal(saves.exitFailed(), false);
  assert.deepEqual(sent, ["/save/exit"]);
});

test("a readable but incompatible Exit state does not prevent a fresh Exit save", async () => {
  const old = encodeState({ machine: { ram: [1] } });
  new DataView(old.buffer, old.byteOffset).setUint32(4, 1, true);
  for (const bytes of [old, old.subarray(0, 5)]) {
    const { saves, sent } = harness({ exitsave: "on", exitload: "on" }, bytes);
    assert.equal(await saves.loadExitOnStart(), "bad");
    assert.equal(saves.willSaveExit(), true);
    await saves.saveExitState();
    assert.deepEqual(sent, ["/save/exit"]);
    assert.equal(saves.exitFailed(), false);
  }
});

test("a map queued during a battery write is saved in the same pass without a false alarm", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const state = newPlayerState();
  const machine = { battery: new Uint8Array([1]), batteryDirty: true };
  state.machine = machine as unknown as typeof state.machine;
  state.feed = { tag: "run", settling: false } as typeof state.feed;
  state.wideView = { load() {}, save: () => "map", dirty: true } as unknown as typeof state.wideView;
  const sent: string[] = [];
  let warnings = 0;
  const saves = saveRecords({
    state,
    records: newSaveRecords(),
    unreadable: new Set(),
    fetchBytes: async () => null,
    log() {},
    warnSave() {
      warnings++;
    },
    warnRead() {},
    savedOk() {},
    async send(url) {
      sent.push(url);
      return new Response(null, { status: 200 });
    },
  });
  await saves.syncViewRecord();
  await Promise.all([saves.saveBattery(), saves.syncViewRecord()]);
  assert.deepEqual(sent, ["/save/battery", "/save/view?tag=run"]);
  assert.equal(warnings, 0);
  assert.equal(saves.hasPending(), false);
});

function harness(settings: Record<string, string>, stored: Uint8Array | null = null, faults = new Set<string>()) {
  const sent: string[] = [];
  const fetched: string[] = [];
  const restored: unknown[] = [];
  const machine = {
    cpu: { halted: false },
    snapshot: () => ({ ram: [1, 2, 3] }),
    restore: (m: unknown) => {
      restored.push(m);
      if (faults.delete("restore")) throw new Error("incomplete state");
    },
  };
  const state = { machine, feed: { tag: "t1", settling: false }, superseded: false, rewinding: false, skippingOpening: false, image: null };
  const saves = saveStates({
    canSave: () => !faults.has("read-only"),
    state,
    clock: { playMs: 0, frames: 0, touched: false },
    settings: { slot: "0", autosave: "0", ...settings },
    query: new URLSearchParams(),
    history: { clear() {} },
    request: async () => new Response("[]"),
    send: async (url: string) => {
      sent.push(url);
      if (faults.has("write")) return new Response(null, { status: 500 });
      return new Response("ok");
    },
    fetchBytes: async (url: string) => {
      fetched.push(url);
      if (faults.has("read")) throw new Error("cannot read slot");
      return stored as Uint8Array<ArrayBuffer> | null;
    },
    remember() {},
    say() {},
    log() {},
    warnSave() {},
    savedOk() {},
    saveFailedSaid() {},
    flushSaves: async () => {},
    present: null,
    chipFrame: () => false,
    atTitle: () => false,
    finishRewind() {},
    jumpingFrom() {},
    afterJump() {},
    menuOpen: () => false,
    menuPage: () => null,
    renderMenu() {},
  } as never);
  return { saves, sent, fetched, restored };
}

test("failed reads never overwrite an occupied slot, and an unsuccessful Undo can be retried", async () => {
  const faults = new Set(["read"]);
  const { saves, sent } = harness({}, encodeState({ machine: { ram: [4] } }), faults);
  assert.equal(await saves.saveState("0"), false);
  assert.deepEqual(sent, []);
  faults.clear();
  assert.equal(await saves.saveState("0"), true);
  faults.add("write");
  assert.equal(await saves.undoSaveState(), false);
  faults.clear();
  assert.equal(await saves.undoSaveState(), true);
  assert.equal(await saves.undoSaveState(), false);
});

test("a failed restore puts back the machine, and a failed Exit write is reported until retry", async () => {
  const faults = new Set(["restore", "write"]);
  const { saves, restored } = harness({ exitsave: "on" }, encodeState({ machine: { ram: [4] } }), faults);
  assert.equal(await saves.loadState("0"), false);
  assert.deepEqual(restored, [{ ram: [4] }, { ram: [1, 2, 3] }]);
  await saves.saveExitState();
  assert.ok(saves.exitFailed());
  faults.clear();
  await saves.saveExitState();
  assert.equal(saves.exitFailed(), false);
});

test("a saved array cannot reach into its own header or use fractional lengths", () => {
  for (const [$at, $count] of [
    [-1, 0],
    [0, 0.5],
    [1, -1],
  ]) {
    assert.throws(() => decodeState(encodeState({ $kind: "u8", $at, $count })), /invalid array/);
  }
});

test("leaving writes the Exit state only when Auto save state on exit is on, and never a slot", async () => {
  const off = harness({ exitsave: "off" });
  await off.saves.saveExitState();
  assert.deepEqual(off.sent, []);
  const on = harness({ exitsave: "on" });
  await on.saves.saveExitState();
  assert.deepEqual(on.sent, ["/save/exit"]);
});

test("start loads the Exit state only when Auto load state on start is on; a bad one is refused", async () => {
  const good = encodeState({ machine: { ram: [4] }, tag: "t1" });
  const off = harness({ exitload: "off" }, good);
  assert.equal(await off.saves.loadExitOnStart(), "none");
  assert.deepEqual(off.fetched, []);
  const on = harness({ exitload: "on" }, good);
  assert.equal(await on.saves.loadExitOnStart(), "loaded");
  assert.deepEqual(on.fetched, ["/save/exit"]);
  assert.equal(on.restored.length, 1);
  const bad = harness({ exitload: "on" }, good.subarray(0, 5));
  assert.equal(await bad.saves.loadExitOnStart(), "bad");
  assert.equal(bad.restored.length, 0);
});
