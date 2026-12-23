import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { TAZ_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Taz-Mania",
  facts: TAZ_STYLE,
  text,
  capitalsOnly: true,
  // The font and its colours are in video memory from the logo on, so the look is sent with no buttons.
  presses: [[300, ""]],
  roles: {
    body: { scale: "body", where: "Status labels and the map's waiting line", sample: [["HEALTH"], ["SAFETY TIMER"]] },
    heading: { scale: "head", where: "Level number", sample: [["LEVEL 4"]] },
    figures: { scale: "large", where: "Status figures", sample: [["8 / 12"], ["73%"]] },
    tab: { scale: "body", where: "Panel names", sample: [["STATUS"], ["MAP"]] },
    button: { scale: "body", where: "Saves and Tweaks buttons", sample: [["QUICK SAVE"]] },
  },
  meanings: {
    text: "The letters' white",
    back: "Black behind them (the game draws no boxes)",
    orange: "Headings and full bars (Taz's orange)",
    tan: "Status labels (Taz's tan)",
    grey: "Outlines and empty bars (the letters' grey edge)",
  },
};
