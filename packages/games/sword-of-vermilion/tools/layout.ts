// Browser half of preview.ts. The same panel surface, views, theme choice,
// zoom buttons and dashboard as the standalone page. Report in device pixels.
import { PanelSurface, surfaceSize } from "../../../standalone/panelpage.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import type { SovViews } from "../panels.ts";

export async function measure(examples: SovViews[]) {
  const root = document.createElement("div");
  document.body.append(root);
  const game = "sword-of-vermilion";
  const results = [];
  const draw = (views: SovViews) => ({ kind: "views" as const, game, title: "Sword of Vermilion", frame: 1, views });
  for (const width of [1280, 600]) {
    const size = surfaceSize(new URLSearchParams({ size: [width, 960].join("x"), mm: "14.02" }), { width, height: 960 }, devicePixelRatio);
    const surface = new PanelSurface(root, () => pagePanels, size, { nav: "row" });
    for (const theme of ["game", "standard"]) {
      localStorage.setItem("sfp." + game + ".panelStyle", theme);
      for (const id of ["map", "party"]) {
        const issues = new Set<string>(),
          fonts = new Set<number>(),
          buttons = new Set<string>();
        for (const views of examples) {
          surface.update(draw(views));
          surface.choose(id);
          // FontFace.load() completes before it is added to document.fonts.
          for (let i = 0; theme === "game" && ![...document.fonts].some((f) => f.family.startsWith(game)) && i < 40; i++)
            await new Promise((resolve) => setTimeout(resolve, 20));
          await document.fonts.ready;
          surface.redraw();
          const themed = getComputedStyle(root.querySelector(".sov .sub, .sov .title")!).fontFamily.includes(game + "-window-");
          if (themed !== (theme === "game")) throw Error("Unexpected panel font for " + theme);
          for (const node of root.querySelectorAll<HTMLElement>(".pp-body *, .pp-nav *")) {
            if (!node.clientWidth || !node.clientHeight) continue;
            if (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1)
              issues.add(
                (node.className || node.tagName) +
                  " " +
                  (node.scrollWidth - node.clientWidth) +
                  "x" +
                  (node.scrollHeight - node.clientHeight),
              );
            if (node.firstChild?.nodeType === 3) fonts.add(Math.round(parseFloat(getComputedStyle(node).fontSize) * devicePixelRatio));
            if (node.tagName === "BUTTON")
              buttons.add(Math.round(node.offsetWidth * devicePixelRatio) + "x" + Math.round(node.offsetHeight * devicePixelRatio));
          }
        }
        results.push({
          width,
          theme,
          id,
          scales: root.querySelector<HTMLElement>(".pp-surface")?.dataset.gsScale,
          fonts: [...fonts],
          buttons: [...buttons],
          overflow: [...issues],
        });
      }
    }
    root.replaceChildren();
  }
  for (const [width, height] of [
    [120, 184],
    [200, 960],
  ]) {
    const mm = Math.max(3, width / 46);
    root.style.cssText = `width:${width}px;height:${height}px;--mm:${mm}px`;
    const overflow = [];
    for (const views of examples) {
      pagePanels.margin!.draw(root, views, { width, height, mm });
      const box = root.firstElementChild!;
      if (box.scrollHeight > height || box.scrollWidth > width) overflow.push(views.travel.place);
    }
    results.push({ width, height, id: "journey", overflow });
  }
  // A single thumbnail sheet for the visual check, at one quarter scale.
  root.replaceChildren();
  root.style.cssText = "display:flex;width:2560px;transform-origin:top left;transform:scale(0.25)";
  localStorage.setItem("sfp." + game + ".panelStyle", "game");
  for (const [i, id] of ["map", "party"].entries()) {
    const host = document.createElement("div");
    root.append(host);
    const surface = new PanelSurface(host, () => pagePanels, { width: 1280, height: 960, mm: 14.02 }, { nav: "row" });
    surface.update(draw(examples[i]));
    surface.choose(id);
    surface.redraw();
  }
  return results;
}
