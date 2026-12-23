import { pagePanels } from "./pagepanels.ts";
import { empty, type Views } from "../animals.ts";
const $ = (id: string) => document.getElementById(id)!;
const query = new URLSearchParams(location.search);
const alone = query.get("panels") === "1";

const style = document.createElement("style");
style.textContent = pagePanels.style ?? "";
document.head.append(style);
function draw(views: Views) {
  const root = $("companion");
  pagePanels.panels[0]!.draw(root, views, { width: root.clientWidth - 24, height: root.clientHeight, mm: 3.6 });
}

async function tick(): Promise<void> {
  try {
    draw((await (await fetch("/companion/panels")).json()) as Views);
  } catch {
    draw(empty);
  }
  setTimeout(() => void tick(), 250);
}

if (!alone) {
  document.body.classList.add("native");
  const player = (await import("/packages/player/player.ts" as string)) as {
    mountPlayer(el: HTMLElement, game: unknown, place?: { storagePrefix?: string; canChangeGame?: boolean }): void;
  };
  const chosen = (await import("/game.js" as string)) as {
    game: { title: string };
    place: { storagePrefix?: string; canChangeGame?: boolean };
  };
  document.title = chosen.game.title;
  player.mountPlayer($("gamehost"), chosen.game, chosen.place);
}
void tick();
