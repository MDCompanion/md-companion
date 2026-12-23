// The theme's rules stay with their own game. The panel page keeps the styles of every game it has
// shown, so a rule that matched any themed panel (a capitals-only game's upper-casing, say) would
// reach the next game's panels too, and a game with small letters would show only capitals.

import assert from "node:assert/strict";
import { test } from "node:test";
import { panelStyle } from "../panelstyle.ts";
import type { PanelStyleText } from "../panelstyle.ts";

const facts = { charOf: (code: number) => String.fromCharCode(code) };
const text = (extra?: PanelStyleText["extraCss"]): PanelStyleText => ({
  bodyMm: 5,
  headMm: 6,
  heads: ["h3"],
  muted: [".note"],
  buttons: ["button"],
  ...(extra ? { extraCss: extra } : {}),
});

/** Every selector of a style sheet that hangs off the theme's mark. */
function themed(css: string): string[] {
  return [...css.matchAll(/([^{}]+)\{/g)]
    .flatMap((m) => m[1]!.split(","))
    .map((s) => s.trim())
    .filter((s) => s.includes("gs-on"));
}

test("each game's theme rules name that game, so another game's rules never reach its panels", () => {
  const capitals = panelStyle(
    "capitals-game",
    facts,
    text((on, surface) => `${on}, ${surface} .pp-tabs button { text-transform: uppercase; }`),
  );
  const small = panelStyle("small-letters-game", facts, text());
  for (const [game, style] of [
    ["capitals-game", capitals],
    ["small-letters-game", small],
  ] as const) {
    const selectors = themed(style.css);
    assert.ok(selectors.length > 10, game);
    for (const s of selectors) assert.ok(s.includes(`[data-gs-game="${game}"]`), `${game}: ${s}`);
  }
  // The upper-casing rule is the capitals game's alone.
  const upper = /([^{}]+)\{[^}]*text-transform: uppercase/.exec(capitals.css)![1]!;
  assert.ok(!upper.includes("small-letters-game"));
  assert.ok(!small.css.includes("uppercase"));
});
