// What is kept beside the game's own saves, written by itself every few seconds: the cartridge's
// save memory (/save/battery), the playthrough tag of each of the game's save slots (/save/tags),
// and what a game's wide-view rules remember (/save/view per playthrough, /save/viewcart).

import type { WideViewRules } from "../machine/src/game.ts";
import type { PlayerState, SaveRecords } from "./state.ts";

export interface RecordsParts {
  state: PlayerState;
  records: SaveRecords;
  send: (url: string, init: RequestInit) => Promise<Response>;
  fetchBytes: (url: string) => Promise<Uint8Array<ArrayBuffer> | null>;
  /** Save files the player chose to play without: never written. */
  unreadable: Set<string>;
  log: (text: string) => void;
  warnSave: () => void;
  warnRead: () => void;
  savedOk: () => void;
}

export function saveRecords({ state, records, send, fetchBytes, unreadable, log, warnSave, warnRead, savedOk }: RecordsParts) {
  // The game's own save slots and the companion's playthroughs. A game module's watcher says when
  // the game wrote a slot or read one back to start from it (an event "save_slot" with fields
  // slot and op); the slot then takes the current playthrough's tag, or the playthrough becomes
  // the slot's. The tags are kept beside the cartridge's save memory (/save/tags).
  let slotAwaitingTag = -1;
  const slotEvent = (fields: Record<string, string>) => {
    const slot = Number(fields.slot);
    if (!state.feed || !Number.isInteger(slot) || slot < 0 || slot > 15) return;
    if (fields.op === "saved") {
      if (state.feed.tag && !state.feed.settling) {
        records.slotTags[slot] = state.feed.tag;
        records.slotTagsDirty = true;
        if (state.machine) state.machine.batteryDirty = true; // so that the tags are written with it
      } else slotAwaitingTag = slot;
    } else if (fields.op === "loaded") {
      const tag = records.slotTags[slot];
      if (tag) state.feed.adopt(tag);
      else slotAwaitingTag = slot; // a slot from before tags: it takes whatever this game is given
    }
    log(`game save slot ${slot} ${fields.op}`);
  };
  setInterval(() => {
    if (slotAwaitingTag >= 0 && state.feed && state.feed.tag && !state.feed.settling) {
      records.slotTags[slotAwaitingTag] = state.feed.tag;
      slotAwaitingTag = -1;
      records.slotTagsDirty = true;
      if (state.machine) state.machine.batteryDirty = true;
    }
  }, 1000);
  /**
   * Writes under way. A write marks its data as clean before the file is in place, so a second call
   * (the timer a moment before Change game) finds nothing to do and returns at once: leaving the page
   * must wait for these, or the write is cut off.
   */
  const writing = new Set<Promise<unknown>>();
  const tracked = <T>(job: Promise<T>): Promise<T> => {
    writing.add(job);
    const done = () => void writing.delete(job);
    job.then(done, done);
    return job;
  };
  const writesDone = async () => {
    while (writing.size > 0) await Promise.allSettled([...writing]);
  };

  // Capture before a load or rewind can replace the machine. Retry those bytes, never the restored battery.
  const pending = new Map<string, Uint8Array<ArrayBuffer>>();
  let sending: Promise<void> | null = null;
  const drain = async () => {
    // Other timers can enqueue or replace bytes during a PUT. Try each payload once per pass.
    const failed = new Set<Uint8Array>();
    while (pending.size && !state.superseded && !unreadable.size) {
      const next = [...pending].find(([url, body]) => !failed.has(body) && (url !== "/save/tags" || !pending.has("/save/battery")));
      if (!next) break;
      const [url, body] = next;
      const res = await send(url, { method: "PUT", body }).catch(() => null);
      if (!res?.ok) {
        failed.add(body);
        continue;
      }
      if (pending.get(url) === body) pending.delete(url);
    }
    if (!pending.size) savedOk();
    else if ([...pending.values()].some((body) => failed.has(body))) warnSave();
  };
  const retry = () => (sending ??= tracked(drain().finally(() => (sending = null))));
  const saveBattery = async () => {
    if (state.superseded || state.rewinding || unreadable.size) return;
    if (state.machine?.battery && state.machine.batteryDirty) {
      pending.set("/save/battery", state.machine.battery.slice());
      state.machine.batteryDirty = false;
    }
    if (records.slotTagsDirty) {
      pending.set("/save/tags", new TextEncoder().encode(JSON.stringify(records.slotTags)));
      records.slotTagsDirty = false;
    }
    if (pending.size) await retry();
  };
  setInterval(() => void saveBattery(), 2000);

  // What a game's wide-view rules remember for each playthrough (which parts of each map have
  // been shown) is kept beside the saves, one small file per playthrough (/save/view). The rules
  // hold one playthrough's record at a time: when the playthrough changes (a new game, a saved
  // state of another one) its own record is fetched; what is new is written every few seconds.
  // Squares only: the record holds nothing of any map's contents.
  let viewTag: string | null = null;
  let viewRules: WideViewRules | null = null;
  let viewReading = false; // the record of a new playthrough is on its way: nothing is written meanwhile
  const syncViewRecord = () => tracked(syncViewRecordNow());
  const syncViewRecordNow = async () => {
    const rules = state.wideView;
    if (!rules || !rules.load || !rules.save || !state.feed || state.superseded || state.rewinding || unreadable.size) return;
    const tag = state.feed.tag;
    if (state.feed.settling || !/^[A-Za-z0-9_-]{1,64}$/.test(tag)) return; // no playthrough yet (the title, the first moments of a new game)
    if (viewReading) return;
    if (tag !== viewTag || rules !== viewRules) {
      // What the rules still hold belongs to the old playthrough: it is written under the old tag first.
      viewReading = true;
      if (viewTag && viewRules === rules && rules.dirty) {
        pending.set(`/save/view?tag=${viewTag}`, new TextEncoder().encode(rules.save()));
        await retry();
      }
      viewTag = tag;
      viewRules = rules;
      let bytes: Uint8Array | null;
      try {
        const url = `/save/view?tag=${tag}`;
        bytes = pending.get(url) ?? (await fetchBytes(url));
      } catch (e) {
        // Not "nothing kept yet": the record is read again next time, and nothing is written over it until then.
        log(`${e}`);
        if (viewTag === tag) viewTag = null;
        warnRead();
        return;
      } finally {
        viewReading = false;
      }
      if (viewTag === tag && viewRules === rules) rules.load(bytes ? new TextDecoder().decode(bytes) : null);
      return;
    }
    if (rules.dirty) {
      pending.set(`/save/view?tag=${tag}`, new TextEncoder().encode(rules.save()));
      await retry();
    }
  };
  setInterval(() => void syncViewRecord(), 2000);

  // What the rules keep beside the cartridge's save memory (one small file, /save/viewcart):
  // written a moment after the rules have something new (a save of the game's own). Numbers only.
  const syncViewCartridge = () => tracked(syncViewCartridgeNow());
  const syncViewCartridgeNow = async () => {
    const rules = state.wideView;
    if (state.superseded || state.rewinding || unreadable.size) return;
    if (rules && rules.cartridgeSave && rules.cartridgeDirty) {
      records.viewCartText = rules.cartridgeSave();
      records.viewCartDirty = true;
    }
    if (!records.viewCartDirty || records.viewCartText === null || unreadable.has("/save/viewcart")) return;
    records.viewCartDirty = false;
    pending.set("/save/viewcart", new TextEncoder().encode(records.viewCartText));
    await retry();
  };
  setInterval(() => void syncViewCartridge(), 2000);
  /** Everything kept beside the game's own saves is written now: used when leaving the game. */
  const flushSaves = async () => {
    await writesDone(); // a write under way is finished (or has failed, and is then tried again below) first
    await saveBattery();
    await syncViewCartridge();
    await syncViewRecord();
    await writesDone();
  };
  return { slotEvent, saveBattery, syncViewRecord, flushSaves, hasPending: () => pending.size > 0 };
}
