// Which member should be healed.
// A member at 0 is not healed here: this action does not restore a member who is already down.

/**
 * The index of the member furthest under the line, or -1. The line is `below`, or `share` of that
 * member's maximum when that is higher (share 0 keeps the fixed line only).
 * A member whose current points are already their maximum is skipped.
 */
export function healTarget(current: number[], maximum: number[], below: number, share = 0): number {
  let found = -1;
  for (let i = 0; i < current.length; i++) {
    const max = maximum[i] ?? 0;
    const hp = current[i] ?? 0;
    const line = Math.max(below, max * share);
    if (max <= 0 || hp <= 0 || hp >= line || hp >= max) continue;
    if (found < 0 || hp < current[found]) found = i;
  }
  return found;
}
