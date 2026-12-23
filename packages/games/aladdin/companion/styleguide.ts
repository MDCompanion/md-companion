import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { ALADDIN_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Aladdin",
  facts: ALADDIN_STYLE,
  text,
  capitalsOnly: true,
  // The look is read from the ROM, so it is sent about a second after power-on with no buttons.
  presses: [[120, ""]],
  roles: {
    body: { scale: "body", where: "Status labels", sample: [["HEALTH"], ["CONTINUES"]] },
    small: { scale: "small", where: "The note outside a level", sample: [["THE STATUS SHOWS WHILE A LEVEL IS PLAYED."]] },
    heading: { scale: "head", where: "Level name", sample: [["AGRABAH MARKET"]] },
    figures: { scale: "large", where: "Status figures", sample: [["7 OF 8"], ["10"]] },
    tab: { scale: "body", where: "Panel names", sample: [["STATUS"]] },
    button: { scale: "body", where: "Saves and Tweaks buttons", sample: [["QUICK SAVE"]] },
  },
  meanings: {
    text: "The letters' brightest gold",
    back: "Black behind them",
    sand: "Status labels (the ramp's middle gold)",
    bronze: "Spent lamp marks and outlines (the ramp's darkest gold)",
  },
};
