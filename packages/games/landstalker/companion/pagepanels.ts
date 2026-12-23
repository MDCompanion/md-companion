import type { PagePanels, PagePanel } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready, fitSquares } from "../../shared/panelfit.ts";
import { roomView, roomPlan, type RoomView } from "../status.ts";
import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import { LS_PANEL_STYLE } from "./panelstyle.ts";
/** The room and the player, with the talk box's look once the game has sent it (gamestyle.ts). */
export type LsViews = { room: RoomView; gameStyle: GameStyleView | null };
const style = `
.ls-room{height:100%;display:flex;flex-direction:column;align-items:center;gap:calc(var(--mm)*2);font-size:calc(var(--mm)*4);overflow:auto}
.ls-room h3{font-size:calc(var(--mm)*5);margin:0;color:#ffe5a1}
.ls-room .values{display:grid;grid-template-columns:auto auto;gap:calc(var(--mm)*2);font-variant-numeric:tabular-nums}
.ls-room b{color:#ffda82}
.ls-room .note{font-size:calc(var(--mm)*3.5)}
.ls-room .plan{flex:1;min-height:0;width:100%;display:grid;place-items:center}
`;
export function figures(v: NonNullable<RoomView>) {
  return [
    ["Health", v.health + " / " + v.max],
    ["Gold", String(v.gold)],
    ["Room", String(v.room)],
    ["Position", v.x + ", " + v.y],
  ];
}
function panel(map: boolean): PagePanel<LsViews> {
  return {
    id: map ? "map" : "status",
    title: map ? "Map" : "Status",
    draw(root, views, size) {
      const v = views.room;
      let box = root.querySelector<HTMLElement>(".ls-room");
      if (!box) {
        box = el("div", "ls-room");
        root.replaceChildren(box);
      }
      if (drewAlready(box, v, size)) return;
      box.replaceChildren(el("h3", "", v ? (map ? "Room " + v.room : "Nigel") : "Waiting for a room"));
      if (!v) return;
      if (!map) {
        const grid = el("div", "values");
        for (const [label, n] of figures(v)) grid.append(el("span", "", label), el("b", "", n));
        box.append(grid);
        if (v.guide) box.append(el("div", "note", v.guide.hint));
        return;
      }
      const host = el("div", "plan"),
        canvas = el("canvas");
      box.append(host, el("div", "note", "Gold marks Nigel. Lighter ground is higher."));
      if (v.guide)
        box.append(
          el("div", "note", "White ring: way onward. " + (v.guide.item ? "Pink: " + v.guide.item.name + ". " : "") + v.guide.hint),
        );
      const { points, player, left, top, width, height } = roomPlan(v);
      const k = fitSquares(canvas, width, height, host.getBoundingClientRect(), size.mm);
      host.append(canvas);
      const c = canvas.getContext("2d")!;
      c.scale(k, k);
      c.translate(3 - left * 2, 2 - top);
      for (const { u, v, level } of points) {
        c.fillStyle = "hsl(170 36% " + (27 + level * 3) + "%)";
        c.beginPath();
        c.moveTo(2 * u - 2, v);
        c.lineTo(2 * u, v - 1);
        c.lineTo(2 * u + 2, v);
        c.lineTo(2 * u, v + 1);
        c.closePath();
        c.fill();
      }
      c.beginPath();
      if (v.guide) {
        const { target, item } = v.guide;
        c.arc(target.u * 2, target.v, 2, 0, Math.PI * 2);
        c.lineWidth = 0.7;
        c.strokeStyle = "#ffffff";
        c.stroke();
        if (item) {
          c.fillStyle = "#ff89ca";
          c.fillRect(item.u * 2 - 1, item.v - 1, 2, 2);
        }
        c.beginPath();
      }
      c.arc(player.u * 2, player.v, 1.5, 0, Math.PI * 2);
      c.strokeStyle = "#261b35";
      c.lineWidth = 0.55;
      c.stroke();
      c.fillStyle = "#ffd358";
      c.fill();
    },
  };
}
const status = LS_PANEL_STYLE.wrap(panel(false));
export const pagePanels: PagePanels<LsViews> = {
  async observe() {
    let gameStyle: GameStyleView | null = null;
    let room: RoomView = null;
    return {
      take(_frame, ram, events) {
        for (const e of events) gameStyle = gameStyleFromEvent(e) ?? gameStyle;
        if (ram) room = roomView(ram);
      },
      views: () => ({ room, gameStyle }),
    };
  },
  panels: [status, LS_PANEL_STYLE.wrap(panel(true))],
  margin: status,
  oneScreenTabs: {},
  style: style + LS_PANEL_STYLE.css,
  displaySettings: [LS_PANEL_STYLE.display],
  dress: (p) => LS_PANEL_STYLE.wrap(p),
};
