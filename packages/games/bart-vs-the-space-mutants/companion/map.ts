import type { PagePanel, PageObserver, PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { ART_STORE_KEY, artPictureFromEvent, rememberArtPicture, recallArtPicture } from "../../shared/artmap.ts";
import { ArtMapCanvas, artMapCanvas } from "../../shared/artmappanel.ts";
import { el } from "../../shared/dom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { area, camera } from "../terrain.ts";
import { gameStyleFromEvent } from "../../shared/gamestyle.ts";
import { status } from "../status.ts";
import type { Views } from "./pagepanels.ts";

export function observe(store: PanelStore): PageObserver<Views> {
  let view: Views = { current: null, gameStyle: null };
  let room = "",
    key = "",
    stored = "";
  return {
    take(_frame, ram, events) {
      for (const e of events) {
        view.gameStyle = gameStyleFromEvent(e) ?? view.gameStyle;
        const picture = artPictureFromEvent(e);
        if (!picture) continue;
        room = e.fields.areaKey;
        key = picture.key;
        rememberArtPicture(key, picture.bytes);
        void store
          .set(ART_STORE_KEY, picture.bytes)
          .then(() => {
            if (picture.key === key) stored = key;
          })
          .catch(() => {});
      }
      if (ram) {
        view = { current: status(ram), gameStyle: view.gameStyle };
        if (view.current && room === area(ram)) view.street = { key, stored: key === stored, x: camera(ram) };
      }
    },
    views: () => view,
  };
}
const maps = new WeakMap<HTMLCanvasElement, ArtMapCanvas>();
let cached: { key: string; picture: HTMLCanvasElement } | undefined;
export const mapPanel: PagePanel<Views> = {
  id: "map",
  title: "Map",
  draw(root, { street, current }, size, tools) {
    if (!street) {
      root.replaceChildren(el("div", "bart", current ? "Reading terrain…" : "Enter a level to see its terrain."));
      return;
    }
    const { key, stored, x } = street;
    if (cached?.key !== key) {
      const bytes = recallArtPicture(key);
      if (!bytes) {
        if (stored && tools?.store && root.dataset.loading !== key) {
          root.dataset.loading = key;
          void tools.store
            .get(ART_STORE_KEY)
            .then((data) => {
              if (data && root.dataset.loading === key) {
                rememberArtPicture(key, data);
                tools.redraw();
              }
            })
            .catch(() => {})
            .finally(() => {
              if (root.dataset.loading === key) root.dataset.loading = "";
            });
        }
        root.replaceChildren(el("div", "bart", "Reading terrain…"));
        return;
      }
      const picture = artMapCanvas(bytes);
      if (!picture) return;
      cached = { key, picture };
    }
    let canvas = root.querySelector<HTMLCanvasElement>("canvas.bart-map");
    if (!canvas) {
      canvas = el("canvas", "bart-map");
      root.replaceChildren(canvas);
      maps.set(canvas, new ArtMapCanvas(canvas, "one"));
    }
    if (drewAlready(canvas, [key, x], size)) return;
    maps.get(canvas)!.update({
      areaKey: key,
      picture: cached.picture,
      viewW: size.width,
      viewH: size.height,
      target: { x: x + 160, y: cached.picture.height / 2 },
      overlay(o) {
        const a = o.toCanvas(x, 0),
          b = o.toCanvas(x + 320, o.mapH);
        const c = o.ctx;
        c.lineWidth = 2 * o.dpr;
        c.strokeStyle = "#ffd35b";
        c.strokeRect(a.x, a.y + o.dpr, b.x - a.x, b.y - a.y - 2 * o.dpr);
      },
    });
  },
};
