// Pass views from the opening and later level starts to the real Status panel.
import { PanelSurface } from "../../../standalone/panelpage.ts";
import type { ViewsMessage } from "../../../standalone/panelchannel.ts";
import { pagePanels } from "../companion/pagepanels.ts";
export function measure(messages: ViewsMessage[], host: HTMLElement) {
  const rows = [];
  for (const width of [1280, 600]) {
    host.replaceChildren();
    for (const message of messages) {
      const box = document.createElement("div");
      host.append(box);
      const surface = new PanelSurface(box, () => pagePanels, { width, height: 960, mm: 356 / 25.4 }, { show: "status" });
      surface.update(message);
      const content = box.querySelector<HTMLElement>(".taz")!;
      rows.push({
        width,
        frame: message.frame,
        overflow: [content.scrollWidth - content.clientWidth, content.scrollHeight - content.clientHeight],
        text: content.textContent,
      });
    }
  }
  return rows;
}
