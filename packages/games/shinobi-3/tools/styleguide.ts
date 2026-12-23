// The module id differs from the folder, so use the shared guide functions directly.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { captureLook, guidePage } from "../../../../tools/dev/styleguide.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { STYLE_GUIDE as guide } from "../companion/styleguide.ts";
const found = findGames().find((g) => g.known.game === game);
if (!found) throw Error("No cartridge found");
const look = captureLook(game, readFileSync(found.path), guide.presses);
mkdirSync("local/style-guide", { recursive: true });
const file = "local/style-guide/" + game.id + ".html";
writeFileSync(file, guidePage(game.id, guide, look));
console.log(file, look.text, look.back);
