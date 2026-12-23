import assert from "node:assert/strict";
import test from "node:test";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { steadyStyleWatch } from "../gamestyle.ts";

test("live and hidden consoles need separate pairs of readings and share the last look sent", () => {
  const machine = () => ({ frame: 0, vdp: {} }) as Genesis;
  const live = machine();
  let hidden = machine();
  let sent = 0;
  const look = { text: "#ffffff", back: "#000000", glyphs: "letters", frame: "box", palette: "" };
  const watch = steadyStyleWatch(live, { push: () => sent++ }, () => look, {
    fallback: (_, sample) => {
      sample(hidden);
    },
  });
  watch.afterFrame();
  assert.equal(sent, 0);
  hidden = machine();
  live.frame = 1;
  watch.afterFrame();
  assert.equal(sent, 0);
  live.frame = 2;
  watch.afterFrame();
  assert.equal(sent, 1);
  live.frame = 30;
  watch.afterFrame();
  assert.equal(sent, 1);
  watch.reset();
  live.frame = 60;
  watch.afterFrame();
  assert.equal(sent, 1);
  live.frame = 90;
  watch.afterFrame();
  assert.equal(sent, 2);
});
