// Spoilers. Reaches game positions only for checks.
export function opening(level: number) {
  const steps: [number, string][] = [
    [300, ""],
    [5, "Start"],
    [195, ""],
  ];
  if (level === 1)
    return steps.concat([
      [5, "Start"],
      [295, ""],
    ]);
  const tap = (key: string, n = 5, wait = 9) => steps.push([n, key], [wait, ""]);
  tap("Down", 10, 20);
  tap("Start", 5, 85);
  // Eight columns. A accepts a letter or End in the bottom right.
  let at = 0;
  for (const c of ["", "", "NASHWAN", "COYOTE", "FOXX"][level] + "!") {
    const i = c === "!" ? 39 : c.charCodeAt(0) - 65;
    for (let d = (i % 8) - (at % 8); d; d -= Math.sign(d)) tap(d > 0 ? "Right" : "Left");
    for (let d = (i >> 3) - (at >> 3); d; d -= Math.sign(d)) tap(d > 0 ? "Down" : "Up");
    tap("A");
    at = i;
  }
  steps.push([320, ""]);
  tap("A", 8, 200);
  for (const b of ["Right", "Down", "Right", "Right", "Down", "Right", "Right", "Right"]) tap(b, 8, 22);
  tap("A", 8, 200);
  return steps;
}

// Steps 2 and 5–7. Stop after the respawn, the two drops, the ladder
// and the two jumps respectively. Alternate fire and release while walking.
export function stretch(level: number): [number, string][] {
  const steps: [number, string][] = [];
  function fire(n: number, direction: string) {
    for (let i = 0; i < n; i += 7) steps.push([Math.min(7, n - i), i % 14 ? direction : direction + "+A"]);
  }
  switch (level) {
    case 1:
      steps.push([250, "Right"], [40, "Left"], [140, "Up"], [400, "Right"]);
      break;
    case 2:
      steps.push([90, "Right"], [36, "Up"], [24, "Up+A"]);
      fire(345, "Left");
      break;
    case 3:
      fire(148, "Right");
      fire(160, "Down");
      break;
    case 4:
      fire(50, "Right");
      steps.push([12, "Right+B"]);
      fire(60, "Right");
      steps.push([12, "Right+B"]);
      fire(75, "Right");
      break;
  }
  return steps;
}
