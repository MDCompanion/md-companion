import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeState } from "../../machine/src/state.ts";
import { answer, MemoryStore } from "../../standalone/routes.ts";
import { playerSession } from "../session.ts";
import { newPlayerState } from "../state.ts";

test("Play without saving still feeds live frames to the companion and refuses save writes", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const buttons: HTMLButtonElement[] = [];
  const notice = {
    replaceChildren() {},
    append(button: HTMLButtonElement) {
      buttons.push(button);
    },
    querySelectorAll: () => buttons,
  };
  Object.assign(globalThis, {
    window: new EventTarget(),
    location: { pathname: "/", search: "" },
    document: Object.assign(new EventTarget(), { createElement: () => Object.assign(new EventTarget(), { focus() {} }) }),
    requestAnimationFrame: () =>
      queueMicrotask(() => buttons.find((b) => b.textContent === "Play without saving")!.dispatchEvent(new Event("click"))),
  });
  const frames: number[] = [];
  const store = new MemoryStore();
  let readOnly = false;
  const session = playerSession({
    state: newPlayerState(),
    noticeEl: notice as unknown as HTMLElement,
    noSaveEl: {} as HTMLElement,
    logView: { hidden: true } as HTMLElement,
    toastsEl: {} as HTMLElement,
    superseded() {},
    withoutSaving() {
      readOnly = true;
    },
    async request(path, init) {
      if (!init) return new Response(null, { status: 500 });
      const result = await answer(
        store,
        "g",
        { method: init.method!, path, query: new URLSearchParams(), body: init.body as Uint8Array },
        undefined,
        (frame) => frames.push(frame),
      );
      return new Response(null, { status: result!.status });
    },
  });
  assert.equal(await session.readSave("/save/battery"), null);
  assert.equal(readOnly, true);
  assert.equal((await session.send("/save/state0", { method: "PUT", body: new Uint8Array([1]) })).status, 403);
  assert.equal((await session.send("/companion/log?key=test", { method: "POST", body: "ignored" })).status, 403);
  const push = await session.send("/native/push", { method: "POST", body: encodeState({ frame: 64, ram: null, events: [] }) });
  assert.equal(push.status, 200);
  assert.deepEqual(frames, [64]);
  assert.deepEqual(await store.keys("save/"), []);
});
