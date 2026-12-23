// Button checks use the opening and forest route. Only the fabricated
// observations below set bytes directly. The player machine is read only.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { base64ToBytes, cramPaletteRgb } from "../../shared/artmap.ts";
import { u16 } from "../../shared/bytes.ts";
import { Explored } from "../../shared/explored.ts";
import { game } from "../module.ts";
import {
  AREA,
  CARRIED,
  IN_PLAY,
  OBJECTS_RAM,
  OBJECT_COUNT,
  SETTINGS_NAME,
  VISITS_NAME,
  type DizzyViews,
  openCompanion,
} from "../companion.ts";
import { clue } from "../companion/clues.ts";
import { clueKey } from "../companion/pack.ts";
import { mapPlan, nextReveal } from "../companion/pagepanels.ts";

const found = findGames().find((g) => g.known.game.id === "fantastic-dizzy");
const file = (name: string) => localPath("states/fantastic-dizzy/" + name + ".state");
const state = (name: string) => decodeState(readFileSync(file(name))) as MachineState;
const missing = (name: string) => !found || !existsSync(file(name));

function player() {
  const rom = new Uint8Array(readFileSync(found!.path));
  const m = new Genesis(rom, { render: drawWide, sound: false });
  const wide = game.wideView!(m);
  wide.viewWidth = 480;
  wide.viewHeight = 270;
  wide.aidOn = wide.panelsAtEdges = true;
  const logic = openCompanion({ rom, kept: {}, keep() {} });
  const watcher = game.watch!(m, {
    push(kind, fields, data) {
      logic.event({ frame: m.frame, kind, fields, data: new Uint8Array(data ?? []) });
    },
  });
  function play(frames: number, buttons = "") {
    m.setButtons(0, buttons ? buttonMask(buttons.split("+")) : 0);
    for (let i = 0; i < frames; i++) {
      wide.beforeFrame();
      m.runFrame();
      watcher.afterFrame();
    }
    return logic.observe(m.ram);
  }
  function restore(saved: MachineState, text?: string | null) {
    m.restore(saved);
    if (text !== undefined) wide.stateLoad!(text); // undefined simulates rewind
    watcher.reset();
    logic.event({ frame: m.frame, kind: "jump", fields: {}, data: new Uint8Array() });
  }
  return { m, wide, logic, play, restore };
}

const drops = (v: DizzyViews) => v.pins.filter((p) => p.kind === "drop").map((p) => p.index);
const slots = (v: DizzyViews) => [0, 1, 2].map((s) => v.carried.find((c) => c.slot === s)?.index);

