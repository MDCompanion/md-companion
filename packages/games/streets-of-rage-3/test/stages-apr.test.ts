// Streets of Rage 3, Europe, April 1994: the wide view through Stages 1 and 2 (see stages.ts).

import { playStages } from "./stages.ts";

playStages("Europe, April 1994", "Europe, Apr 1994 (dump)", "stages-apr.json", [
  { what: "Stage 1, warehouses", from: 7500, counters: "B" },
  { what: "Stage 1, the quay", from: 10340, counters: "B" },
  { what: "Stage 1, the pier", from: 11010, counters: "B", sea: true },
  { what: "Stage 1, the last fight on the pier", from: 18000, counters: "B" },
  { what: "Stage 1, the yard", from: 21000, counters: "B" },
  { what: "Stage 2, street", from: 23800, counters: "A" },
]);
