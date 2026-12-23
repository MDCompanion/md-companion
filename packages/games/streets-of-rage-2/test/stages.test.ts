// Streets of Rage 2, US: the wide view through Stages 1 and 2 (see stages.ts).

import { playStages } from "./stages.ts";

playStages("US", {
  list: "stages-us.json",
  stageEnds: [14990, 28350],
  places: [
    { what: "Stage 1, sloping street", from: 2700, sides: ["left", "right"] },
    { what: "Stage 1, alley", from: 5000, sides: ["left", "right"] },
    { what: "Stage 1, alley's end", from: 7400, sides: ["left", "right"] },
    { what: "Stage 1, the boss's yard", from: 14400, sides: ["left"], rain: true },
    { what: "Stage 2, bridge", from: 19000, sides: ["left", "right"] },
    { what: "Stage 2, truck", from: 22700, sides: ["left"] },
    { what: "Stage 2, past the truck", from: 23600, sides: ["left", "right"] },
    { what: "Stage 2, the boss's roadworks", from: 28100, sides: ["left"] },
  ],
});
