import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { BATTLETECH_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "BattleTech",
  facts: BATTLETECH_STYLE,
  text,
  capitalsOnly: true,
  // The look is read from the ROM: two seconds of power-on are enough.
  presses: [[120, ""]],
  roles: {
    body: { scale: "body", where: "Mech rows and the objectives", sample: [["HEAT 40%"], ["DESTROY THE DEPOT"]] },
    small: { scale: "small", where: "The map's key, and the count beside the Mission button", sample: [["RED ENEMIES, CYAN PICK-UPS"]] },
    heading: { scale: "head", where: "The mission's planet and number on Mech and Missions", sample: [["MISSION 2"]] },
    figures: { scale: "large", where: "The mech's figures: damage, heat, rounds, lives", sample: [["DAMAGE 25%"]] },
    tab: { scale: "body", where: "Panel names", sample: [["MECH"]] },
    button: { scale: "body", where: "The Map panel's Mission / Radar button", sample: [["RADAR"]] },
    map: { scale: "small", where: "The map's key", sample: [["YELLOW ARROW YOU"]] },
  },
  meanings: {
    text: "The green letters of the password page",
    back: "Black behind them (also the letters' outline)",
    white: "Headings and the objective under way (the line's white)",
  },
};
