// Streets of Rage 3, Europe, May 1994: the wide view through Stages 1 and 2 (see stages.ts).

import { playStages } from "./stages.ts";

playStages("Europe, May 1994", "Europe, May 1994 (dump)", "stages-may.json", [
  { what: "Stage 1, warehouses", from: 7500, counters: "B" },
  { what: "Stage 1, the quay", from: 10660, counters: "B" },
  { what: "Stage 1, the pier", from: 15000, counters: "B", sea: true },
  { what: "Stage 1, the last fight on the pier", from: 18000, counters: "B" },
  { what: "Stage 1, the yard", from: 21000, counters: "B" },
  { what: "Stage 2, street", from: 23900, counters: "A" },
]);
