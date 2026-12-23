// A Steam collection ("SEGA Mega Drive and Genesis Classics", its uncompressed ROMs
// folder): what each of its 35 files is taken for. Skipped where the folder is absent.
// Reads the files only; nothing is written.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gameFor } from "../index.ts";
import { candidateFiles, findGamesIn } from "../library.ts";
import { cartridgeImage } from "../romfile.ts";
import { MAIN } from "../shared/localdata.ts";

const FOLDER = join(MAIN, "genesis-roms/steam");
const here = existsSync(FOLDER);

const S = "supported",
  K = "known-unverified",
  U = "unsupported";
/** File name: the game it resolves to and the answer. */
const EXPECTED: Record<string, [string, string]> = {
  "ALEXKIDD_U.68K": ["alex-kidd-enchanted-castle", S],
  "AlienSoldier_Europe.SGD": ["alien-soldier", S],
  "AlienStorm_USA.SGD": ["alien-storm", S],
  "BEYONDOA_E.68K": ["beyond-oasis", S],
  "BEYONDOA_F.68K": ["beyond-oasis", S],
  "BEYONDOA_G.68K": ["beyond-oasis", S],
  "BEYONDOA_J.68K": ["beyond-oasis", S],
  "BEYONDOA_S.68K": ["beyond-oasis", S],
  "BEYONDOA_U.68K": ["beyond-oasis", S],
  "COLUMNS_W.68K": ["columns", S],
  "CrackDown_USA.SGD": ["crack-down", S],
  "ECCO2_U.68K": ["ecco-tides-of-time", S],
  "Gunstar Heroes U.bin": ["gunstar-heroes", S],
  "KIDCHAM_UE.68K": ["kid-chameleon", S],
  "LandStalker_USA.SGD": ["landstalker", S],
  "MonsterLair_JUE.SGD": ["wonder-boy-3-monster-lair", S],
  "MonsterWorld3.SGD": ["wonder-boy-in-monster-world", S],
  "MonsterWorld3_USA.SGD": ["wonder-boy-in-monster-world", S],
  "PhantasyStar2_UE_GreenCrossFix.SGD": ["phantasy-star-2", K],
  "PhantasyStar3_USA.SGD": ["phantasy-star-3", K],
  "PhantasyStar4.SGD": ["phantasy-star-4", K],
  "RISTAR_UE.68K": ["ristar", S],
  "ROBOTNIK_U.68K": ["dr-robotniks-mean-bean-machine", S],
  "SHINING2_U.68K": ["shining-force-2", S],
  "SHININGD_UE.68K": ["shining-in-the-darkness", S],
  "SHININGF_U.68K": ["shining-force", S],
  "SONIC2_W.68K": ["sonic-2", S],
  "SHINOBI3_U.68K": ["shinobi-iii", S],
  "SONICSPI_U.68K": ["sonic-spinball", S],
  "Sonic_Knuckles_wSonic3.bin": ["sonic-3-and-knuckles", S],
  "SONIC_W.68K": ["sonic-1", S],
  "sov.smd": ["sword-of-vermilion", S],
  "SPACEHARRIERII.bin": ["space-harrier-2", S],
  "STREETS2_U.68K": ["streets-of-rage-2", S],
  "TheSuperShinobi_JUE.SGD": ["revenge-of-shinobi", S],
};

test("each file of the Steam collection resolves to its catalogue line or module, with the expected answer", {
  skip: !here && "the Steam folder is not on this computer",
}, () => {
  const names = candidateFiles({ romFolders: [FOLDER] }, FOLDER).map((f) => f.replace(/\\/g, "/").split("/").pop()!);
  assert.deepEqual(names.sort(), Object.keys(EXPECTED).sort(), "the 35 files, all looked at by the library");
  for (const [name, [id, support]] of Object.entries(EXPECTED)) {
    const { known, identity } = gameFor(cartridgeImage(new Uint8Array(readFileSync(join(FOLDER, name)))));
    assert.equal(known.game.id, id, name);
    assert.equal(identity.support, support, `${name}: ${identity.message}`);
  }
});

test("the library lists every playable game of the Steam collection once", {
  skip: !here && "the Steam folder is not on this computer",
}, () => {
  const found = findGamesIn(candidateFiles({ romFolders: [FOLDER] }, FOLDER));
  const ids = found.map((g) => g.known.game.id);
  const playable = new Set(
    Object.values(EXPECTED)
      .filter(([, s]) => s !== U)
      .map(([id]) => id),
  );
  assert.deepEqual([...ids].sort(), [...playable].sort());
  assert.equal(ids.length, 29);
  assert.equal(
    found
      .find((g) => g.known.game.id === "beyond-oasis")!
      .path.replace(/\\/g, "/")
      .split("/")
      .pop(),
    "BEYONDOA_U.68K",
    "the copy that runs",
  );
});
