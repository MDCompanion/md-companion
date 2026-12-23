// Streets of Rage 3, US: the wide view through Stages 1 and 2 (see stages.ts).

import { playStages } from "./stages.ts";

playStages("US", "US (dump)", "stages-us.json", [
  { what: "Stage 1, warehouses", from: 9000, counters: "B" },
  { what: "Stage 1, the quay", from: 11640, counters: "B" },
  { what: "Stage 1, the pier", from: 16452, counters: "B", sea: true },
  { what: "Stage 1, the last fight on the pier", from: 18050, counters: "B" },
  { what: "Stage 1, the yard", from: 21000, counters: "B" },
  { what: "Stage 2, street", from: 27000, counters: "A" },
  { what: "Stage 2, further along the street", from: 33000, counters: "A" },
  { what: "Stage 2, the disco", from: 36000, counters: "A" },
]);
