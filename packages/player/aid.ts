// Where the map aid's marks go on the picture (exits and keys of the room the player is in).

export interface AidMark {
  x: number;
  y: number;
  kind: "exit" | "key";
  /** True when the target is inside the picture: a marker there, rather than an arrow at the edge. */
  inside: boolean;
}

/**
 * Where each aid target is drawn. One per kind. An outside target becomes a point on the
 * picture's edge, on the line from the picture's middle toward it.
 */
export function aidPlacement(width: number, height: number, targets: { x: number; y: number; kind: "exit" | "key" }[]): AidMark[] {
  const seen = new Set<string>();
  const out: AidMark[] = [];
  const cx = width / 2;
  const cy = height / 2;
  const inset = Math.max(0, Math.min(8, Math.floor(width / 2) - 1, Math.floor(height / 2) - 1));
  for (const target of targets) {
    if (seen.has(target.kind)) continue;
    seen.add(target.kind);
    const inside = target.x >= 0 && target.y >= 0 && target.x < width && target.y < height;
    if (inside) {
      out.push({ x: target.x, y: target.y, kind: target.kind, inside: true });
      continue;
    }
    const dx = target.x - cx;
    const dy = target.y - cy;
    let t = 1;
    if (dx > 0) t = Math.min(t, (width - 1 - inset - cx) / dx);
    else if (dx < 0) t = Math.min(t, (inset - cx) / dx);
    if (dy > 0) t = Math.min(t, (height - 1 - inset - cy) / dy);
    else if (dy < 0) t = Math.min(t, (inset - cy) / dy);
    if (!Number.isFinite(t) || t < 0) t = 0;
    out.push({ x: cx + dx * t, y: cy + dy * t, kind: target.kind, inside: false });
  }
  return out;
}
