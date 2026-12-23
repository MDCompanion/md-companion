// Phantasy Star IV's Map panel for the second screen: the goal on top beside a gold star (tap: Quests),
// the game-art map at a whole number of device pixels a game pixel with the ways out named and the one
// to take for the goal starred, and the party along the bottom (a tap on a member opens their sheet).

import type { PagePanel, PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import type { PanelViews } from "../panels.ts";
import type { PS4More } from "../screen.ts";
import { mapName } from "../mapnames.ts";
import { esc, memberCard, narrowOf, paint, rootOf } from "./look.ts";
import { mapPanelOf } from "./pagepanels.ts";
import { pickMember } from "./partypanel.ts";

const CSS = `
.p4-map .zone { position: relative; flex: 1; min-height: 0; }
.p4-map .zone[hidden], .p4-map .scroll[hidden], .p4-map .party[hidden] { display: none; }
.p4-map .ps4-head:not(.column) { height: calc(var(--u) * 12); }
.p4-map .ps4-menu { max-width: 100%; }
.p4-map .ps4-menu .dim { white-space: normal; text-align: center; }
.p4-map .ps4-head button { text-align: center; }
.p4-map .ps4-head.column { height: calc(var(--u) * 12); }
.p4-map .zone .ps4-where { font-size: calc(var(--u) * 4.4); white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2;
  overflow: hidden; padding: 0 0 0 1.3em; position: relative; line-height: 1.12; }
.p4-map .zone .ps4-where::before { content: ""; position: absolute; left: 0; top: 0.05em; width: 1em; height: 1em; background: #eecc22;
  clip-path: polygon(50% 0, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%); }
.p4-map .zone .ps4-where:empty::before, .p4-map .zone .ps4-where.place::before { display: none; }
.p4-map .zone .ps4-where.place { padding-left: 0; }
.p4-map .zone .ps4-where.whole { position: absolute; display: block; }
.p4-map .scroll:not([hidden]) { display: grid; place-items: center; }
.p4-map.narrow .ps4-head.column, .p4-map.narrow .ps4-head:not(.column) { height: calc(var(--u) * 15); }
.p4-map.narrow .party .small .row { flex-direction: column; align-items: stretch; }
.p4-map.narrow .party .small .face { align-self: center; }
.p4-map.narrow .zone .ps4-where { -webkit-line-clamp: 3; line-clamp: 3; line-height: 1; }
.p4-map .chests { position: absolute; left: calc(var(--u) * 0.6); bottom: calc(var(--u) * 0.6); padding: 0.15em 0.4em; background: rgba(0, 34, 102, 0.88); border: 2px solid var(--grey); pointer-events: none; }
.p4-map .chests[hidden] { display: none; }
`;

/**
 * The art map's starting scale in device pixels a game pixel, a whole number so its pixels stay square
 * and sharp: a floor that fits is drawn as large as it fits (up to four); a bigger place at one, which
 * shows several times what the console's picture does.
 */
const mapScale = (art: { width: number; height: number }, viewW: number, viewH: number): number =>
  Math.max(1, Math.min(4, Math.floor(Math.min(viewW / art.width, viewH / art.height))));
const sharedMap = mapPanelOf("phantasy-star-4", mapName, { baseScale: mapScale, trim: true, goalPanel: "quests" });
// Give a newly explored room enough space to read, without changing scale as the map fills in.
const exploredMap = mapPanelOf("phantasy-star-4", mapName, {
  baseScale: (art, w, h) => Math.max(mapScale(art, w, h), Math.min(2, Math.floor(w / 320), Math.floor(h / 224))),
  trim: true,
  goalPanel: "quests",
});

function strip(more: PS4More, size: PanelSize, interactive: boolean): string {
  const narrow = narrowOf(size);
  return more.party
    .map((m) => {
      const card = memberCard(more, m, more.party.length, narrow);
      const cls = m.down ? "box down" : "box";
      return interactive
        ? `<button type="button" class="${cls}" data-member="${m.id}" aria-label="${esc(m.name)}: open Party">${card}</button>`
        : `<div class="${cls}">${card}</div>`;
    })
    .join("");
}

export const ps4MapPanel: PagePanel<PanelViews> = {
  ...sharedMap,
  tabLabel: (views) => (views.goal && views.area.on ? (mapName(views.area.map) ?? null) : null),
  draw(host, views, size, tools) {
    const root = rootOf(host, "p4-map", size, CSS);
    if (!root.firstElementChild) {
      root.innerHTML = `<div class="zone"><div class="map" style="height:100%"></div><span class="chests"></span></div><div class="scroll"></div><div class="party"></div>`;
      root.querySelector(".party")!.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-member]");
        if (!b || !tools) return;
        pickMember(Number(b.dataset.member));
        tools.show("party");
      });
    }
    const [zone, card, bottom] = root.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
    const more = views.more;
    // No checklist over a scene. Clear the previous map as it may belong to a different save.
    const story = views.scene === "other" && !views.loading && !views.art?.party;
    zone.hidden = story;
    card.hidden = !story;
    paint(card, story ? '<span class="dim">The map returns when you can move.</span>' : "");
    // Not in a short column, where it would leave the map a slit: Party has a place of its own there.
    const showStrip = !!more && more.party.length > 0 && size.height > size.mm * (narrowOf(size) ? 110 : 60);
    bottom.hidden = !showStrip;
    paint(bottom, showStrip ? strip(more!, size, !!tools) : "");
    const count = views.area.chestCount;
    const chests = zone.querySelector<HTMLElement>(".chests")!;
    chests.hidden = story || !count || !views.art?.on || views.mapStyle === "simple";
    paint(chests, !count || chests.hidden ? "" : count.opened >= count.total ? "All chests open" : `Chests ${count.opened}/${count.total}`);
    if (story) {
      if (zone.firstElementChild!.firstChild) zone.firstElementChild!.replaceChildren();
      return;
    }
    const used = showStrip ? bottom.getBoundingClientRect().height + size.mm * 1.2 : 0;
    // The goal's row is taller here than the shared map counts (pagepanels.ts mapFit: nine units, eleven in a column).
    const height = Math.max(0, size.height - used);
    const map = views.unexplored === "hidden" ? exploredMap : sharedMap;
    map.draw(
      zone.firstElementChild as HTMLElement,
      views,
      { ...size, height: height - size.mm * ((narrowOf(size) ? 15 : 12) - (height > size.width ? 11 : 9)) },
      tools,
    );
  },
};
