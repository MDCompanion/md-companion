// Keeps the places of the status panels in a bigger picture steady through frames in which the
// game is part-way through drawing or erasing a box. Pure: arrays in, arrays out.
//
// The renderer (render.ts) decides at the top of each frame, from plane B as it stands then, which
// cells belong to which panel and where each panel goes (to an edge, or the middle). But the game
// draws and erases its boxes a few cells at a time, during the picture: a frame can begin with a
// row of a box half erased, which joins two panels into one that then belongs in the middle, or
// with a list cleared that is drawn again further down the same frame.
// Taken as it stands, such a frame moves a panel for one frame or drops
// one. So the decision is checked against the last one, cell by cell:
//   - a panel whose cells already had a place, all the same as the new one, takes the new decision
//     at once, with any cells it has gained (a list that grew by a row);
//   - otherwise a cell takes its new place only once the same place has come two frames in a row;
//     until then it keeps the place it had if it was a panel cell in the last frame too, and is
//     otherwise not drawn for that frame (a box appearing shows a frame later than on the console
//     instead of in a wrong place);
//   - a cell that had a place and is not a panel cell in this frame keeps its place for one frame
//     (what the game draws there later in the frame then lands where it belongs).
// If the places still differ from the new decision after a few frames in a row, the new decision
// is taken as it is, so a screen that keeps changing is never held back for long.

/** A cell that is not part of any panel. */
export const NO_PLACE = -1;
/** Frames in a row the places may differ from the new decision before it is taken as it is. */
export const HOLD_LIMIT = 3;

/** One number for a panel's move (dx, dy in pixels, each within +-4095). */
export function placeKey(dx: number, dy: number): number {
  return ((dx + 4096) << 13) | (dy + 4096);
}
export function placeDx(key: number): number {
  return (key >> 13) - 4096;
}
export function placeDy(key: number): number {
  return (key & 0x1fff) - 4096;
}

export class PanelHold {
  /** The places used in the last frame, per cell. */
  private readonly shown: Int32Array;
  /** The places the renderer decided in the last frame, per cell. */
  private readonly decided: Int32Array;
  private readonly next: Int32Array;
  private readonly wanted: Int32Array;
  private readonly known = new Uint8Array(256);
  private readonly moved = new Uint8Array(256);
  private fresh = true;
  private differing = 0;

  constructor(cells: number) {
    this.shown = new Int32Array(cells).fill(NO_PLACE);
    this.decided = new Int32Array(cells).fill(NO_PLACE);
    this.next = new Int32Array(cells);
    this.wanted = new Int32Array(cells);
  }

  /** Starts again from the next decision, taken as it is (a new scene, a new picture size, a loaded state). */
  reset(): void {
    this.fresh = true;
  }

  /**
   * This frame's decision: `group` per cell (0: not a panel cell; 1 to `groups`) and each
   * group's place (`keys[g]`, from placeKey). Returns the place to use for each cell (NO_PLACE:
   * draw nothing there). The array returned is reused by the next call.
   */
  settle(group: Uint8Array, groups: number, keys: ArrayLike<number>): Int32Array {
    const n = group.length;
    const wanted = this.wanted;
    for (let c = 0; c < n; c++) wanted[c] = group[c] ? keys[group[c]] : NO_PLACE;
    const shown = this.shown;
    const decided = this.decided;
    const next = this.next;
    if (this.fresh) {
      this.fresh = false;
      this.differing = 0;
      shown.set(wanted);
      decided.set(wanted);
      next.set(wanted);
      return next;
    }
    // Which panels already had places, and whether any of those places differs from the new one.
    const known = this.known;
    const moved = this.moved;
    known.fill(0, 0, groups + 1);
    moved.fill(0, 0, groups + 1);
    for (let c = 0; c < n; c++) {
      const g = group[c];
      if (g === 0 || shown[c] === NO_PLACE) continue;
      known[g] = 1;
      if (shown[c] !== wanted[c]) moved[g] = 1;
    }
    let differs = false;
    for (let c = 0; c < n; c++) {
      const g = group[c];
      let place: number;
      if (g !== 0) {
        if (known[g] && !moved[g]) place = wanted[c];
        else if (decided[c] === wanted[c])
          place = wanted[c]; // the same two frames in a row
        else if (decided[c] !== NO_PLACE)
          place = shown[c]; // the place it had while it was part of a panel
        else place = NO_PLACE; // new here: nothing this frame rather than something in a wrong place
      } else {
        place = shown[c] !== NO_PLACE && decided[c] !== NO_PLACE ? shown[c] : NO_PLACE;
      }
      next[c] = place;
      if (place !== wanted[c]) differs = true;
    }
    if (differs && ++this.differing > HOLD_LIMIT) {
      next.set(wanted);
      differs = false;
    }
    if (!differs) this.differing = 0;
    decided.set(wanted);
    shown.set(next);
    return next;
  }
}
