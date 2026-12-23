// The helicopter-style arrow drawn on map panels to show the player's place and heading. Browser
// only in use, but it touches nothing beyond the canvas context it is given.

/**
 * The outline of the helicopter's arrow: its tip at (x, y), pointing along `angle` (degrees, 0
 * east, 90 south), `length` long and three quarters as wide, notched at the back. Four points: the
 * tip, one barb, the notch, the other barb.
 */
export function arrowPoints(x: number, y: number, angle: number, length: number): [number, number][] {
  const a = (angle * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const half = length * 0.375;
  // `back` along the arrow from the tip, `side` across it.
  const point = (back: number, side: number): [number, number] => [x - back * cos - side * sin, y - back * sin + side * cos];
  return [[x, y], point(length, half), point(length * 0.7, 0), point(length, -half)];
}

/** The helicopter on the map: a black arrow with a thin light edge, so that it shows over dark sea and light land alike. */
export function drawArrow(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, length: number): void {
  const points = arrowPoints(x, y, angle, length);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (const [px, py] of points.slice(1)) ctx.lineTo(px, py);
  ctx.closePath();
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#f4f6fa";
  ctx.lineWidth = Math.max(2, Math.round(length / 7));
  ctx.stroke();
  ctx.fillStyle = "#000000";
  ctx.fill();
  ctx.restore();
}
