// The "Track" checkbox on a Map panel's top row, and the choice it keeps (per game, in the
// browser's storage, like the other map choices). Checked (the default) is the map's own behaviour:
// it goes back to the party as the party moves. Unchecked leaves the map where the player put it.

export interface SnapToParty {
  /** The labelled checkbox, to put on the map's top row. */
  el: HTMLLabelElement;
  /** Whether the map snaps back to the party (checked). */
  on(): boolean;
}

const keyOf = (game: string) => `sfp.${game}.snap-to-party`;

/** The kept choice for a game: true unless the player turned it off. */
export function snapKept(game: string): boolean {
  try {
    return localStorage.getItem(keyOf(game)) !== "off";
  } catch {
    return true;
  }
}

/** Builds the checkbox for `game`; `changed` runs after a click (to draw again). */
export function snapToParty(game: string, changed: () => void = () => {}): SnapToParty {
  const el = document.createElement("label");
  el.className = "snap-party";
  el.style.cssText = "display:inline-flex;align-items:center;gap:0.3em;white-space:nowrap;cursor:pointer";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = snapKept(game);
  box.addEventListener("change", () => {
    try {
      localStorage.setItem(keyOf(game), box.checked ? "on" : "off");
    } catch {
      // Storage may be blocked; the choice then lasts until the panel is rebuilt.
    }
    changed();
  });
  el.append(box, "Track");
  return { el, on: () => box.checked };
}
