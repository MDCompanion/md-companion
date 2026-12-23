// SPOILERS: button routes from the beach to the sewer knight (`reachKnight`) and from there into
// the Ruins (`reachRuins`).
//
// Run as a command it plays the second, sound and Tweaks off. The saved position on the beach was
// made with Hearts never lost and Gold from coins x4.
import { readFileSync } from "node:fs";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { romFileBytes } from "../../../player/archives.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { game } from "../module.ts";
import { buttonMask, Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { shionAt } from "../artmap.ts";
import { emptyKept, RAM, wbObserver } from "../status.ts";

type Hold = readonly [frames: number, buttons?: string];

function controls(m: Genesis, arrived: (place: string) => void) {
  function repeat(times: number, ...holds: Hold[]) {
    for (let n = 0; n < times; n++) {
      for (const [frames, buttons = ""] of holds) {
        m.setButtons(0, buttonMask(buttons));
        for (let f = 0; f < frames; f++) m.runFrame();
      }
    }
  }
  const run = (...holds: Hold[]) => repeat(1, ...holds);
  function at(place: string, area: number, room: number, x: number, y: number) {
    const position = [m.ram[RAM.area], m.ram[RAM.room], ...shionAt(m.ram)];
    if (position.join() !== [area, room, x, y].join()) throw Error(`${place}: reached ${position} at frame ${m.frame}`);
    arrived(place);
  }
  return { run, repeat, at };
}

export function reachKnight(m: Genesis, arrived: (place: string) => void = () => {}) {
  const { run, repeat, at } = controls(m, arrived);
  function tune(notes: string) {
    run([2, "A"], [5, "A+Left"], [163]);
    for (const note of notes) run([3, note], [12]);
    run([144]);
    repeat(12, [3, "A"], [36]);
  }

  at("beach", 1, 2, 1373, 128);
  run([51, "Right"], [35, "Right+C"], [190, "Right"]);
  repeat(16, [36, "Right+C"], [14, "Right"]);
  repeat(6, [3, "Right+B"], [9, "Right"]);
  run([44, "Right+C"], [588, "Right"]);
  repeat(35, [21, "Right+C"], [14, "Right"]);
  run([600, "Right"]);
  repeat(8, [3, "Right+B"], [9, "Right"]);
  repeat(30, [21, "Right+C"], [14, "Right"]);
  run([450, "Right"]);
  at("shore", 1, 4, 1175, 158);
  // Climb onto the island. Let the first jellyfish rise, then take a running jump.
  run([36, "Right+C"], [53, "Right"], [42], [12, "Right"], [24, "Right+C"], [375, "Right"]);
  at("Alsedo", 2, 0, 61, 128);

  // The statues, the queen, then Sonia in the house east of the statues.
  run([25, "Right"]);
  repeat(14, [2, "Right+B"], [10, "Right"]);
  run([49, "Right"], [24, "Right+C"], [16, "Right"]);
  repeat(12, [2, "Right+B"], [10, "Right"]);
  repeat(5, [26, "Right+C"], [14, "Right"]);
  run([32], [4, "Up"], [120], [310, "Right"], [5, "Up"], [42]);
  repeat(45, [4, "A"], [40]);
  arrived("queen");
  run(
    [199, "Left"],
    [25],
    [6, "Up"],
    [195],
    [38, "Right"],
    [22, "Right+C"],
    [68, "Right"],
    [19],
    [5, "Up"],
    [85],
    [33, "Right"],
    [16],
    [4, "Up"],
    [45],
  );
  repeat(34, [3, "A"], [40]);
  arrived("Sonia");
  run([32, "Left"], [20], [4, "Down"], [60]);
  repeat(11, [25, "Right+C"], [11, "Right"]);
  run([214, "Right"]);
  repeat(22, [25, "Right+C"], [11, "Right"]);
  run([200, "Right"]);
  at("cave", 3, 0, 55, 112);

  // Clear the hall, take the lower path, pick up the Ocarina and equip it on the left.
  repeat(16, [3, "B"], [13]);
  repeat(14, [10, "Right"], [2, "B"], [14]);
  run([170, "Right"]);
  repeat(10, [2, "Right+B"], [14, "Right"]);
  run([145, "Right"], [20, "Right+C"], [160, "Right"], [7, "Left"], [15], [4, "Up"], [51]);
  repeat(12, [3, "A"], [40]);
  run(
    [4, "Start"],
    [60],
    [3, "Down"],
    [15],
    [3, "Down"],
    [15],
    [3, "A"],
    [35],
    [3, "Right"],
    [15],
    [3, "A"],
    [30],
    [3, "A"],
    [30],
    [4, "Start"],
    [90],
  );
  run([145, "Left"], [22, "Left+C"], [48, "Left"], [18, "Right"], [24, "Right+C"], [22, "Right"], [24, "Right+C"], [32, "Right"], [20]);
  at("first platform", 3, 0, 432, 80);
  tune("BABABCB");
  run([32, "Right"], [23], [5, "Up"], [100], [88, "Right"], [25, "Right+C"], [24, "Right"], [25, "Right+C"], [40, "Right"]);
  repeat(14, [2, "B"], [14]);
  run([180, "Right"], [20]);
  at("second platform", 3, 0, 928, 160);
  tune("ABCBCAB");

  // Through the second door, up to the heart chest, then west past the spikes.
  run([48, "Right"], [20], [4, "Up"], [130], [120, "Left"]);
  repeat(12, [2, "Left+B"], [12, "Left"]);
  run([80, "Left"]);
  repeat(4, [24, "Left+C"], [12, "Left"]);
  run(
    [23, "Left"],
    [24, "Left+C"],
    [8, "Left"],
    [25],
    [22, "Right+C"],
    [24],
    [12, "Left"],
    [24, "Left+C"],
    [15, "Left"],
    [16],
    [4, "Up"],
    [120],
  );
  at("heart", 3, 0, 631, 240);
  run([90, "Right"], [100, "Left"]);
  repeat(18, [2, "B"], [14]);
  run([138, "Left"], [24, "Left+C"], [28, "Left"], [24, "Left+C"], [210, "Left"], [20]);
  at("third platform", 3, 0, 353, 304);
  tune("ACCABAB");
  run([48, "Left"], [22], [4, "Up"], [125], [125, "Left"], [24, "Left+C"], [12, "Left"], [24], [5, "Up"], [150], [16, "Left"], [20]);
  at("boss door", 3, 0, 48, 304);
  run([4, "Up"], [305]);
  at("Myconid", 3, 1, 32, 112);
  // Fight with the starting sword, open the chest, then take both exit doors.
  run([4, "A"], [65]);
  repeat(12, [5, "Right+C"], [3, "Right+B"], [10], [3, "B"], [17]);
  repeat(12, [5, "Left+C"], [3, "Left+B"], [10], [3, "B"], [17]);
  repeat(20, [2, "Left+B"], [14, "Left"]);
  repeat(20, [2, "Right+B"], [14, "Right"]);
  repeat(18, [2, "Left+B"], [14, "Left"]);
  repeat(18, [2, "Right+B"], [14, "Right"]);
  repeat(24, [2, "Left+B"], [14, "Left"]);
  run([325], [17, "Left"], [20]);
  arrived("chest");
  run([4, "Up"], [130]);
  repeat(6, [3, "A"], [40]);
  arrived("Fire Storm chest");
  run([171, "Left"], [20], [4, "Up"], [160]);
  at("exit", 3, 2, 48, 96);
  run([144, "Right"], [20], [4, "Up"], [125], [225, "Left"]);
  repeat(8, [23, "Left+C"], [13, "Left"]);
  run([41, "Left"], [25]);
  arrived("back in Alsedo");
  run([4, "Up"], [103], [300, "Right"]);
  repeat(50, [3, "A"], [35]);
  arrived("return to queen");
  run([426, "Left"], [28, "Left+C"], [214, "Left"], [20], [260, "Down"], [64, "Left"], [20], [5, "Up"], [160], [462, "Left"]);
  at("sewers", 4, 0, 1270, 112);

  // Go west through the bats. Climb the staggered platforms at the branch.
  const west = (times: number) => repeat(times, [5, "Left+C"], [3, "Left+B"], [10, "Left"], [3, "Left+B"], [15, "Left"]);
  run([200, "Left"]);
  west(15);
  run([450, "Left"]);
  west(101);
  run([440, "Left"]);
  west(19);
  run([400, "Left"]);
  repeat(6, [24, "Left+C"], [12, "Left"]);
  at("well", 4, 6, 41, 176);
  run([27, "Right"], [19], [24, "Right+C"], [20], [24, "Left+C"], [20], [28, "Left+C"], [180, "Left"]);
  west(72);
  run([315, "Left"]);
  at("knight", 4, 1, 405, 112);
}

function equipFire(m: Genesis, arrived: (place: string) => void) {
  const { run } = controls(m, arrived);
  run(
    [45],
    [4, "Start"],
    [90],
    [3, "Down"],
    [20],
    [3, "Down"],
    [20],
    [3, "Right"],
    [20],
    [3, "A"],
    [55],
    [3, "A"],
    [30],
    [3, "A"],
    [30],
    [4, "Start"],
    [90],
  );
  if (m.ram[RAM.slots] !== 0) throw Error("Fire Storm not equipped");
}

function stayInLilypad(m: Genesis, arrived: (place: string) => void) {
  const { run, repeat } = controls(m, arrived);
  run([20], [5, "Up"], [160], [16, "Left"], [20], [5, "Up"], [130]);
  repeat(74, [3, "A"], [37]);
  run([16, "Right"], [20], [5, "Down"], [155]);
}

/** Continue on an unmodified cartridge from sewer-knight.state. See steps 4-6. */
export function reachHotta(m: Genesis, arrived: (place: string) => void = () => {}, rest = false) {
  const { run, repeat, at } = controls(m, arrived);
  at("knight", 4, 1, 405, 112);
  // Crouch in place. Moving towards the knight puts Shion in reach of a counter.
  repeat(100, [3, "Down+B"], [9, "Down"]);
  repeat(36, [3, "A"], [35]);
  at("rescued", 4, 1, 216, 112);
  const left = (n: number) => repeat(n, [24, "Left+C"], [16, "Left"]);
  const door = () => run([20], [5, "Up"], [180]);
  left(2);
  run([123, "Left"], [20], [5, "Up"], [165]);
  at("tower", 4, 5, 160, 704);
  left(2);
  run([50, "Right"], [24, "Right+C"], [28, "Right"], [27, "Left"]);
  run([24, "Left+C"], [40, "Left"]);
  repeat(5, [24, "Right+C"], [70, "Right"], [24, "Left+C"], [70, "Left"]);
  repeat(2, [6, "Right"], [24, "Right+C"], [66, "Right"], [6, "Left"], [24, "Left+C"], [66, "Left"]);
  run([6, "Right"], [24, "Right+C"], [55, "Right"], [22], [30, "Up+C"], [90, "Up"], [24, "Left"]);
  door();
  at("castle", 4, 2, 464, 128);
  run([40, "Right"], [24, "Right+C"], [143, "Right"]);
  function speak(tries: number, answers: number) {
    repeat(tries, [12, "Up"], [5]);
    if (!(m.ram[RAM.message] & 0x80)) throw Error("Missed the conversation");
    repeat(answers, [3, "A"], [35]);
  }
  speak(6, 20);
  at("town door open", 4, 2, 643, 112);
  run([275, "Right"]);
  speak(8, 24);
  run([454, "Left"]);
  door();
  at("downstairs", 4, 5, 128, 64);
  run([24, "Right"], [20], [120, "Down"], [130, "Left"]);
  repeat(8, [110, "Right"], [110, "Left"]);
  run([20], [87, "Right"], [20]);
  left(2);
  run([20], [23, "Right"]);
  door();
  at("west gate", 5, 1, 112, 80);
  run([345, "Left"]);
  at("purapril", 5, 0, 594, 112);

  // Neither upgrade is affordable. Stay at the inn and descend to the southwest exit.
  run([20], [70, "Right"], [20], [5, "Up"], [150], [65, "Left"], [20], [5, "Up"], [120]);
  repeat(74, [3, "A"], [37]);
  at("rested", 5, 0, 592, 112);
  run([64, "Right"], [20], [5, "Down"], [155], [472, "Left"], [20], [250, "Down"]);
  run([200, "Right"], [65], [90, "Left"], [80, "Right"], [50], [545, "Left"]);
  at("jungle", 6, 0, 1445, 112);

  // Keep west. Vary the run-up to clear the banks of the pools.
  const jumps = (n: number, gap = 16, hold = 24) => repeat(n, [hold, "Left+C"], [gap, "Left"]);
  const walk = (frames: number) => run([frames, "Left"]);
  const bank = () => {
    walk(54);
    jumps(3, 14);
  };
  const short = () => {
    walk(22);
    jumps(3, 17, 25);
    walk(20);
  };
  const pool = () => {
    walk(61);
    jumps(3, 12);
  };
  const ledge = () => {
    walk(33);
    jumps(4, 10);
  };
  const long = () => {
    walk(9);
    jumps(4);
  };
  const slash = (n: number, gap = 14) => repeat(n, [3, "Left+B"], [gap, "Left"]);
  const leap = () => repeat(4, [5, "Left+C"], [3, "Left+B"], [10, "Left"], [3, "Left+B"], [15, "Left"]);
  walk(168);
  bank();
  bank();
  short();
  short();
  slash(10);
  walk(168);
  jumps(4, 16, 26);
  long();
  long();
  at("second crossing", 6, 3, 1465, 96);
  short();
  ledge();
  leap();
  pool();
  bank();
  bank();
  jumps(4, 16, 26);
  walk(72);
  slash(6, 13);
  slash(10);
  jumps(8, 16, 26);
  long();
  at("long pool", 6, 7, 1462, 112);
  walk(72);
  slash(6, 13);
  walk(82);
  jumps(2, 17, 26);
  leap();
  pool();
  bank();
  long();
  jumps(4, 16, 26);
  ledge();
  pool();
  jumps(4, 16, 26);
  ledge();
  walk(168);
  at("village approach", 6, 2, 478, 112);
  walk(168);
  short();
  leap();
  walk(168);
  at("lilypad", 6, 1, 921, 112);

  jumps(4, 16, 26);
  long();
  if (rest) {
    run([30], [276, "Left"]);
    stayInLilypad(m, arrived);
    at("village inn", 6, 1, 320, 128);
  }
  equipFire(m, arrived);
  walk(rest ? 76 : 340);
  short();
  walk(168);
  at("axe throwers", 6, 8, rest ? 743 : 733, 112);
  const cast = (wait = 12) => run([2, "A"], [5, "Left+A"], [wait]);
  cast();
  slash(10, 9);
  cast();
  slash(5, 9);
  cast();
  walk(380);
  cast();
  walk(100);
  jumps(3, 18);
  walk(173);
  at("west pool", 6, 6, 734, 112);
  cast(48);
  cast();
  walk(150);
  jumps(11, 15, 25);
  walk(110);
  jumps(5, 16, 26);
  walk(180);
  repeat(14, [3, "A"], [37]);
  at("hotta", 6, 5, 231, 48);
  // Stand at the right end of the fight. A short gap keeps the next swing ready.
  walk(40);
  repeat(530, [2, "Down+B"], [4, "Down"]);
  at("captors fled", 6, 5, 188, 120);
  run([15, "Right"], [20], [30, "Up+C"], [90, "Up"], [30, "Right+C"], [100, "Right"]);
  at("return crossing", 6, 6, 43, 49);
}

// Step 6. The extra night at the inn also changes the timings in the axe rooms.
export function reachRuins(m: Genesis, arrived: (place: string) => void = () => {}) {
  reachHotta(m, arrived, true);
  const { run, at, repeat } = controls(m, arrived);
  const right = (n: number) => run([n, "Right"]);
  const left = (n: number) => run([n, "Left"]);
  const east = (n: number, hold = 26, gap = 16) => repeat(n, [hold, "Right+C"], [gap, "Right"]);
  const west = (n: number) => repeat(n, [26, "Left+C"], [16, "Left"]);
  const slash = (n: number, gap = 9) => repeat(n, [3, "Right+B"], [gap, "Right"]);
  const crouch = (n: number) => repeat(n, [3, "Down+B"], [9, "Down"]);
  const quick = (n: number) => repeat(n, [2, "Down+B"], [4, "Down"]);
  const cast = (wait: number) => run([2, "A"], [5, "Left+A"], [wait]);
  const answer = (n: number) => repeat(n, [3, "A"], [35]);

  // Fight from the lip, catch the last vine and ride the platform right.
  repeat(6, [2, "Right+B"], [7, "Right"]);
  run([20], [28, "Right+C"], [52, "Right"]);
  slash(12);
  right(60);
  quick(30);
  east(6);
  run([100, "Up"], [26, "Right+C"], [12, "Right"]);
  if (m.ram[RAM.usesLeft] !== 1) throw Error("Need one Fire Storm for the crossing");
  cast(70);
  run([25, "Right"], [27, "Right+C"], [22, "Right"]);
  at("east bank", 6, 6, 570, 96);
  right(270);
  east(3);
  right(10);
  slash(25);
  right(35);
  slash(2);
  const advance = () => {
    right(22);
    slash(4);
  };
  advance();
  slash(5, 10);
  advance();
  slash(5);
  slash(5, 10);
  slash(5);
  advance();
  run([6, "Right+C"], [4, "Right+B"], [10, "Right"], [3, "Right+B"], [30, "Right"]);
  advance();
  slash(5);
  right(180);
  at("lilypad return", 6, 1, 39, 128);
  east(6);
  right(41);
  stayInLilypad(m, arrived);
  east(10);
  run([20], [22, "Right+C"], [14, "Right"], [24]);
  at("sister", 6, 1, 752, 112);
  repeat(5, [10, "Up"], [5]);
  answer(22);
  at("hotta joins", 6, 1, 752, 112);
  east(8);
  right(70);
  at("ruins approach", 6, 2, 71, 112);
  run([26, "Right+C"], [82, "Right"], [630], [10, "Right"], [20]);
  at("ruins door", 6, 2, 174, 96);
  repeat(5, [12, "Up"], [6]);
  run([180]);
  at("dark ruins", 7, 0, 624, 112);

  // Step 7a. The switch is raised. Put Fire Storm back on the left after using the last charge.
  west(11);
  run([26], [19, "Left+C"], [90]);
  at("bat passage", 7, 0, 162, 96);
  equipFire(m, arrived);
  left(205);
  at("giant bat", 7, 2, 199, 112);
  for (let i = 0; i < 6; i++) cast(45);
  run([120]);
  at("lamp", 7, 2, 191, 112);
  run([178, "Right"], [22]);
  at("back with lamp", 7, 0, 97, 112);
  run([10, "Right"], [20], [245, "Down"]);
  at("boulder", 7, 1, 104, 112);

  // Step 7b. Double back at the foot of the slope for the hidden heart.
  right(640);
  left(520);
  right(169);
  cast(12);
  right(215);
  cast(12);
  run([218, "Right"], [20], [510, "Up"], [30, "Up+C"], [480, "Up"]);
  right(127);
  at("skull passage", 7, 4, 44, 304);
  cast(60);
  run([62, "Right"], [129]);
  east(8, 26, 19);
  run([17], [12, "Left"], [20], [30, "Up+C"], [275, "Up"]);
  left(103);
  crouch(70);
  left(125);
  crouch(60);
  run([208, "Left"], [25, "Left+C"], [162, "Left"]);
  at("upper switch", 7, 0, 713, 96);
  run([23, "Right+C"], [60]);
  at("upper switch down", 7, 0, 725, 80);
  right(160);
  at("silver blocks", 7, 4, 87, 160);
  slash(14);
  run([123, "Right"], [300]);
  at("hidden door", 7, 4, 256, 160);
  run([6, "Up"], [180]);
  at("heart room", 7, 13, 128, 112);
  run([80, "Left"], [20], [5, "Up"], [180]);
  repeat(6, [3, "A"], [30]);
  at("ruins heart", 7, 13, 48, 112);

  // Step 7c. Drop through the floor east of the door. Cross the pit from the top of the ladder.
  run([80, "Right"], [20], [5, "Up"], [150], [115, "Right"]);
  at("after heart", 7, 4, 347, 266);
  run([34, "Left"]);
  crouch(70);
  left(235);
  west(6);
  run([20], [15, "Right"], [20], [520, "Down"]);
  at("return ladder", 7, 1, 712, 528);
  left(35);
  cast(160);
  left(300);
  crouch(60);
  run([310, "Left"], [26, "Left+C"], [22, "Left+Up"], [140, "Up"], [367, "Left"], [20]);
  at("arrow ladder", 7, 7, 72, 432);
  // Pause between volleys. Climbing straight up takes a hit on the first row.
  run([44], [30, "Up+C"], [90, "Up"]);
  repeat(5, [16], [48, "Up"]);
  run([12, "Up"]);
  at("above arrows", 7, 7, 72, 64);
  run([40, "Left"], [20], [5, "Up"], [284], [53, "Right"]);
  crouch(55);
  right(243);
  at("large skulls", 7, 8, 42, 304);

  // Step 7d. Hit the skulls from the steps before approaching the chest.
  east(5);
  right(32);
  quick(90);
  crouch(145);
  right(89);
  east(3);
  right(31);
  crouch(120);
  run([30, "Right"], [22], [11, "Left"], [20], [6, "Up"], [180]);
  answer(8);
  at("ruins elixir", 7, 8, 432, 160);
  // Climb twice. Ride to the right half of the crumbling column the first time.
  // Landing on the left half misses the switch.
  left(350);
  crouch(170);
  const climb = (first: boolean) => {
    west(2);
    east(1);
    run([20], [5, "Right"], [26, "Right+C"], [10, "Right"], [20]);
    east(1, 26, 15);
    if (first) crouch(100);
    run([first ? 21 : 20], [20, "Left"], [26, "Left+C"], [12, "Left"], [first ? 75 : 120]);
    east(1, 26, 14);
    run([12], [18, "Right"], [26, "Right+C"], [25, "Right"]);
  };
  left(84);
  climb(true);
  run([140]);
  at("floor switch", 7, 8, 215, 224);
  left(61);
  climb(false);
  slash(16);
  run([23, "Right"], [26, "Right+C"], [38, "Right"], [26, "Right+C"], [17, "Right"], [26, "Right+C"], [180, "Right"]);
  at("east slope", 7, 9, 49, 112);
  // Steps 7e-f. Jump off the crumbling steps and drop below the exit.
  slash(11);
  quick(45);
  slash(55);
  east(6);
  right(168);
  at("spear passage", 7, 5, 711, 144);
  run([296, "Left"], [65], [247, "Left"]);
  west(2);
  left(200);
  at("last blocks", 7, 8, 457, 304);
  west(3);
  run([153, "Left"], [292], [9, "Right"], [30]);
  at("shield door", 7, 8, 240, 304);
  run([8, "Up"], [188]);
  at("shield room", 7, 12, 128, 112);
  run([80, "Left"], [20], [5, "Up"], [180]);
  answer(8);
  at("hard shield", 7, 12, 48, 112);
  run([4, "Start"], [90], [3, "Down"], [20], [3, "A"], [55], [3, "A"], [30], [3, "A"], [30], [4, "Start"], [120]);
  at("shield worn", 7, 12, 48, 112);
  run([80, "Right"], [20], [6, "Up"], [180]);
  at("back with shield", 7, 8, 240, 304);
  right(360);
  east(6);
  run([87, "Right"], [64], [411, "Right"], [70]);
  east(3);
  right(30);
  east(1, 26, 200);
  east(1, 26, 27);
  east(1, 26, 54);
  east(1, 26, 120);
  at("past spears", 7, 5, 1207, 144);
  run([14, "Left"], [24, "Left+C"], [30], [20, "Right"], [26, "Right+C"], [130, "Right"]);
  at("four torches", 7, 6, 45, 96);
  const press = () => run([24, "C"], [50]);
  east(1, 26, 76);
  east(1, 26, 27);
  press();
  at("second torch", 7, 6, 214, 96);
  right(38);
  east(1, 26, 28);
  press();
  at("third torch", 7, 6, 312, 96);
  run([38, "Left"], [26, "Left+C"], [68, "Left"], [26, "Left+C"], [27, "Left"]);
  press();
  at("first torch", 7, 6, 121, 96);
  right(37);
  east(2, 26, 70);
  east(1, 26, 27);
  press();
  at("torches lit", 7, 6, 409, 96);
  run([45, "Right"], [283]);
  at("gragg and glagg", 7, 10, 256, 96);
}

// --later is the plain route. The beach fixture has its own test.
if (import.meta.main) {
  const found = findGames().find((entry) => entry.known.game.id === game.id);
  const copy = found?.copies?.find((c) => c.extras && c.version.includes("US/Europe"));
  if (!copy) throw Error("No verified US/Europe copy found");
  const rom = cartridgeImage(romFileBytes(copy.path));
  const m = new Genesis(rom, { sound: false, cartridge: readCartridge(rom, game.cartridge) });
  m.restore(decodeState(new Uint8Array(readFileSync(localPath(`states/${game.id}/sewer-knight.state`)))) as MachineState);
  const observe = wbObserver(rom, emptyKept());
  reachRuins(m, (place) => {
    const { ram } = m.snapshot();
    console.log(m.frame, place, ram[RAM.area], ram[RAM.room], ...shionAt(ram), observe(ram).goal ?? "");
  });
}
