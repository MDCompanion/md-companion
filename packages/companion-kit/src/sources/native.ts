// Memory source for the game running in our own runtime inside the browser page (packages/player).
// The page delivers work-RAM snapshots and events over HTTP (routes.ts, /native/push); this
// class hands them to whoever listens, as any other memory source would. No emulator is involved.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { HookCallback, HookEvent, MemorySource, SnapshotCallback, SourceStatus } from "../memory/source.ts";

export interface NativeDelivery {
  frame: number;
  /** 64 KB of work RAM, or null when this delivery carries events only. */
  ram: Uint8Array | null;
  events: HookEvent[];
}

export class NativeSource implements MemorySource {
  private callbacks: SnapshotCallback[] = [];
  private hookCallbacks: HookCallback[] = [];
  private lastDelivery = 0;
  private lastFrame = 0;
  private frameShift = 0;
  private commands: string[] = [];
  private shotPaths = new Set<string>();

  onSnapshot(cb: SnapshotCallback): void {
    this.callbacks.push(cb);
  }
  onHook(cb: HookCallback): void {
    this.hookCallbacks.push(cb);
  }

  status(): SourceStatus {
    const connected = Date.now() - this.lastDelivery < 3000;
    return { connected, transport: "native", detail: connected ? "own runtime, in this page" : "waiting for the game on this page" };
  }

  /** A command for the page. "shot <path>" asks for a picture of the game screen, written to that path. */
  sendCommand(text: string): boolean {
    const shot = /^shot (.+)$/.exec(text);
    if (shot) this.shotPaths.add(shot[1]);
    this.commands.push(text);
    return true;
  }

  /** Data from the game page. Returns the commands waiting for it. */
  deliver(d: NativeDelivery): string[] {
    this.lastDelivery = Date.now();
    // The game's frame counter starts again after a power cycle, a page reload or a loaded
    // state. Listeners expect frame numbers that only go up, so they are shifted to continue.
    if (d.frame + this.frameShift < this.lastFrame) this.frameShift = this.lastFrame + 1 - d.frame;
    const frame = d.frame + this.frameShift;
    this.lastFrame = frame;
    for (const ev of d.events) {
      const shifted = { ...ev, frame: Math.min(frame, Math.max(0, ev.frame + this.frameShift)) };
      for (const cb of this.hookCallbacks) cb(shifted);
    }
    if (d.ram && d.ram.length === 0x10000) for (const cb of this.callbacks) cb(frame, d.ram);
    const out = this.commands;
    this.commands = [];
    return out;
  }

  /** A picture the page made in answer to a "shot" command. Only paths this host asked for are written. */
  acceptShot(path: string, png: Uint8Array, frame: number): boolean {
    if (!this.shotPaths.delete(path)) return false;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, png);
    const ev: HookEvent = { frame, kind: "shot", fields: { ok: "1" }, data: new Uint8Array(Buffer.from(path, "latin1")) };
    for (const cb of this.hookCallbacks) cb(ev);
    return true;
  }
}
