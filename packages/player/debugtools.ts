// The page's parts on `window`, for the developer tools and automated checks: only at a test
// address (autosave.ts, debugAddress). Reading the drawn picture back, the check of the map drawn
// by the GPU, the rewind history and what autosave goes by.

import { wideRenderer } from "../wideview/render.ts";
import type { playerDisplay } from "./display.ts";
import type { AutoInfo } from "./autosave.ts";
import type { RewindHistory } from "./rewind.ts";
import type { AutosaveClock, PlayerState } from "./state.ts";

export interface DebugParts {
  state: PlayerState;
  settings: Record<string, string>;
  clock: AutosaveClock;
  history: RewindHistory;
  display: ReturnType<typeof playerDisplay>;
  /** Where a frame's sound is drained to when a check runs one. */
  audioL: Float32Array;
  audioR: Float32Array;
  atTitle: () => boolean;
  autos: () => AutoInfo[];
  autosaveOk: boolean;
  autosaving: () => boolean;
}

export function debugTools(debug: Record<string, unknown>, parts: DebugParts): void {
  const { state, settings, clock, history, display, audioL, audioR, atTitle, autos, autosaveOk, autosaving } = parts;
  const { glCanvas, present, presentMode, chipFrame, chipLine, chipMap, chipWanted, showFrame, syncCanvas } = display;
  // Read the drawn picture back, time the drawing, lose the context.
  debug.sfPresent = {
    mode: presentMode,
    presenter: present,
    readBack: () =>
      present && presentMode() === "gl" ? { width: glCanvas.width, height: glCanvas.height, pixels: present.readBack() } : null,
    bench: (frames = 120) =>
      present && state.machine && presentMode() === "gl"
        ? present.bench(state.machine.renderer!.pixels, state.machine.renderer!.outWidth, state.machine.renderer!.outHeight, frames)
        : null,
    lose: () => present && present.gl.getExtension("WEBGL_lose_context"),
  };
  // `check` runs one frame with the software picture of the GPU's
  // pixels kept beside it, shows it, reads the composed picture back and counts the pixels that differ.
  debug.sfChip = {
    map: chipMap,
    on: chipFrame,
    status: chipLine,
    // Runs `frames` frames at once with these buttons held (a mask as Genesis.setButtons takes), not shown.
    walk: (frames: number, buttons = 0) => {
      if (!state.machine) return null;
      const m = state.machine;
      for (let f = 0; f < frames; f++) {
        if (state.wideView) state.wideView.beforeFrame();
        wideRenderer(m)!.chip = chipWanted() ? chipMap : null;
        m.setButtons(0, buttons);
        m.runFrame();
        if (m.sound) m.sound.drain(audioL, audioR);
      }
      syncCanvas();
      showFrame();
      return { frame: m.frame, scene: state.wideView ? state.wideView.scene : "", chip: chipFrame() };
    },
    // Times `frames` frames run and shown one after another, each draw waited for (a 1 x 1 read): ms per frame.
    bench: (frames: number, buttons: number, gpu: boolean) => {
      if (!state.machine || !present) return null;
      const m = state.machine;
      const before = settings.gpu;
      const waited = present.finishEachDraw;
      settings.gpu = gpu ? "on" : "off";
      present.finishEachDraw = true;
      let work = 0;
      let shown = 0;
      let chipFrames = 0;
      let mapFrames = 0;
      let sentPixels = 0;
      const uploads = present.chip ? { ...present.chip.uploads } : null;
      for (let f = -30; f < frames; f++) {
        const t0 = performance.now();
        if (state.wideView) state.wideView.beforeFrame();
        wideRenderer(m)!.chip = chipWanted() ? chipMap : null;
        m.setButtons(0, f % 240 < 120 ? buttons : buttons ^ (buttons & 3 ? 3 : 12)); // there and back
        m.runFrame();
        if (m.sound) m.sound.drain(audioL, audioR);
        const t1 = performance.now();
        syncCanvas();
        showFrame();
        const t2 = performance.now();
        if (f < 0) continue; // warm-up
        work += t1 - t0;
        shown += t2 - t1;
        if (wideRenderer(m)!.mapDrawn) mapFrames++;
        if (chipFrame()) {
          chipFrames++;
          sentPixels += present.chip!.sent.overPixels;
        }
      }
      settings.gpu = before;
      present.finishEachDraw = waited;
      const r = m.renderer!;
      const now = present.chip ? present.chip.uploads : null;
      return {
        size: `${r.outWidth}x${r.outHeight}`,
        gpu,
        frames,
        mapFrames,
        chipFrames,
        workMs: +(work / frames).toFixed(3),
        presentMs: +(shown / frames).toFixed(3),
        totalMs: +((work + shown) / frames).toFixed(3),
        softPixelsSentPerFrame: chipFrames ? Math.round(sentPixels / chipFrames) : r.outWidth * r.outHeight,
        tilesSent: now && uploads ? now.tiles - uploads.tiles : 0,
        cellsSent: now && uploads ? now.cells - uploads.cells : 0,
        coloursSent: now && uploads ? now.colours - uploads.colours : 0,
      };
    },
    check: () => {
      if (!state.machine || !present || !chipWanted()) return { error: chipLine() };
      const m = state.machine;
      const r = wideRenderer(m)!;
      chipMap.keepReference = true;
      if (state.wideView) state.wideView.beforeFrame();
      r.chip = chipMap;
      m.runFrame();
      if (m.sound) m.sound.drain(audioL, audioR);
      chipMap.keepReference = false;
      syncCanvas();
      showFrame();
      if (!chipFrame() || !chipMap.reference || !present.chip)
        return {
          error: "the frame was not drawn by the chip",
          scene: state.wideView ? state.wideView.scene : "",
          mapDrawn: r.mapDrawn,
          active: chipMap.active,
        };
      const got = new Uint32Array(present.chip.read().buffer);
      const ref = chipMap.reference;
      const soft = r.pixels;
      let differ = 0;
      let chipPixels = 0;
      let spritePixels = 0;
      const where: string[] = [];
      let minX = 1e9,
        minY = 1e9,
        maxX = -1,
        maxY = -1;
      for (let i = 0; i < got.length; i++) {
        const want = ref[i] !== 0 ? ref[i] : soft[i];
        if (ref[i] !== 0) chipPixels++;
        if (ref[i] !== 0 && soft[i] !== 0) spritePixels++;
        if (got[i] !== want) {
          differ++;
          const x = i % r.outWidth;
          const y = (i / r.outWidth) | 0;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (where.length < 8) where.push(`${x},${y}: got ${got[i].toString(16)} want ${want.toString(16)}`);
        }
      }
      return {
        frame: m.frame,
        width: r.outWidth,
        height: r.outHeight,
        pixels: got.length,
        chipPixels,
        spritePixels,
        differ,
        box: differ ? [minX, minY, maxX, maxY] : null,
        where,
        sent: { ...present.chip.sent },
        uploads: { ...present.chip.uploads },
        frames: present.chip.frames,
      };
    },
  };
  // The rewind history and what it holds.
  debug.sfRewind = { history, stats: () => history.stats(), rewinding: () => state.rewinding };
  // What autosave goes by.
  debug.sfAutosave = () => ({
    allowed: autosaveOk,
    every: settings.autosave,
    playMs: Math.round(clock.playMs),
    frames: clock.frames,
    writing: autosaving(),
    settling: state.feed ? state.feed.settling : null,
    atTitle: atTitle(),
    autos: autos(),
  });
}
