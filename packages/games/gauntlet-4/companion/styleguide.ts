import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { GAUNTLET_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

// The title and menus, then into the first maze, where the status column shows the letters.
const presses: [number, string][] = [[1500, ""]];
for (let k = 0; k < 6; k++) presses.push([5, "Start"], [195, ""]);
presses.push([5, "C"], [100, ""], [5, "Start"], [300, ""], [5, "Start"], [100, ""], [120, "Right"], [60, "Down"]);

export const STYLE_GUIDE: StyleGuideData = {
  title: "Gauntlet IV",
  facts: GAUNTLET_STYLE,
  text,
  capitalsOnly: true,
  presses,
  roles: {
    body: { scale: "body", where: "Status cards: hero, score, keys and potions", sample: [["1 WARRIOR"], ["SCORE 1200"]] },
    small: { scale: "small", where: "Notes and the players' squares beside the map", sample: [["PLAYER 1: 12, 30"]] },
    heading: { scale: "head", where: "Maze number on the Status panel", sample: [["LEVEL 4"]] },
    figures: { scale: "large", where: "Health on each card", sample: [["HEALTH 1840"]] },
    tab: { scale: "body", where: "Panel names", sample: [["STATUS"]] },
    button: { scale: "body", where: "Map buttons", sample: [["GAME ART"], ["CENTRE"]] },
    map: { scale: "small", where: "The simple map's key", sample: [["PICK-UP"]] },
  },
  meanings: {
    text: "The status column's white letters",
    back: "Black behind them",
    grey: "Outlines of tabs and buttons (a grey of the letters' palette line)",
  },
};
