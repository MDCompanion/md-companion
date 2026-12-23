import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { TOEJAM_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

// The title and menus (one player), then onto the first island, where the status bar shows the letters.
const presses: [number, string][] = [
  [600, ""],
  [5, "Start"],
  [60, ""],
  [5, "Start"],
  [60, ""],
  [5, "Down"],
  [20, ""],
  [5, "Start"],
  [60, ""],
  [5, "Start"],
  [300, ""],
];

// The font has one case (gamestyle.ts) and the panels set every word in it, so the samples are written that way.
export const STYLE_GUIDE: StyleGuideData = {
  title: "ToeJam & Earl",
  facts: TOEJAM_STYLE,
  text,
  presses,
  roles: {
    body: { scale: "body", where: "Present rows and the map's level line", sample: [["fast sneakers x2"], ["level 4 - earl on 5"]] },
    small: {
      scale: "small",
      where: "Labels over the figures, held counts, wrap tags and the goal line",
      sample: [["lives"], ["3 to find. next one up: level 6."]],
    },
    heading: { scale: "head", where: "Panel headings and the players' names", sample: [["ship pieces 3 / 10"], ["toejam"]] },
    figures: { scale: "large", where: "Health, lives, bucks, rank and points; present counts", sample: [["17 / 23"], ["dufus"]] },
    tab: { scale: "body", where: "Panel names", sample: [["status"]] },
    button: { scale: "body", where: "Map buttons", sample: [["fit"], ["track"]] },
    map: { scale: "small", where: "No key: the map's players are coloured dots", sample: [["level 2"]] },
  },
  meanings: {
    text: "The status bar's yellow letters",
    back: "The status bar's dark navy",
    purple: "The status bar's border band: frames, outlines and found pieces",
    orange: "The streaks in the border and the bar's word art: labels and the piece on your level",
  },
};
