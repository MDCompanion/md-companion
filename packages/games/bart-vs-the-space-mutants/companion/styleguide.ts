import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { BART_STYLE } from "../gamestyle.ts";
import { OPENING } from "../buttons.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "The Simpsons: Bart vs. the Space Mutants",
  facts: BART_STYLE,
  text,
  presses: [...OPENING, [300, ""]],
  roles: {
    body: { scale: "body", where: "the goal and labels", sample: [["Collect hats"]] },
    small: { scale: "body", where: "no small print", sample: [["Rods held"]] },
    heading: { scale: "head", where: "level", sample: [["Level 2"]] },
    figures: { scale: "head", where: "counts and equipment", sample: [["18"]] },
    tab: { scale: "body", where: "the tab name", sample: [["Status"]] },
    button: { scale: "large", where: "Saves and Tweaks", sample: [["Save"]] },
    map: { scale: "body", where: "no map", sample: [] },
  },
  meanings: { back: "status bar background", text: "figures and letters" },
};
