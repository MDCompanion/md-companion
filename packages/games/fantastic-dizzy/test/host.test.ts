// Fantastic Dizzy on the PC player: the Node host (host.ts) runs the same companion as the
// standalone page, serves its views at /companion/panels, takes the item helper's button at
// /companion/act, and names the page with the companion column beside the game.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { GAMES } from "../../index.ts";
import { AREA, CARRIED, DIZZY_X, DIZZY_Y, IN_PLAY, LIVES } from "../companion.ts";
import type { DizzyViews } from "../companion.ts";
import { COMPANION_PAGE, createCompanionHost } from "../host.ts";

const ROOT = resolve(import.meta.dirname, "../../../..");
const put = (r: Uint8Array, at: number, v: number) => ((r[at] = (v >> 8) & 0xff), (r[at + 1] = v & 0xff));

test("the game names its PC host, and the host's page exists", () => {
  const known = GAMES.find((g) => g.game.id === "fantastic-dizzy")!;
  assert.equal(known.host, "packages/games/fantastic-dizzy/host.ts");
  assert.ok(existsSync(resolve(ROOT, COMPANION_PAGE)));
  assert.ok(existsSync(resolve(ROOT, "packages/games/fantastic-dizzy/companion/page.ts")));
});

test("the host serves the views and steps the item helper by a POST", async () => {
  const node = createCompanionHost({ rom: new Uint8Array(0), dataDir: "" });
  const ram = new Uint8Array(0x10000);
  ram[IN_PLAY] = 1;
  put(ram, LIVES, 2);
  put(ram, AREA, 21);
  put(ram, DIZZY_X, 160);
  put(ram, DIZZY_Y, 152);
  CARRIED.forEach((at, i) => {
    put(ram, at, i === 0 ? 0 : 0xffff);
  });
  node.sink.deliver({ frame: 4, ram, events: [] });
  let body = "";
  const res = () =>
    ({
      writeHead() {},
      end(s: string) {
        body = s;
      },
    }) as unknown as Parameters<typeof node.routes>[1];
  assert.equal(
    await node.routes({ method: "GET" } as Parameters<typeof node.routes>[0], res(), new URL("http://localhost/companion/panels")),
    true,
  );
  let v = JSON.parse(body) as DizzyViews;
  assert.deepEqual([v.on, v.lives, v.reveal, v.carried[0].name], [true, 2, "off", "Dizzy's door key"]);
  const post = Object.assign(Readable.from([JSON.stringify({ type: "reveal", level: "hints" })]), {
    method: "POST",
  }) as unknown as Parameters<typeof node.routes>[0];
  await node.routes(post, res(), new URL("http://localhost/companion/act"));
  v = JSON.parse(body) as DizzyViews;
  assert.deepEqual([v.reveal, v.carried[0].help], ["hints", "It opens a door in this house."]);
  assert.equal(
    await node.routes({ method: "GET" } as Parameters<typeof node.routes>[0], res(), new URL("http://localhost/companion/other")),
    false,
  );
  // What the companion keeps is served by name (the map reads its area pictures so); others are not.
  await node.routes(
    { method: "GET" } as Parameters<typeof node.routes>[0],
    res(),
    new URL("http://localhost/companion/kept?name=settings.json"),
  );
  assert.deepEqual(JSON.parse(body), { reveal: "hints", unexplored: "shown" });
  await node.routes(
    { method: "GET" } as Parameters<typeof node.routes>[0],
    res(),
    new URL("http://localhost/companion/kept?name=area-1.json"),
  );
  assert.equal(body, "not kept");
});

test("a kept record the host cannot read is not written over this session", async () => {
  const { mkdtempSync, readFileSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "dizzy-host-"));
  try {
    const bad = '{"reveal": "hin';
    writeFileSync(join(dir, "settings.json"), bad);
    const warn = console.warn;
    console.warn = () => {};
    let node: ReturnType<typeof createCompanionHost>;
    try {
      node = createCompanionHost({ rom: new Uint8Array(0), dataDir: dir });
    } finally {
      console.warn = warn;
    }
    const post = Object.assign(Readable.from([JSON.stringify({ type: "reveal", level: "full" })]), {
      method: "POST",
    }) as unknown as Parameters<typeof node.routes>[0];
    const res = { writeHead() {}, end() {} } as unknown as Parameters<typeof node.routes>[1];
    await node.routes(post, res, new URL("http://localhost/companion/act"));
    assert.equal(readFileSync(join(dir, "settings.json"), "utf8"), bad);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
