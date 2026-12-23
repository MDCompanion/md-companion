import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { ROLO_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Rolo to the Rescue",
  facts: ROLO_STYLE,
  text,
  capitalsOnly: true,
  // The look is read from the ROM, so it is sent about a second after power-on with no buttons.
  presses: [[120, ""]],
  roles: {
    body: { scale: "body", where: "Status labels", sample: [["LIVES"], ["POINTS TO GO"]] },
    small: { scale: "small", where: "The map's note", sample: [["GOLD MARKS THE PLAYER."]] },
    heading: { scale: "head", where: "The map's heading", sample: [["NEARBY PLATFORMS"]] },
    figures: { scale: "large", where: "Status figures", sample: [["3"], ["12,500"]] },
    tab: { scale: "body", where: "Panel names", sample: [["STATUS"], ["MAP"]] },
    button: { scale: "body", where: "Saves and Tweaks buttons", sample: [["QUICK SAVE"]] },
  },
  meanings: {
    text: "The letters' white",
    back: "Black behind them",
    grey: "Notes (the letters' drop shadow)",
    red: "Tab and button outlines (the title's red)",
    green: "Status figures (the maker line's green)",
    blue: "Lines between status rows (the copyright line's blue)",
  },
};
