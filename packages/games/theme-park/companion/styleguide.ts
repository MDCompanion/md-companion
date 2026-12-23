// The look is read from the ROM, so two seconds of power-on are enough.
import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { TP_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Theme Park",
  facts: TP_STYLE,
  text,
  capitalsOnly: true,
  presses: [[120, ""]],
  roles: {
    body: { scale: "body", where: "The Park, Rides and Bank rows", sample: [["VISITORS 12"], ["NO ENTRANCE"]] },
    small: { scale: "small", where: "Notes, the map's key and the bar beside the picture", sample: [["PENDING COSTS COME OUT OF CASH."]] },
    heading: { scale: "head", where: "Each panel's heading", sample: [["PARK OPEN"]] },
    figures: { scale: "body", where: "Cash, ticket price and the other figures", sample: [["197,810"], ["50"]] },
    tab: { scale: "body", where: "Panel names", sample: [["RIDES"]] },
    button: { scale: "head", where: "The Map and Figures switch beside the heading", sample: [["FIGURES"]] },
    map: { scale: "small", where: "The map's key", sample: [["QUEUE"], ["ENTRANCE"]] },
  },
  meanings: {
    text: "The white letters the game writes over its park and menus",
    back: "The black of the letters' drop shadow",
  },
};
