import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { dizzyStyle } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Fantastic Dizzy",
  facts: dizzyStyle,
  text,
  // The watcher's own hidden console reads the look from power-on (the language screen, then play),
  // one of its frames for each frame here.
  presses: [[1300, ""]],
  roles: {
    body: { scale: "body", where: "Item help, the bar's label and notes", sample: [["Carry it over to the far side."]] },
    small: { scale: "small", where: "The line under the map and the areas visited", sample: [["Village path"]] },
    heading: { scale: "head", where: "Item names and the area's name", sample: [["Wooden plank"]] },
    figures: { scale: "large", where: "Lives and stars", sample: [["Lives 3"], ["Stars 12 of 250"]] },
    tab: { scale: "body", where: "Panel names", sample: [["Dizzy"]] },
    button: { scale: "body", where: "Item help, Quest items and the map's buttons", sample: [["Item help: Hints"]] },
    map: { scale: "small", where: "The areas visited under the map", sample: [["Forest floor"]] },
  },
  meanings: { text: "Story and inventory letters", back: "The parchment's lightest tan", box: "The inventory's item boxes" },
};
