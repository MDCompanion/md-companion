// Feeding the companion: what the game module's watchers saw, with work RAM every few frames,
// goes to the host (/native/push); its answer may ask for a picture of the console's own screen.

import type { FeedEvent } from "../companion-kit/src/feed.ts";
import { encodeState } from "../machine/src/state.ts";
import type { PlayerState } from "./state.ts";

const OUTBOX_MAX = 10000; // events kept while the host is away

export interface CompanionLinkParts {
  state: PlayerState;
  /** A request to the server, refused once this page is superseded (mountPlayer's `send`). */
  send: (url: string, init: RequestInit) => Promise<Response>;
  log: (text: string) => void;
}

export function companionLink({ state, send, log }: CompanionLinkParts) {
  let outbox: FeedEvent[] = [];
  let dropLogged = false; // one log line per absence of the host, not one per delivery
  let sending = false;

  let plainWaiters: ((picture: ImageData | null) => void)[] = [];
  /**
   * A picture of the console's own screen (320 or 256 by 224, or by 240), as PNG bytes. In a bigger view
   * the panels are not where the console has them, so the next frame is drawn the console's way
   * for this (and not shown), and the view goes back to what it was.
   */
  const screenPng = async (): Promise<Uint8Array<ArrayBuffer> | null> => {
    if (!state.machine) return null;
    const picture: ImageData | null = await new Promise((done) => {
      plainWaiters.push(done);
      setTimeout(() => done(null), 3000); // paused or stopped: give up
    });
    if (!picture) return null;
    const small = document.createElement("canvas");
    small.width = picture.width;
    small.height = picture.height;
    small.getContext("2d")!.putImageData(picture, 0, 0);
    const blob: Blob | null = await new Promise((done) => small.toBlob(done, "image/png"));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  };

  const push = async (frame: number, ram: Uint8Array | null) => {
    if (sending) return; // the last delivery is still on its way: keep the events for the next one
    sending = true;
    const events = outbox;
    outbox = [];
    try {
      if (state.superseded) return;
      const res = await send("/native/push", { method: "POST", body: encodeState({ frame, ram, events }) });
      if (res.status >= 500) throw new Error(`push failed: ${res.status}`); // the host's trouble: kept for the next delivery
      if (!res.ok) return; // the host answered and will not take them (no companion there now): dropped, not piled up
      dropLogged = false;
      const answer = await res.json();
      for (const command of answer.commands as string[]) {
        const shot = /^shot (.+)$/.exec(command);
        if (!shot) continue;
        const png = await screenPng();
        if (png) await send(`/native/shot?frame=${frame}&path=${encodeURIComponent(shot[1])}`, { method: "POST", body: png });
      }
    } catch {
      outbox = events.concat(outbox); // the host is away: try again with the next delivery
      if (outbox.length > OUTBOX_MAX) {
        if (!dropLogged) log(`companion events: the oldest beyond ${OUTBOX_MAX} dropped (the host has been away)`);
        dropLogged = true;
        outbox = outbox.slice(-OUTBOX_MAX);
      }
      if (state.feed) state.feed.resend();
    } finally {
      sending = false;
    }
  };

  return {
    push,
    /** Keeps this frame's events for the next delivery. */
    queue: (events: FeedEvent[]) => {
      outbox.push(...events);
    },
    /** Whether a delivery is still on its way. */
    busy: () => sending,
    /** Whether someone waits for the next frame drawn the console's way (screenPng). */
    wantsPlain: () => plainWaiters.length > 0,
    /** Hands that frame to everyone waiting for it; `picture` makes each one's copy, or says there is none. */
    givePlain: (picture: () => ImageData | null) => {
      const waiters = plainWaiters;
      plainWaiters = [];
      for (const done of waiters) done(picture());
    },
  };
}
