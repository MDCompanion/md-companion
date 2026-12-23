// Streets of Rage 3, Japan: the wide view through Stages 1 and 2 (see stages.ts).

import { playStages } from "./stages.ts";

playStages("Japan", "Japan (Bare Knuckle III)", "stages-jp.json", [
  { what: "Stage 1, warehouses", from: 9000, counters: "B" },
  { what: "Stage 1, the quay", from: 10395, counters: "B" },
  { what: "Stage 1, the quay, the ground shakes", from: 10621, counters: "B" },
  { what: "Stage 1, the pier", from: 12600, counters: "B", sea: true },
  { what: "Stage 1, the last fight on the pier", from: 15950, counters: "B" },
  { what: "Stage 1, the yard, a fighter in the air", from: 20940, counters: "B" },
  { what: "Stage 2, street", from: 24000, counters: "A" },
  { what: "Stage 2, further along the street", from: 28400, counters: "A" },
  { what: "Stage 2, the disco", from: 30300, counters: "A" },
  { what: "Stage 2, the disco's end", from: 34500, counters: "A" },
  { what: "Stage 2, the bar", from: 36950, counters: "A", end: 416 },
]);
