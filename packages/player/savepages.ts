// The menu's save pages: All states (one step into Game), one slot's page, and the autosaves.
// Save state, Load state, State slot and Undo are Game's own rows (pages.ts).

import { AUTOSAVE_CHOICES } from "./autosave.ts";
import { OFF_ON } from "./choices.ts";
import { savedWhen } from "./menu.ts";
import type { MenuItem, MenuPage } from "./menu.ts";
import { OTHER_COPY_PAUSED, OTHER_COPY_TAG } from "./othercopy.ts";
import { gallerySlots, newestSlot } from "./states.ts";
import { pageHelpers } from "./pagekit.ts";
import type { PageView } from "./pagekit.ts";

export function allStatesPage(id: string, v: PageView): MenuPage {
  const { settings, slots, slotWhen, autos, exitInfo } = v;
  const { slotThumb, choice } = pageHelpers(v);
  // Saved slots and one free choice, the current and the newest marked. Choosing one
  // makes it the current slot and offers Save state and Load state on it.
  const newest = newestSlot(slots);
  const items: MenuItem[] = [];
  for (const n of gallerySlots(slots, Number(settings.slot))) {
    const when = slotWhen(n);
    const other = slots.some((s) => s.slot === n && s.other);
    const marks = [String(n) === settings.slot ? "Current" : "", n === newest ? "Newest" : "", other ? OTHER_COPY_TAG : ""]
      .filter(Boolean)
      .join(" · ");
    items.push({
      id: `slot${n}`,
      label: `Slot ${n}`,
      kind: "action",
      detail: when ?? "Empty",
      tag: marks || undefined,
      thumb: slotThumb(n),
      hint: when ? "Load or replace this state." : "Save here.",
    });
  }
  // The Exit state and Autosave under the slots, apart from them.
  const exitWhen = exitInfo.savedAt !== null ? savedWhen(exitInfo.savedAt, new Date()) : null;
  items.push({
    id: "exitstate",
    label: "Exit state",
    kind: "action",
    detail: exitWhen ?? "Empty",
    tag: exitInfo.other ? OTHER_COPY_TAG : undefined,
    disabled: !exitWhen,
    thumb: !exitWhen ? "none" : exitInfo.thumb ? `/save/exitthumb?t=${exitInfo.savedAt}` : "",
    hint: "Saved when you leave if Auto save state on exit is enabled.",
  });
  items.push({
    id: "autos",
    label: "Autosave",
    kind: "page",
    detail: autos.length ? savedWhen(autos[0].savedAt, new Date()) : "",
    hint: "Set the interval or load one of the last 3 autosaves.",
  });
  // Leaving and coming back: the Exit state's two settings, then every game's saves in one file.
  items.push(
    {
      ...choice(
        "exitsave",
        "Auto save state on exit",
        OFF_ON,
        "Save when you leave the game or quit the app. Your 12 slots stay separate.",
      ),
      group: "Exit and resume",
    },
    choice("exitload", "Auto load state on start", OFF_ON, "Resume from the Exit state next time."),
  );
  // The Saves page (packages/standalone/boot.ts): an import with no game running, so nothing writes over it.
  if (v.place.canChangeGame)
    items.push({
      id: "savesio",
      label: "Saves",
      kind: "action",
      hint: "Closes this game to export or import saves for all games. Save first or you may lose progress.",
    });
  return { id, title: "All states", items };
}

export function slotPage(id: string, v: PageView): MenuPage {
  const { settings, slotWhen } = v;
  const { slotThumb } = pageHelpers(v);
  const when = slotWhen(settings.slot);
  return {
    id,
    title: `Slot ${settings.slot}`,
    items: [
      {
        id: "save",
        label: "Save state",
        kind: "action",
        detail: when ? `over ${when}` : "",
        thumb: slotThumb(settings.slot),
        hint: when ? "Replaces this state. Undo save state restores it." : "Save in this empty slot.",
      },
      {
        id: "load",
        label: "Load state",
        kind: "action",
        detail: when ?? "Empty",
        disabled: !when,
        hint: "Undo load state takes you back.",
      },
      { id: "back", label: "Back", kind: "action" },
    ],
  };
}

export function autosavesPage(id: string, v: PageView): MenuPage {
  const { autos, autosaveOk } = v;
  const { choice } = pageHelpers(v);
  // Autosave: apart from the twelve slots. How often (or that it waits), then the autosaves there are, newest first.
  const paused = !!v.autosavePaused && v.settings.autosave !== "0";
  const often = choice(
    "autosave",
    "How often",
    AUTOSAVE_CHOICES,
    autosaveOk
      ? "Keeps the last 3 autosaves separately from your 12 slots and the game's own saves."
      : "How often a save state is made while you play. Off in this test mode (?dev= or ?bg=1): add &autosave=1 to the address to allow it.",
  );
  const items: MenuItem[] = paused ? [] : [often];
  for (const a of autos) {
    items.push({
      id: `auto${a.auto}`,
      label: "Load autosave",
      kind: "action",
      detail: savedWhen(a.savedAt, new Date()),
      tag: a.other ? OTHER_COPY_TAG : undefined,
      thumb: a.thumb ? `/save/autothumb${a.auto}?t=${a.savedAt}` : "",
      hint: "Undo load state takes you back.",
    });
  }
  const body = `${paused ? `<p>${OTHER_COPY_PAUSED}</p>` : ""}${autos.length ? "" : "<p>No autosave yet.</p>"}`;
  return { id, title: "Autosave", body, items };
}
