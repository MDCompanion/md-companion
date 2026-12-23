// Check all 42 levels by password on both US and European releases:
// wide view (both planes), corner HUD and In-the-middle, far objects (loaded
// and unwoken), and Vikings + Map panels in one level of each of the 6 worlds.
// Then a short walk by buttons in every level, and each object that wakes is
// looked for in the margins of the frames before: missing or twice is a fault.
// A last line per level says what the walk showed: ways the camera moved, and types.
// Arguments, both optional: a version in quotes, and levels such as 1-21, to run the check in parts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { tabLayout } from "../../../standalone/overlayer.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { decodeArtMap } from "../../shared/artmap.ts";
import { u16 } from "../../shared/bytes.ts";
import { levelWalk } from "../bot/levelwalks.ts";
import { area } from "../level.ts";
import { game } from "../module.ts";
import { pagePanels } from "../pagepanels.ts";
import { observer } from "../panels.ts";
import { MarginCheck, listOnly } from "./margins.ts";
import { enterPassword, reachPasswordScreen } from "./passwords.ts";

const WORLDS: { name: string; passwords: string[] }[] = [
  { name: "Spaceship", passwords: ["STRT", "GR8T", "TLPT", "GRND"] },
  { name: "Prehistoric", passwords: ["LLM0", "FL0T", "TRSS", "PRHS", "CVRN", "BBLS", "TR33", "VLCN"] },
  { name: "Egypt", passwords: ["QCKS", "PHR0", "C1R0", "SPKS", "JMNN", "SNDS", "TMPL", "TTRS"] },
  { name: "Factory", passwords: ["JLLY", "PLNG", "BTRY", "JNKR", "RVTS", "CBLT", "H0PP", "SMRT", "V8TR"] },
  { name: "Wacky", passwords: ["NFL8", "WKYY", "CMB0", "8BLL", "TRDR", "FNTM", "WRLR", "PDDY", "TRPD"] },
  { name: "Spaceship 2", passwords: ["TFFF", "FRGT", "4RN4", "MSTR"] },
];

// One representative level per world checked for Vikings + Map panels.
const PANEL_LEVELS = new Set(["STRT", "LLM0", "QCKS", "JLLY", "NFL8", "TFFF"]);
const copies = findGames().find((g) => g.known.game.id === game.id)?.copies ?? [];
const args = process.argv.slice(2);
const part = args.find((a) => /^\d+-\d+$/.test(a));
const [firstLevel, lastLevel] = part ? part.split("-").map(Number) : [1, 42];
const versions = args.filter((a) => a !== part);
const targets = versions.length ? versions : ["US (dump)", "Europe (dump)"];

async function checkPanels(m: Genesis, pw: string) {
  let picture: Uint8Array = new Uint8Array();
  const reader = observer({
    get: async () => picture,
    set: async (_k, data) => {
      picture = data;
    },
    keys: async () => [],
  });
  const watch = game.watch!(m, {
    push(kind, fields, data = []) {
      reader.take(m.frame, null, [{ frame: m.frame, kind, fields, data: Uint8Array.from(data) }]);
    },
  });
  for (let f = 0; f < 40; f++) {
    m.setButtons(0, 0);
    m.runFrame();
    watch.afterFrame();
  }
  reader.take(m.frame, m.ram, []);
  await Promise.resolve();
  const v = reader.views();
  assert.equal(v.stored, true, `${pw}: map art stored`);
  const decoded = decodeArtMap(picture);
  assert.ok(decoded, `${pw}: map art decodes`);
  const sz = area(m.ram)!;
  assert.deepEqual([decoded.width, decoded.height], sz, `${pw}: map art size matches level`);
  assert.equal(v.party.length, 3, `${pw}: 3 Vikings on panel`);
  assert.equal(v.party.filter((p) => p.active).length, 1, `${pw}: one active Viking`);
  for (const p of v.party) {
    assert.ok(p.health > 0 && p.health <= 6, `${pw}: ${p.name} health ${p.health}`);
    assert.ok(p.x < sz[0] && p.y < sz[1], `${pw}: ${p.name} inside level`);
  }
  assert.ok(
    v.markers.some((mk) => mk.kind === "Exit"),
    `${pw}: exit marker on map`,
  );
}

