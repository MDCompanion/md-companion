import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { facts } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";

export const STYLE_GUIDE: StyleGuideData = {
  title: "Gunstar Heroes",
  facts,
  text,
  presses: [
    [700, ""],
    ...Array.from({ length: 5 }, (): [number, string][] => [
      [5, "Start"],
      [201, ""],
    ]).flat(),
    [300, ""],
    ...Array.from({ length: 5 }, (): [number, string][] => [
      [5, "A"],
      [201, ""],
    ]).flat(),
    [120, ""],
  ],
  roles: {
    body: { scale: "body", where: "Status", sample: [["Stage 1"]] },
    small: { scale: "small", where: "Key", sample: [["VIEW"]] },
    heading: { scale: "head", where: "Section headings", sample: [["Stage 1"]] },
    figures: { scale: "large", where: "Status values", sample: [["1080"]] },
    tab: { scale: "body", where: "Panel names", sample: [["STATUS"]] },
    button: { scale: "body", where: "Panel controls", sample: [["MAP"]] },
    map: { scale: "small", where: "Map key", sample: [["PLAYER"]] },
  },
  meanings: { text: "Top strip letters", back: "Behind the letters" },
};
