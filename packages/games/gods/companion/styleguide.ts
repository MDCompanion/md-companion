import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { facts } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";
import { opening } from "../bot/opening.ts";
export const STYLE_GUIDE: StyleGuideData = {
  title: "Gods",
  facts,
  text,
  presses: opening(2),
  roles: {
    body: { scale: "body", where: "Status", sample: [["Level 2"]] },
    small: { scale: "small", where: "Key", sample: [["VIEW"]] },
    heading: { scale: "head", where: "Section headings", sample: [["Level 2"]] },
    figures: { scale: "large", where: "Status values", sample: [["80000"]] },
    tab: { scale: "body", where: "Panel names", sample: [["STATUS"]] },
    button: { scale: "body", where: "Panel controls", sample: [["MAP"]] },
    map: { scale: "small", where: "Map key", sample: [["PLAYER"]] },
  },
  meanings: { text: "Message letters", back: "Behind the letters" },
};