for (const version of targets) {
  const copy = copies.find((c) => c.identity.version === version && c.identity.support === "supported");
  if (!copy) {
    console.log(`${version}: skipped (ROM absent)`);
    continue;
  }
  const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
  const options = { sound: true, sixButton: true, version: versionRegister(game.region?.(rom)) };
  const m = new Genesis(rom, { ...options, render: drawWide });
  const control = new Genesis(rom, { ...options, render: true });
  const draw = wideRenderer(m)!;
  const view = game.wideView!(m);
  view.viewWidth = 640;
  view.viewHeight = 400;
  const walked = new Genesis(rom, { ...options, render: drawWide });
  listOnly(walked);
  const walkView = game.wideView!(walked);
  walkView.viewWidth = 640;
  walkView.viewHeight = 400;
  walkView.panelsAtEdges = true;

  const pwSnap = reachPasswordScreen(m);
  let level = 0;
  let totalWoken = 0;
  let totalPieces = 0;
  let totalLevels = 0;
  let totalExtra = 0;
  let totalPanelChecks = 0;

  for (const world of WORLDS) {
    let worldExtra = 0;
    for (const pw of world.passwords) {
      level++;
      if (level < firstLevel || level > lastLevel) continue;
      enterPassword(m, pwSnap, pw);
      totalLevels++;
      const snap = m.snapshot();
      const sz = area(m.ram);
      assert.ok(sz, `${version} ${pw}: area`);

      // Check 20 frames with HUD at edges (including a Viking switch on frame 10).
      view.panelsAtEdges = true;
      let extraMax = 0;
      for (let f = 0; f < 20; f++) {
        m.setButtons(0, f === 10 ? buttonMask("Z") : 0);
        view.beforeFrame();
        m.runFrame();
        assert.ok(draw.mapDrawn, `${version} ${pw} frame ${f}: mapDrawn`);
        const map = draw.map!;
        const extra = map.extraCount ?? 0;
        if (extra > extraMax) extraMax = extra;
        if (f === 2) {
          const vdp = m.vdp;
          const baseA = (vdp.reg[2] & 56) << 10;
          const baseB = (vdp.reg[4] & 7) << 13;
          const ax = map.originX[0],
            ay = map.originY[0];
          const bx = map.originX[1],
            by = map.originY[1];
          for (let row = (ay + 48 + 7) >> 3; row < (ay + 224) >> 3; row++) {
            for (let col = (ax + 7) >> 3; col < (ax + 320) >> 3; col++) {
              const at = baseA + (row & 31) * 128 + (col & 63) * 2;
              assert.equal(u16(vdp.vram, at), map.tile(0, col, row), `${version} ${pw}: Plane A (${col},${row})`);
            }
          }
          for (let row = (by + 48 + 7) >> 3; row < (by + 224) >> 3; row++) {
            for (let col = (bx + 7) >> 3; col < (bx + 320) >> 3; col++) {
              const at = baseB + (row & 31) * 128 + (col & 63) * 2;
              assert.equal(u16(vdp.vram, at), map.tile(1, col, row), `${version} ${pw}: Plane B (${col},${row})`);
            }
          }
        }
      }
      worldExtra += extraMax;
      totalExtra += extraMax;

      // On representative levels per world, check corner HUD vs middle, one-screen tabs, and panels.
      if (PANEL_LEVELS.has(pw)) {
        m.restore(snap);
        control.restore(snap);
        view.viewWidth = 640;
        view.viewHeight = 360;
        view.panelsAtEdges = true;
        view.beforeFrame();
        m.runFrame();
        control.runFrame();
        assert.ok(draw.mapDrawn, `${version} ${pw}: 16:9 edge HUD`);
        const edgePixels = draw.pixels.slice();
        const ctrlPixels = control.renderer!.pixels.slice();
        // Top-left (0..187, 0..47) and top-right (640-132..639, 0..47) match console HUD.
        for (let y = 0; y < 48; y++) {
          assert.deepEqual(edgePixels.subarray(y * 640, y * 640 + 188), ctrlPixels.subarray(y * 320, y * 320 + 188));
          assert.deepEqual(edgePixels.subarray(y * 640 + 640 - 132, y * 640 + 640), ctrlPixels.subarray(y * 320 + 188, y * 320 + 320));
        }
        // In-the-middle matches plain console pixels across all 320x224.
        m.restore(snap);
        view.panelsAtEdges = false;
        view.beforeFrame();
        m.runFrame();
        assert.ok(draw.mapDrawn, `${version} ${pw}: 16:9 middle HUD`);
        const midPixels = draw.pixels.slice();
        for (let y = 0; y < 224; y++) {
          assert.deepEqual(midPixels.subarray((68 + y) * 640 + 160, (68 + y) * 640 + 480), ctrlPixels.subarray(y * 320, (y + 1) * 320));
        }
        // One-screen tab column at 16:9 is identical whether HUD is at edges or in middle.
        const layout = tabLayout({
          width: 1920,
          height: 1080,
          dpr: 1,
          touch: true,
          count: pagePanels.panels.length + 1,
          picture: { left: 0, right: 1920, gamePx: 3 },
          inset: pagePanels.oneScreenTabs?.inset ?? 0,
          side: pagePanels.oneScreenTabs?.side,
          top: pagePanels.oneScreenTabs?.top,
        })!;
        const cLeft = Math.floor(layout.x / 3);
        const cRight = Math.ceil((layout.x + layout.side) / 3);
        const cTop = Math.floor(Math.min(...layout.ys) / 3);
        const cBot = Math.ceil((Math.max(...layout.ys) + layout.side) / 3);
        for (let y = cTop; y < cBot; y++) {
          assert.deepEqual(
            edgePixels.subarray(y * 640 + cLeft, y * 640 + cRight),
            midPixels.subarray(y * 640 + cLeft, y * 640 + cRight),
            `${version} ${pw}: one-screen tabs clear at row ${y}`,
          );
        }
        view.viewWidth = 640;
        view.viewHeight = 400;

        m.restore(snap);
        await checkPanels(m, `${version} ${pw}`);
        totalPanelChecks++;
      }

      // By buttons on from the same moment: every object that wakes on the walk.
      walked.restore(snap);
      const check = new MarginCheck(walked);
      for (const [frames, buttons] of levelWalk(pw)) {
        walked.setButtons(0, buttonMask(buttons));
        for (let f = 0; f < frames; f++) check.runFrame(walkView);
      }
      assert.deepEqual(check.faults, [], `${version} ${pw}: objects missing, twice or back again in the margins`);
      assert.equal(check.doubled.size, 0, `${version} ${pw}: extra sprites over the game's own`);
      const types = [...check.woken.keys()].map((t) => t.toString(16)).sort();
      console.log(`${version} ${pw}: ${check.ways} | ${types.join(" ") || "nothing woke in the margins"}`);
      for (const n of check.woken.values()) totalWoken += n;
      totalPieces += check.pieces;
    }
    if (level < firstLevel || level - world.passwords.length >= lastLevel) continue;
    console.log(`${version} | ${world.name}: levels up to ${level} OK (sum extraMax=${worldExtra})`);
  }
  console.log(
    `${version}: ALL ${totalLevels} levels passed, ${totalPanelChecks} world panel/HUD checks passed, sum extraMax=${totalExtra}, ` +
      `${totalWoken} waking objects and ${totalPieces} pieces compared`,
  );
}
