import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { CENTY_STYLE } from "../gamestyle.ts";
import { text } from "./panelstyle.ts";
const tap = (button: string, frames: number): [number, string][] => [
  [1, button],
  [frames, ""],
];
export const STYLE_GUIDE: StyleGuideData = {
  title: "Crusader of Centy / Soleil",
  facts: CENTY_STYLE,
  text,
  presses: [
    [240, ""],
    ...[480, 970, 120, 80].flatMap((n) => tap("Start", n)),
    ...tap("C", 150),
    ...tap("C", 20),
    ...tap("Start", 300),
    ...tap("C", 60),
    ...tap("Start", 70),
    ...Array.from({ length: 10 }, () => tap("C", 55)).flat(),
    ...tap("Start", 80),
    ...Array.from({ length: 12 }, () => tap("C", 55)).flat(),
    ...tap("Start", 160),
  ],
  roles: {
    body: { scale: "body", where: "Animal names and effects", sample: [["RUN FASTER"]] },
    small: { scale: "body", where: "Empty state", sample: [["NO PARTNER EQUIPPED"]] },
    heading: { scale: "head", where: "Comparison headings", sample: [["TRIED TOGETHER", "vine"]] },
    figures: { scale: "body", where: "No figures", sample: [["EQUIPPED"]] },
    tab: { scale: "body", where: "Panel title", sample: [["PARTNERS"]] },
    button: { scale: "body", where: "Shared saves", sample: [["SAVE"]] },
    map: { scale: "body", where: "No map", sample: [["PARTNERS"]] },
  },
  meanings: { text: "White from the combo label", back: "The label background", vine: "Highlight from the vines around the window" },
};