test("real pack, slide, drop, retrieval, rewind and the lift across a door", { skip: missing("across-spikes") }, () => {
  const { m, wide, logic, play, restore } = player();
  restore(state("across-spikes"), null);
  play(348, "Left");
  const atLift = play(20);
  const earlier = m.snapshot();
  const earlierText = wide.stateSave!();
  assert.deepEqual(slots(atLift), [3, 2, 13]);
  assert.deepEqual(drops(atLift), []);
  assert.equal(atLift.reveal, "off");
  assert.equal(atLift.goal, undefined);
  assert.equal(wideRenderer(m)!.outWidth, 480);
  assert.deepEqual(
    atLift.pins.map((p) => p.index),
    [88],
    "only the passing star, not the entire room",
  );
  play(6, "B");
  const slide = play(26);
  assert.equal(slide.moving, true);
  assert.notEqual(clueKey(slide), clueKey(atLift));
  assert.deepEqual(drops(slide), []);
  const left = play(54);
  assert.deepEqual(slots(left), [undefined, 3, 2]);
  assert.deepEqual(drops(left), [13]);
  assert.deepEqual([left.pins[0].area, left.pins[0].x, left.pins[0].y], [0, 1038, 155]);
  const saved = m.snapshot();
  const text = wide.stateSave!();
  logic.act({ type: "locate", kind: "drop", index: 13 });
  assert.equal(play(0).focus?.x, 1038);
  play(6, "B");
  const taken = play(80);
  assert.deepEqual(slots(taken), [13, 3, 2]);
  assert.deepEqual(drops(taken), []);
  assert.equal(taken.focus, undefined);
  assert.equal(taken.picked, 13);

  restore(saved);
  assert.deepEqual(drops(play(2)), [13], "rewinding through retrieval puts the pin back");
  restore(earlier);
  assert.deepEqual(drops(play(2)), [], "before the drop");
  restore(saved, text);
  assert.deepEqual(drops(play(1)), [13], "a state has its own record");
  restore(saved, null);
  assert.deepEqual(drops(play(1)), [], "old state with identical loose item, no proof of a drop");
  restore(saved, text);
  play(6, "B");
  play(80);
  play(6, "B");
  play(290);
  play(251, "Right");
  play(6, "B");
  play(100);
  play(22, "Right");
  const village = play(30);
  assert.equal(village.map!.area, 1);
  assert.deepEqual(slots(village), [undefined, undefined, 13]);
  assert.deepEqual(drops(village), [], "a key spent on the lift and spray on the weed are not drops");
  const star = village.pins.find((p) => p.index === 88)!;
  assert.equal(star.area, 0);
  logic.act({ type: "locate", kind: "star", index: 88 });
  const back = play(0);
  assert.equal(mapPlan(back, back.focus!.area)!.dizzy, null);
  logic.act({ type: "centre" });
  assert.equal(play(0).focus, undefined);
  restore(earlier, earlierText);
  const again = play(2);
  assert.deepEqual(
    again.areas.map((a) => a.area),
    [0],
  );
  assert.deepEqual(again.pins, atLift.pins);
  assert.notEqual(clueKey(again), clueKey(atLift));
});

for (const name of ["forest-keys", "upper-village"]) {
  test("all three illustrated pockets match the displayed tiles and colours in " + name, { skip: missing(name) }, () => {
    const { m, play, restore, logic } = player();
    restore(state(name), null);
    const v = play(70);
    const rgb = cramPaletteRgb(m.vdp.cram);
    assert.equal(v.carried.length, 3);
    for (const item of v.carried) {
      assert.ok(item.picture);
      assert.equal(item.index, u16(m.ram, CARRIED[item.slot]));
      const pixels = base64ToBytes(item.picture)!;
      const vr = m.vdp.vram;
      let tile = -1;
      for (let a = 0xd800; a < 0xda80; a += 8) {
        if (u16(vr, a) === 328 && u16(vr, a + 6) === 240 + 40 * item.slot && vr[a + 2] === 5) tile = u16(vr, a + 4);
        if (!vr[a + 3]) break;
      }
      assert.ok(tile >= 0);
      const expected = new Uint8Array(1024);
      for (let cell = 0; cell < 4; cell++)
        for (let px = 0; px < 64; px++) {
          const pair = vr[32 * ((tile & 2047) + cell) + (px >> 1)];
          const ink = px & 1 ? pair & 15 : pair >> 4;
          if (!ink) continue;
          const c = 3 * (((tile >> 9) & 48) + ink);
          const at = 4 * ((cell % 2) * 128 + (px >> 3) * 16 + (cell >> 1) * 8 + (px % 8));
          expected.set([rgb[c], rgb[c + 1], rgb[c + 2], 255], at);
        }
      assert.deepEqual(pixels, expected);
    }
    assert.ok(v.carried.every((c) => !c.here && !c.help));
    assert.deepEqual(v.map!.spots, []);
    assert.deepEqual(v.map!.lying, []);
    assert.equal(v.map!.stars, undefined);
    assert.equal(v.quests, undefined);
    logic.act({ type: "reveal", level: "full" });
    const full = logic.observe(m.ram);
    assert.ok(full.quests?.length);
    for (const level of ["hints", "off"]) {
      logic.act({ type: "reveal", level });
      const limited = logic.observe(m.ram);
      assert.equal(limited.quests, undefined);
      assert.deepEqual(limited.map!.spots, []);
      assert.deepEqual(limited.map!.lying, []);
      assert.equal(limited.map!.stars, undefined);
      assert.ok(limited.carried.every((c) => !c.here && !/\bx \d|used here/i.test(c.help)));
      assert.notEqual(clueKey(limited), clueKey(full));
    }
  });
}

