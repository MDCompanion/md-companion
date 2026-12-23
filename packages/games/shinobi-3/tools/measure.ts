// Measures the panels in the standard and the game look at 600 and 1280 px. Call `measure(message,
// host)` in the browser with a views message. The last two cards stay up for a picture.
import { PanelSurface } from "../../../standalone/panelpage.ts";
import type { ViewsMessage } from "../../../standalone/panelchannel.ts";
import { pagePanels } from "../companion/pagepanels.ts";
export async function measure(message: ViewsMessage, host: HTMLElement) {
  const rows = [];
  for (const setting of ["standard", "game"]) {
    localStorage.setItem("sfp.shinobi-iii.panelStyle", setting);
    for (const width of [600, 1280]) {
      host.replaceChildren();
      for (const panel of pagePanels.panels) {
        const box = document.createElement("div");
        host.append(box);
        const surface = new PanelSurface(box, () => pagePanels, { width, height: 960, mm: 356 / 25.4 }, { show: panel.id });
        surface.update(message);
        await document.fonts.ready;
        surface.redraw();
        const root = box.querySelector<HTMLElement>(".pp-surface")!;
        const elements = Array.from(root.querySelectorAll<HTMLElement>("*")).filter((e) => e.clientWidth);
        const overflow = elements
          .filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)
          .map((e) => e.className || e.tagName);
        const fonts = [...new Set(elements.filter((e) => !e.children.length && e.textContent).map((e) => getComputedStyle(e).fontSize))];
        const buttons = elements.filter((e) => e.tagName === "BUTTON").map((e) => [e.offsetWidth, e.offsetHeight]);
        rows.push({ setting, width, panel: panel.id, scale: root.dataset.gsScale, overflow, fonts, buttons });
      }
    }
  }
  return rows;
}
