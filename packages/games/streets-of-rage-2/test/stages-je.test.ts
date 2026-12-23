// Streets of Rage 2, Japan/Europe: the wide view through Stages 1 and 2 (see stages.ts).

import { playStages } from "./stages.ts";

playStages("Japan/Europe", {
  list: "stages-je.json",
  stageEnds: [24385, 36836],
  places: [
    { what: "Stage 1, sloping street", from: 3100, sides: ["left", "right"] },
    { what: "Stage 1, alley", from: 13800, sides: ["left", "right"] },
    { what: "Stage 1, alley's end", from: 16500, sides: ["left", "right"] },
    { what: "Stage 1, the boss's yard", from: 23800, sides: ["left"], rain: true },
    { what: "Stage 2, bridge", from: 27600, sides: ["left", "right"] },
    { what: "Stage 2, truck", from: 31300, sides: ["left"] },
    { what: "Stage 2, past the truck", from: 33800, sides: ["left", "right"] },
    { what: "Stage 2, the boss's roadworks", from: 36600, sides: ["left"] },
  ],
});
