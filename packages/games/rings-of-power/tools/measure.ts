// For a fresh browser profile. Pass a journey view
// with a return pin. Exercise real buttons on the panel surface.
import { PanelSurface } from "../../../standalone/panelpage.ts";
import type { ViewsMessage } from "../../../standalone/panelchannel.ts";
import { pagePanels } from "../companion/pagepanels.ts";
export function measure(message: ViewsMessage, host: HTMLElement) {
  const rows = [];
  for (const width of [600, 1280]) {
    host.replaceChildren();
    for (const panel of pagePanels.panels) {
      const box = document.createElement("div");
      host.append(box);
      const actions: unknown[] = [];
      const surface = new PanelSurface(
        box,
        () => pagePanels,
        { width, height: 960, mm: 356 / 25.4 },
        { show: panel.id, act: (_, a) => actions.push(a) },
      );
      surface.update(message);
      const content = box.querySelector<HTMLElement>(".rop")!;
      const buttons = Array.from(content.querySelectorAll("button"));
      for (const b of buttons) if (!b.hidden) b.click();
      const canvas = content.querySelector("canvas");
      rows.push({
        width,
        panel: panel.id,
        actions,
        status: !!canvas && ["Food", "Water", "Gold", "Health"].every((label) => content.textContent?.includes(label)),
        members: content.textContent?.match(/Member \d/g)?.length ?? 0,
        rings: content.querySelectorAll(".rings .stock").length,
        overflow: [content.scrollWidth - content.clientWidth, content.scrollHeight - content.clientHeight],
        shortest: buttons.length ? Math.min(...buttons.filter((b) => !b.hidden).map((b) => b.offsetHeight)) : null,
        canvas: canvas ? [canvas.width, canvas.height] : null,
      });
    }
  }
  return rows;
}
