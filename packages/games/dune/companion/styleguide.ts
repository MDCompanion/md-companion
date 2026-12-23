import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { DUNE_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Dune: The Battle for Arrakis",
  facts: DUNE_STYLE,
  text,
  capitalsOnly: true,
  // The look is read from the ROM: two seconds of power-on are enough.
  presses: [[120, ""]],
  roles: {
    body: { scale: "body", where: "Build buttons and the Status rows", sample: [["WINDTRAP"], ["ATREIDES (YOU)"]] },
    small: { scale: "small", where: "The map's key and notes, the Status table's column names", sample: [["POWER USED / MADE"]] },
    heading: { scale: "head", where: "The Build panel's headings", sample: [["CONSTRUCTION YARD"]] },
    figures: {
      scale: "body",
      where: "Costs and the Status figures, in sky blue",
      sample: [
        ["300", "sky"],
        ["50/100", "sky"],
      ],
    },
    tab: { scale: "body", where: "Panel names", sample: [["BUILD"]] },
    button: { scale: "body", where: "The Map panel's buttons", sample: [["WHOLE MAP"]] },
    map: { scale: "small", where: "The map's key", sample: [["YOURS"], ["TOP SCREEN"]] },
  },
  meanings: {
    text: "The white letters of the menus",
    back: "A deep brown of the menus' sandy backdrop",
    sand: "Outlines, headings and notes (the backdrop's light sand)",
    sky: "Figures: costs, credits, power (the password box's sky blue)",
    yellow: "What is lit: the chosen tab, your own house's row",
  },
};