test("constructed observations for every object keep the first nudge separate from the answer", () => {
  const kept = { [SETTINGS_NAME]: { reveal: "hints", unexplored: "hidden" }, [VISITS_NAME]: { areas: { "1": ["2,0"] } } };
  const logic = openCompanion({ rom: null, kept, keep() {} });
  const sample = new Uint8Array(65536);
  const put = (p: number, value: number) => {
    sample[p] = value >> 8;
    sample[p + 1] = value;
  };
  put(AREA, 0);
  sample[IN_PLAY] = 1;
  for (const slot of CARRIED) put(slot, 65535);
  for (let id = 0; id < OBJECT_COUNT; id++) {
    put(CARRIED[2], id);
    const view = logic.observe(sample);
    const item = view.carried[0];
    const first = clue(item, "nudge"),
      more = clue(item, "more"),
      answer = clue(item, "answer");
    assert.ok(first && more && answer && first !== more && more !== answer, item.name);
    assert.doesNotMatch(
      first,
      /Dizzy|Denzil|Daisy|Dozy|Dylan|Zak|Dora|dragon|guard|merchant|prince|pirate|castle|forest|mine|town|village|\bx \d/i,
    );
    assert.deepEqual(view.pins, []);
    assert.equal(view.unexplored, "hidden");
    assert.equal(view.reveal, "hints");
    assert.equal(view.areas[1].area, 1);
  }
  assert.equal(nextReveal("hints"), "off");
  logic.act({ type: "reveal", level: "off" });
  logic.act({ type: "locate", kind: "drop", index: 53 });
  put(OBJECTS_RAM + 53 * 16 + 2, 0xfff0);
  const hidden = logic.observe(sample);
  assert.equal(hidden.focus, undefined);
  assert.equal(hidden.carried[0].help, "");
  assert.equal(hidden.goal, undefined);
});

test("the new game clears the former notebook and a death does not invent drops", { skip: !found }, () => {
  const { logic, play } = player();
  // Seed a previous visit, then run the actual table initialization.
  const seen = new Explored();
  seen.mark(12, 2, 1, { x0: 0, y0: 0, x1: 1, y1: 0 });
  logic.event({
    frame: 0,
    kind: "dizzy_record",
    fields: { text: JSON.stringify({ drops: [], seen: seen.encode() }), fresh: "", at: "0" },
    data: new Uint8Array(),
  });
  const old = play(0).revision;
  for (let i = 0; i < 4; i++) {
    play(i === 0 ? 300 : 199);
    play(5, "Start");
  }
  const initial = play(83);
  assert.ok(initial.revision > old);
  assert.deepEqual(drops(initial), []);
  assert.ok(!initial.areas.some((a) => a.area === 12));
  // The same opening-house torch passes as the lives comparison.
  play(40, "Right");
  play(5, "Right+C");
  play(60, "Right");
  play(5, "Right+C");
  play(30, "Right");
  play(5, "Right+C");
  play(60, "Right");
  for (let i = 0; i < 44; i++) {
    play(25, "Left");
    play(5, "Left+C");
    play(40);
    play(5, "Right+C");
    play(60, "Right");
  }
  play(100);
  play(5, "C");
  play(100);
  play(5, "C");
  const after = play(300);
  assert.equal(after.lives, 1);
  assert.deepEqual(drops(after), []);
  assert.notEqual(clueKey(after), clueKey(initial));
});
