import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NativeSource } from "../src/sources/native.ts";

const ram = () => new Uint8Array(0x10000);
const event = (frame: number, kind: string) => ({ frame, kind, fields: {}, data: new Uint8Array(0) });

test("the native source hands events, then the snapshot, to its listeners", () => {
  const source = new NativeSource();
  const seen: string[] = [];
  source.onHook((e) => seen.push(`hook ${e.kind} ${e.frame}`));
  source.onSnapshot((frame, bytes) => seen.push(`ram ${frame} ${bytes.length}`));
  assert.equal(source.status().connected, false);
  source.deliver({ frame: 8, ram: ram(), events: [event(6, "vram"), event(7, "wrap")] });
  assert.deepEqual(seen, ["hook vram 6", "hook wrap 7", "ram 8 65536"]);
  assert.equal(source.status().connected, true);
  source.deliver({ frame: 9, ram: null, events: [] }); // events only: no snapshot
  source.deliver({ frame: 10, ram: new Uint8Array(100), events: [] }); // wrong size: ignored
  assert.equal(seen.length, 3);
});

test("frame numbers keep rising when the game's counter starts again", () => {
  const source = new NativeSource();
  const frames: number[] = [];
  source.onSnapshot((frame) => frames.push(frame));
  source.onHook((e) => frames.push(-e.frame));
  source.deliver({ frame: 100, ram: ram(), events: [] });
  source.deliver({ frame: 104, ram: ram(), events: [] });
  source.deliver({ frame: 4, ram: ram(), events: [event(2, "vram")] }); // power cycle or loaded state
  source.deliver({ frame: 8, ram: ram(), events: [] });
  assert.deepEqual(frames, [100, 104, -103, 105, 109]);
});

test("commands wait for the next delivery, and only requested pictures are written", () => {
  const dir = mkdtempSync(join(tmpdir(), "sfc-native-"));
  const wanted = join(dir, "maps", "p1.png");
  const source = new NativeSource();
  const hooks: string[] = [];
  source.onHook((e) => hooks.push(`${e.kind} ${e.fields.ok} ${Buffer.from(e.data).toString("latin1")}`));
  assert.equal(source.sendCommand(`shot ${wanted}`), true);
  assert.deepEqual(source.deliver({ frame: 1, ram: null, events: [] }), [`shot ${wanted}`]);
  assert.deepEqual(source.deliver({ frame: 2, ram: null, events: [] }), []);
  assert.equal(source.acceptShot(join(dir, "elsewhere.png"), new Uint8Array([1]), 3), false);
  assert.equal(existsSync(join(dir, "elsewhere.png")), false);
  assert.equal(source.acceptShot(wanted, new Uint8Array([1, 2, 3]), 3), true);
  assert.deepEqual([...readFileSync(wanted)], [1, 2, 3]);
  assert.deepEqual(hooks, [`shot 1 ${wanted}`]);
  assert.equal(source.acceptShot(wanted, new Uint8Array([9]), 4), false); // one picture per request
});
