// Runs each file given on the command line to play and prints its status. Run by hand; npm test
// does not run it. A file with "[t1" in its name opens on a menu that waits for A, B and C
// together.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { buttonMask, Genesis } from "../../../machine/src/genesis.ts";
import { cartridgeImage } from "../../romfile.ts";
import { inPlay } from "../wideview.ts";
import { status } from "../status.ts";

for (const file of process.argv.slice(2)) {
  const machine = new Genesis(cartridgeImage(new Uint8Array(readFileSync(file))), { sound: true });
  function run(frames: number, buttons = 0) {
    machine.setButtons(0, buttons);
    for (let i = 0; i < frames; i++) machine.runFrame();
  }
  if (basename(file).includes("[t1")) {
    run(180);
    run(15, buttonMask("A") | buttonMask("B") | buttonMask("C"));
    run(60);
  }
  run(600);
  run(8, buttonMask("Start"));
  run(60);
  run(8, buttonMask("Start"));
  run(670);
  console.log(basename(file), inPlay(machine) ? status(machine.ram) : "Did not reach play");
}
