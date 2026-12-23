// The menu's save pages: All states (one step into Game), one slot's page, and the autosaves.
// Save state, Load state, State slot and Undo are Game's own rows (pages.ts).

import { AUTOSAVE_CHOICES } from "./autosave.ts";
import { OFF_ON } from "./choices.ts";
import { savedWhen } from "./menu.ts";
import type { MenuItem, MenuPage } from "./menu.ts";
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
    const marks = [String(n) === settings.slot ? "Current" : "", n === newest ? "Newest" : ""].filter(Boolean).join(" · ");
    items.push({
      id: `slot${n}`,
      label: `Slot ${n}`,
      kind: "action",
      detail: when ?? "Empty",
      tag: marks || undefined,
      thumb: slotThumb(n),
      hint: when ? "Save over it or load it." : "Empty: save to it.",
    });
  }
  // The Exit state and Autosave under the slots, apart from them.
  const exitWhen = exitInfo.savedAt !== null ? savedWhen(exitInfo.savedAt, new Date()) : null;
  items.push({
    id: "exitstate",
    label: "Exit state",
    kind: "action",
    detail: exitWhen ?? "Empty",
    disabled: !exitWhen,
    thumb: !exitWhen ? "none" : exitInfo.thumb ? `/save/exitthumb?t=${exitInfo.savedAt}` : "",
    hint: "Made when you leave the game, if Auto save state on exit is on.",
  });
  items.push({
    id: "autos",
    label: "Autosave",
    kind: "page",
    detail: autos.length ? savedWhen(autos[0].savedAt, new Date()) : "",
    hint: "A save state made every few minutes (the last 3 are kept). Set how often, or load one.",
  });
  // Leaving and coming back: the Exit state's two settings, then every game's saves in one file.
  items.push(
    {
      ...choice(
        "exitsave",
        "Auto save state on exit",
        OFF_ON,
        "Save an Exit state when you leave the game or the app. The twelve slots are untouched.",
      ),
      group: "Leaving and coming back",
    },
    choice("exitload", "Auto load state on start", OFF_ON, "Resume from the Exit state when you start this game again."),
  );
  // The Saves page (packages/standalone/boot.ts): an import with no game running, so nothing writes over it.
  if (v.place.canChangeGame)
    items.push({
      id: "savesio",
      label: "Export or import saves",
      kind: "action",
      hint: "Every game's saves, states and settings in one file, for a backup or another device. Leaves this game: unsaved progress will be lost.",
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
        hint: `Save to slot ${settings.slot}${when ? ", over what it holds (Undo save state brings that back)" : ""}.`,
      },
      {
        id: "load",
        label: "Load state",
        kind: "action",
        detail: when ?? "Empty",
        disabled: !when,
        hint: `Load slot ${settings.slot}. Undo load state takes you back.`,
      },
      { id: "back", label: "Back", kind: "action" },
    ],
  };
}

export function autosavesPage(id: string, v: PageView): MenuPage {
  const { autos, autosaveOk } = v;
  const { choice } = pageHelpers(v);
  // Autosave: apart from the twelve slots. How often, then the autosaves there are, newest first.
  const items: MenuItem[] = [
    choice(
      "autosave",
      "How often",
      AUTOSAVE_CHOICES,
      autosaveOk
        ? "How often a save state is made while you play. The last 3 are kept; the twelve slots and the game's own saves are untouched."
        : "How often a save state is made while you play. Off in this test mode (?dev= or ?bg=1): add &autosave=1 to the address to allow it.",
    ),
  ];
  for (const a of autos) {
    items.push({
      id: `auto${a.auto}`,
      label: "Load autosave",
      kind: "action",
      detail: savedWhen(a.savedAt, new Date()),
      thumb: a.thumb ? `/save/autothumb${a.auto}?t=${a.savedAt}` : "",
      hint: "Load this autosave. Undo load state takes you back.",
    });
  }
  return { id, title: "Autosave", body: autos.length ? "" : "<p>No autosave yet.</p>", items };
}
