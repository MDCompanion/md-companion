// Which games the chooser lists and tags: invented modules, no ROM. Every game is listed; the
// ones with a feature of their own (hasOwnFeatures) carry a small tag (copies.ts, featureTag).

import { test } from "node:test";
import assert from "node:assert/strict";
import type { GameModule, HouseRule } from "../../machine/src/game.ts";
import { CATALOGUE, GAMES, hasOwnFeatures } from "../index.ts";
import type { KnownGame } from "../index.ts";
import type { FoundGame } from "../library.ts";
import { chooserEntries, pageFor } from "../../player/routes.ts";
import { chooserPage } from "../../player/chooser.ts";
import { featureTag } from "../copies.ts";

const NONE = { support: "supported" as const, version: "US", message: "", size: 0, crc32: "", sha1: "", checksumValid: true };

function mod(over: Partial<GameModule> = {}): GameModule {
  return { id: "invented", title: "Invented", identify: () => ({ ...NONE, support: "not-this-game", version: null }), ...over };
}

function known(game: GameModule, host?: string): KnownGame {
  return { game, path: "invented.ts", exported: "game", ...(host ? { host } : {}) };
}

function found(game: GameModule, host?: string): FoundGame {
  return { known: known(game, host), identity: NONE, path: "", title: game.title };
}

const RULE: HouseRule = { id: "r", label: "R", normal: "N", changed: "C", hint: "A change.", patch: { id: "r", edits: [] } };

test("a wide view, a house rule, or a host is a feature; a catalogue line is not", () => {
  assert.equal(
    hasOwnFeatures(
      known(
        mod({
          wideView: () => {
            throw new Error("not called");
          },
        }),
      ),
    ),
    true,
  );
  assert.equal(hasOwnFeatures(known(mod({ houseRules: [RULE] }))), true);
  assert.equal(hasOwnFeatures(known(mod({ houseRules: [] }))), false);
  assert.equal(hasOwnFeatures(known(mod(), "packages/games/invented/host.ts")), true);
  assert.equal(hasOwnFeatures(known(mod())), false);
  assert.ok(CATALOGUE.length > 0);
  for (const line of CATALOGUE) assert.equal(hasOwnFeatures(line), false, line.game.id);
});

test("the chooser lists every game, tags the ones with a wide view, Tweaks or a companion, and ?all=1 is gone", () => {
  const view = found(
    mod({
      id: "with-view",
      wideView: () => {
        throw new Error("not called");
      },
    }),
  );
  const rules = found(mod({ id: "with-rules", houseRules: [RULE] }));
  const host = found(mod({ id: "with-host" }), "packages/games/invented/host.ts");
  const plain = found(mod({ id: "plain" }));
  const allFour = [view, rules, host, plain];
  const page = pageFor(new URL("http://x/"), null, allFour);
  assert.equal(page.kind, "chooser");
  if (page.kind !== "chooser") return;
  assert.deepEqual(
    page.games.map((g) => g.known.game.id),
    ["plain", "with-host", "with-rules", "with-view"],
    "alphabetical; equal titles by id",
  );
  assert.deepEqual(
    chooserEntries(page.games).map((e) => e.tag),
    ["", "Panels", "Tweaks", "Wide view"],
  );
  const html = chooserPage(chooserEntries(page.games));
  assert.doesNotMatch(html, /all=1|Show every game|No game with extras/);
  const one = pageFor(new URL("http://x/?play=plain"), null, allFour);
  assert.equal(one.kind === "player" && one.game?.known.game.id, "plain");
  // Both a wide view and Tweaks; a copy that gets neither has no tag; the page has no companion.
  const both = known(
    mod({
      wideView: () => {
        throw new Error("not called");
      },
      houseRules: [RULE],
    }),
    "host.ts",
  );
  assert.equal(featureTag(both, true, true), "Wide view + Tweaks + Panels");
  assert.equal(featureTag(both, true, false), "Wide view + Tweaks");
  assert.equal(featureTag(both, false, false), "");
});

test("the modules in this app: those with features of their own and Might and Magic II with its companion are listed, including Shining Force II, Kid Chameleon, Landstalker, Ecco: The Tides of Time, Wonder Boy in Monster World, Ys III, Desert Strike, Jungle Strike, Ecco the Dolphin, Crack Down, Gunstar Heroes, BattleTech, Rolo to the Rescue, Castlevania: Bloodlines, Dune, Warriors of the Eternal Sun, Strider, Rings of Power, Shadowrun, Taz-Mania, QuackShot, Bart vs. the Space Mutants, Tiny Toon Adventures, Gods, Fantastic Dizzy, Aladdin, Beyond Oasis, Starflight, Shining in the Darkness, Sword of Vermilion, Light Crusader, Shining Force, X-Men 2: Clone Wars and Alien 3", () => {
  assert.deepEqual(
    GAMES.filter(hasOwnFeatures).map((g) => g.game.id),
    [
      "phantasy-star-4",
      "phantasy-star-2",
      "phantasy-star-3",
      "gauntlet-4",
      "shinobi-iii",
      "sonic-1",
      "sonic-2",
      "sonic-3-and-knuckles",
      "shining-force-2",
      "kid-chameleon",
      "landstalker",
      "ecco-tides-of-time",
      "wonder-boy-in-monster-world",
      "ys-3",
      "desert-strike",
      "jungle-strike",
      "ecco-the-dolphin",
      "crack-down",
      "gunstar-heroes",
      "might-and-magic-2",
      "battletech",
      "rolo-to-the-rescue",
      "castlevania-bloodlines",
      "dune",
      "dd-warriors-eternal-sun",
      "strider",
      "rings-of-power",
      "shadowrun",
      "taz-mania",
      "quackshot",
      "bart-vs-the-space-mutants",
      "tiny-toon-busters-hidden-treasure",
      "gods",
      "fantastic-dizzy",
      "aladdin",
      "beyond-oasis",
      "shining-in-the-darkness",
      "sword-of-vermilion",
      "light-crusader",
      "aerobiz-supersonic",
      "shining-force",
      "herzog-zwei",
      "x-men-2",
      "alien-3",
      "theme-park",
      "toejam-and-earl",
      "monster-world-4",
      "crusader-of-centy",
      "contra-hard-corps",
      "castle-of-illusion",
      "world-of-illusion",
      "asterix-and-the-great-rescue",
      "the-lost-vikings",
      "golden-axe",
      "golden-axe-2",
      "golden-axe-3",
      "streets-of-rage",
      "thunder-force-2",
      "streets-of-rage-2",
      "thunder-force-3",
      "streets-of-rage-3",
      "starflight",
    ],
  );
  assert.equal(hasOwnFeatures(GAMES.find((g) => g.game.id === "shining-force-2")!), true);
});
