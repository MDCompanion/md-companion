// The panel surface's tabs: a tab picked shows its own panel's contents at once, following the game
// resumes on a change of place, and a panel that cannot draw says so instead of leaving another
// panel's contents under its tab. A small stand-in for the page's elements (no browser here).

import { test } from "node:test";
import assert from "node:assert/strict";
import type { PagePanel, PagePanels } from "../../companion-kit/src/pagepanels.ts";
import { drewAlready } from "../../games/shared/panelfit.ts";
import type { ViewsMessage } from "../panelchannel.ts";

class FakeEl {
  tagName: string;
  className = "";
  hidden = false;
  textContent = "";
  dataset: Record<string, string> = {};
  style = { setProperty() {}, width: "", height: "" };
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  private listeners = new Map<string, Array<() => void>>();
  private classes = new Set<string>();
  classList = {
    toggle: (name: string, force?: boolean) => {
      const on = force ?? !this.classes.has(name);
      if (on) this.classes.add(name);
      else this.classes.delete(name);
      return on;
    },
    add: (...names: string[]) =>
      names.forEach((n) => {
        this.classes.add(n);
      }),
    remove: (...names: string[]) =>
      names.forEach((n) => {
        this.classes.delete(n);
      }),
    contains: (name: string) => this.classes.has(name),
  };
  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  append(...nodes: FakeEl[]): void {
    for (const n of nodes) this.appendChild(n);
  }
  appendChild(node: FakeEl): FakeEl {
    node.parent = this;
    this.children.push(node);
    return node;
  }
  replaceChildren(...nodes: FakeEl[]): void {
    for (const c of this.children) c.parent = null;
    this.children = [];
    this.append(...nodes);
  }
  setAttribute(): void {}
  removeAttribute(name: string): void {
    if (name === "data-back") Reflect.deleteProperty(this.dataset, "back");
  }
  focus(): void {}
  getClientRects(): object[] {
    for (let node: FakeEl | null = this; node; node = node.parent) if (node.hidden) return [];
    return [{}];
  }
  addEventListener(type: string, fn: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  click(): void {
    for (const fn of this.listeners.get("click") ?? []) fn();
  }
  contains(node: FakeEl | null): boolean {
    for (let n = node; n; n = n.parent) if (n === this) return true;
    return false;
  }
  private all(): FakeEl[] {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  querySelectorAll(selector: string): FakeEl[] {
    if (selector.startsWith(".")) return this.all().filter((e) => e.className === selector.slice(1));
    if (selector === "[data-back]") return this.all().filter((e) => "back" in e.dataset);
    if (selector === "button") return this.all().filter((e) => e.tagName === "BUTTON");
    return [];
  }
  querySelector(selector: string): FakeEl | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  /** The text of this element and everything under it. */
  text(): string {
    return this.textContent + this.children.map((c) => c.text()).join("");
  }
}

const fakeDocument = { createElement: (tag: string) => new FakeEl(tag), head: new FakeEl("head"), title: "" };
Object.assign(globalThis, { document: fakeDocument });
const { PanelSurface } = await import("../panelpage.ts");

interface Views {
  place: string;
  n: number;
}

/** A panel that writes its own name and the views' number. */
function plain(id: string): PagePanel<Views> {
  return {
    id,
    title: id.toUpperCase(),
    draw(root, views) {
      const d = document.createElement("div") as unknown as HTMLElement;
      d.textContent = `${id}${views.n}`;
      root.replaceChildren(d);
    },
  };
}

/** A panel that skips what it has already drawn, as the games' panels do (a box of its own under the body). */
function skipping(id: string): PagePanel<Views> {
  return {
    id,
    title: id.toUpperCase(),
    draw(root, views, size) {
      let box = root.querySelector<HTMLElement>(`.${id}`) as unknown as FakeEl | null;
      if (!box) {
        box = new FakeEl("div");
        box.className = id;
        root.replaceChildren(box as unknown as HTMLElement);
      }
      if (drewAlready(box as unknown as HTMLElement, { n: views.n }, size)) return;
      box.textContent = `${id}${views.n}`;
    },
  };
}

const message = (place: string, n = 1): ViewsMessage => ({ kind: "views", game: "g", title: "G", frame: n, views: { place, n } });

function surface(panels: PagePanel<Views>[], follow?: (v: Views) => string | null) {
  const host = new FakeEl("div");
  const lookup = (game: string): PagePanels<Views> | undefined => (game === "g" ? { panels, follow } : undefined);
  const s = new PanelSurface(host as unknown as HTMLElement, lookup as never, { width: 640, height: 480, mm: 7 }, { nav: "tabs" });
  const root = host.children[0];
  const body = root.children[0];
  const tab = (id: string) => root.children[1].children.find((b) => b.dataset.id === id)!;
  return { s, body, tab, marked: () => root.children[1].children.filter((b) => b.classList.contains("on")).map((b) => b.dataset.id) };
}

test("a conditional reference disappears from the picker, direct links and the current view on an earlier load", () => {
  const host = new FakeEl("div");
  const group: PagePanels<Views> = {
    panels: [
      plain("map"),
      plain("party"),
      { ...plain("notes"), menuOnly: "reference", referenceWhen: (v) => v.n > 1 },
      { ...plain("saves"), menuOnly: true },
    ],
  };
  const s = new PanelSurface(
    host as unknown as HTMLElement,
    () => group as never,
    { width: 640, height: 480, mm: 7 },
    { nav: "row", show: "notes" },
  );
  const [body, , menu] = host.children[0].children;
  s.update(message("walking"));
  s.choose("notes");
  assert.equal(body.text(), "map1");
  s.toggleList(true);
  assert.doesNotMatch(menu.text(), /NOTES/);
  assert.match(menu.text(), /SAVES/);
  s.back();
  s.update(message("walking", 2));
  s.choose("party");
  s.toggleList(true);
  menu
    .querySelectorAll("button")
    .find((b) => b.dataset.id === "notes")!
    .click();
  assert.equal(body.text(), "notes2");
  s.update(message("walking"));
  assert.equal(body.text(), "party1");
  assert.equal(s.back(), false);
  s.update(message("walking", 3));
  assert.equal(body.text(), "party3");
  s.toggleList(true);
  s.update(message("walking"));
  assert.doesNotMatch(menu.text(), /NOTES/);
});

test("a temporary tab appears even on the first frame and yields to a manual pick until it closes", () => {
  const host = new FakeEl("div");
  const group: PagePanels<Views> = { panels: [plain("a"), plain("b")], temporary: (v) => (v.place === "store" ? plain("shop") : null) };
  const s = new PanelSurface(host as unknown as HTMLElement, () => group as never, { width: 640, height: 480, mm: 7 }, { nav: "tabs" });
  const tabs = () => host.children[0].children[1].children;
  s.update(message("store"));
  assert.equal(s.shownPanel(), "shop");
  tabs()[1].click();
  s.update(message("store", 2));
  assert.equal(s.shownPanel(), "b");
  s.update(message("town"));
  assert.equal(tabs().length, 2);
  s.update(message("store"));
  assert.equal(s.shownPanel(), "shop");
});

test("a tab picked shows its own panel's contents at once, and the marker agrees", () => {
  const { s, body, tab, marked } = surface([plain("a"), plain("b"), skipping("c"), skipping("d")]);
  s.update(message("x"));
  assert.equal(body.text(), "a1");
  for (const id of ["b", "c", "d", "a", "d", "c", "b"]) {
    tab(id).click();
    assert.deepEqual(marked(), [id]);
    assert.equal(body.text(), `${id}1`, `the body holds ${id}`);
  }
  // The same views again (the game page repeats them each second) change nothing.
  s.update(message("x"));
  assert.equal(body.text(), "b1");
  // Picking the tab already shown draws it again rather than leaving the body empty.
  tab("c").click();
  tab("c").click();
  assert.equal(body.text(), "c1");
  s.update(message("x", 2));
  assert.equal(body.text(), "c2");
});

test("a picked tab holds while the place stays, and following resumes on a change of place", () => {
  const follow = (v: Views) => (v.place === "bridge" ? "a" : v.place === "rooms" ? "b" : v.place === "map" ? "c" : null);
  const { s, body, tab, marked } = surface([plain("a"), plain("b"), plain("c")], follow);
  s.update(message("bridge"));
  assert.equal(body.text(), "a1");
  tab("c").click();
  s.update(message("bridge", 2));
  s.update(message("bridge", 3));
  assert.deepEqual([marked(), body.text()], [["c"], "c3"], "held on the picked tab");
  s.update(message("rooms", 4));
  assert.deepEqual([marked(), body.text()], [["b"], "b4"], "a change of place is followed at once");
  tab("a").click();
  s.update(message("rooms", 5));
  assert.deepEqual([marked(), body.text()], [["a"], "a5"], "and a pick holds again");
  s.update(message("map", 6));
  assert.deepEqual([marked(), body.text()], [["c"], "c6"]);
});

test("a panel that cannot draw says so, and never leaves another panel's contents under its tab", () => {
  const broken: PagePanel<Views> = {
    id: "z",
    title: "Z",
    draw(_root, views) {
      if (views.n < 3) throw new Error("not enough views");
      plain("z").draw(_root, views, { width: 1, height: 1, mm: 1 });
    },
  };
  const { s, body, tab, marked } = surface([plain("a"), broken]);
  const errors: unknown[][] = [];
  const log = console.error;
  console.error = (...args: unknown[]) => void errors.push(args);
  try {
    s.update(message("x", 1));
    tab("z").click();
    assert.deepEqual(marked(), ["z"]);
    assert.equal(body.text(), "Z could not be drawn just now.");
    assert.equal(errors.length, 1);
    s.update(message("x", 3));
    assert.equal(body.text(), "z3", "the next views try again");
  } finally {
    console.error = log;
  }
});

test("Menu separates player controls, holds a choice and returns to the last game panel", () => {
  const host = new FakeEl("div");
  const game = [plain("map"), plain("party")];
  const controls: PagePanel<Views>[] = ["saves", "tweaks", "layer"].map((id) => ({ ...plain(id), menuOnly: true }));
  const group: PagePanels<Views> = { panels: [...game, ...controls], follow: (v) => v.place };
  const s = new PanelSurface(host as unknown as HTMLElement, () => group as never, { width: 640, height: 480, mm: 7 }, { nav: "row" });
  const [body, footer, menu] = host.children[0].children;
  const tap = () => footer.querySelector(".pp-name")!.click();
  s.update(message("map"));
  assert.equal(footer.querySelector(".pp-action")!.text(), "All panels");
  assert.ok(s.step(-1));
  assert.equal(body.text(), "party1");
  assert.ok(s.step(1));
  assert.equal(body.text(), "map1");
  for (const control of controls) {
    s.choose("party");
    tap();
    assert.equal(menu.hidden, false);
    assert.deepEqual(
      menu.children.slice(0, 2).map((g) => g.children.map((b) => b.dataset.id)),
      [
        ["map", "party"],
        ["saves", "tweaks", "layer"],
      ],
    );
    assert.equal(s.step(-1), false);
    menu
      .querySelectorAll("button")
      .find((b) => b.dataset.id === control.id)!
      .click();
    assert.equal(footer.querySelector(".pp-title")!.text(), control.title);
    assert.equal(footer.querySelector(".pp-action")!.text(), "Back");
    s.update(message("party", 2));
    s.update(message("map", 3));
    assert.equal(s.step(1), false);
    assert.equal(body.text(), control.id + "3");
    tap();
    assert.equal(body.text(), "party3");
  }
  tap();
  assert.equal(s.back(), true);
  assert.equal(menu.hidden, true);
});

test("a game with only controls still opens the picker, then switches games without stale choices", () => {
  const host = new FakeEl("div");
  const saves = { ...plain("saves"), menuOnly: true };
  const group = (id: string) => ({ panels: id === "g" ? [saves] : [plain("only"), saves] });
  const s = new PanelSurface(host as unknown as HTMLElement, group as never, { width: 640, height: 480, mm: 7 }, { nav: "row" });
  const [body, footer, menu] = host.children[0].children;
  s.update(message("town"));
  assert.equal(body.text(), "saves1");
  assert.equal(footer.hidden, false);
  assert.equal(s.step(1), false);
  footer.querySelector(".pp-name")!.click();
  assert.equal(menu.hidden, false);
  s.update({ ...message("town"), game: "other" });
  assert.equal(menu.hidden, true);
  assert.equal(body.text(), "only1");
  assert.equal(s.step(1), false);
  s.choose("saves");
  assert.equal(s.back(), true);
  assert.equal(body.text(), "only1");
});

test("Phantasy Star IV switches one primary destination by scene and keeps references reachable", async () => {
  const { pagePanels } = await import("../../games/phantasy-star-4/companion/pagepanels.ts");
  const { cycle } = await import("../panelpage.ts");
  assert.deepEqual(
    cycle(pagePanels).map((p) => p.id),
    ["map", "party"],
  );
  const host = new FakeEl("div");
  // Run the game's scene choices and menu placement with a tiny drawing in place of the map.
  const group: PagePanels<Views> = {
    context: {
      slot: pagePanels.context!.slot,
      current: (v) => {
        const p = pagePanels.context!.current({ scene: v.place, shop: v.place === "shop" ? {} : null } as never);
        return plain(p.id);
      },
    },
    panels: [...pagePanels.panels.map((p) => ({ ...plain(p.id), menuOnly: p.menuOnly })), { ...plain("saves"), menuOnly: true }],
  };
  const s = new PanelSurface(host as unknown as HTMLElement, () => group as never, { width: 640, height: 480, mm: 7 }, { nav: "row" });
  const [body, footer, menu] = host.children[0].children;
  const buttons = () => menu.children[0].children.map((b) => b.dataset.id);
  s.update(message("walking"));
  assert.equal(body.text(), "map1");
  s.step(1);
  assert.equal(body.text(), "party1");
  s.choose("bag");
  assert.equal(body.text(), "bag1");
  assert.ok(s.back());
  assert.equal(body.text(), "party1");
  s.toggleList(true);
  assert.deepEqual(buttons(), ["map", "party", "battle", "quests"]);
  menu
    .querySelectorAll("button")
    .find((b) => b.dataset.id === "quests")!
    .click();
  assert.equal(body.text(), "quests1");
  assert.ok(s.back());
  s.choose("battle");
  s.update(message("battle", 2));
  assert.equal(body.text(), "battle2");
  assert.equal(footer.querySelector(".pp-action")!.text(), "All panels");
  s.toggleList(true);
  assert.deepEqual(buttons(), ["map", "party", "quests"]);
  s.back();
  s.step(1);
  s.update(message("shop", 3));
  assert.equal(body.text(), "shop3");
  s.choose("saves");
  s.update(message("walking", 4));
  assert.equal(body.text(), "saves4");
  s.back();
  assert.equal(body.text(), "map4", "Back follows the current scene even before the next update");
  s.update(message("walking", 5));
  assert.equal(body.text(), "map5");
  s.choose("party");
  s.update(message("battle", 6));
  assert.equal(body.text(), "battle6");
  s.update(message("walking", 7));
  assert.equal(body.text(), "map7");
});

test("resuming automatic following restores Menu and arrows, but leaves player controls alone", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const host = new FakeEl("div");
  const group: PagePanels<Views> = {
    panels: [plain("map"), plain("party"), { ...plain("items"), menuOnly: "detail" }, { ...plain("saves"), menuOnly: true }],
    follow: () => "map",
  };
  const s = new PanelSurface(host as unknown as HTMLElement, () => group as never, { width: 640, height: 480, mm: 7 }, { nav: "row" });
  const [body, footer] = host.children[0].children;
  s.update(message("town"));
  s.choose("party");
  s.choose("items");
  t.mock.timers.tick(61000);
  s.update(message("town", 2));
  assert.equal(body.text(), "map2");
  assert.equal(footer.querySelector(".pp-action")!.text(), "All panels");
  assert.equal(footer.querySelector(".pp-chev")!.hidden, false);
  assert.equal(s.back(), false);
  s.choose("saves");
  t.mock.timers.tick(61000);
  s.update(message("town", 3));
  assert.equal(body.text(), "saves3");
});

test("a changing station can bring Map forward or yield to a pick, a question or Save states", async () => {
  const { pagePanels } = await import("../../games/starflight/companion/pagepanels.ts");
  const { cycle } = await import("../panelpage.ts");
  const { tabLetters } = await import("../overlayer.ts");
  const view = ({ place }: Views) =>
    ({
      state: {
        location: { class: place.startsWith("starport.") ? "starport" : place, screen: place },
        combat: place === "combat",
      },
    }) as never;
  const context = pagePanels.context!;
  const group: PagePanels<Views> = {
    context: {
      slot: context.slot,
      current: (v) => {
        const panel = context.current(view(v));
        return { ...plain(panel.id), title: panel.title };
      },
      focus: (v) => context.focus!(view(v)),
    },
    panels: [
      ...pagePanels.panels.map((p) => ({ ...plain(p.id), title: p.title, menuOnly: p.menuOnly })),
      { ...plain("saves"), menuOnly: true },
    ],
  };
  const host = new FakeEl("div");
  const surface = new PanelSurface(
    host as unknown as HTMLElement,
    () => group as never,
    { width: 640, height: 480, mm: 7 },
    { nav: "row" },
  );
  const [body, footer, menu] = host.children[0].children;
  const title = () => footer.querySelector(".pp-title")!.text();
  const choices = () => {
    surface.toggleList(true);
    const titles = menu.children[0].children.map((b) => b.text());
    surface.back();
    return titles;
  };
  assert.deepEqual(
    cycle(pagePanels).map((p) => p.id),
    ["map", "bridge"],
  );
  surface.update(message("hyperspace"));
  assert.equal(title(), "Map");
  assert.deepEqual(choices(), ["Map", "Bridge", "Mission", "Planets", "Log", "Ship"]);
  surface.step(1);
  surface.update(message("hyperspace", 2));
  assert.equal(title(), "Bridge");
  surface.update(message("system"));
  assert.equal(title(), "Map", "a new system brings the map back");
  surface.update(message("starport.corridor"));
  assert.equal(title(), "Doors");
  surface.update(message("starport.operations"));
  assert.equal(title(), "Mission");
  const ops = choices();
  assert.deepEqual(ops, ["Map", "Mission", "Planets", "Log", "Ship"]);
  assert.deepEqual(tabLetters(ops.slice(0, 2)), ["MA", "MI"]);
  const cancel = new FakeEl("button");
  cancel.dataset.back = "1";
  body.append(cancel);
  surface.update(message("system"));
  assert.equal(title(), "Mission", "keep the question open");
  body.replaceChildren();
  surface.update(message("system"));
  assert.equal(title(), "Map");
  surface.update(message("combat"));
  assert.equal(title(), "Fight");
  assert.deepEqual(choices(), ["Map", "Fight", "Mission", "Planets", "Log", "Ship"]);
  surface.choose("journal");
  surface.choose("map");
  surface.update(message("combat", 2));
  assert.equal(title(), "Map", "keep a location opened from the log");
  surface.choose("saves");
  surface.update(message("surface"));
  assert.equal(title(), "SAVES");
  assert.ok(surface.back());
  assert.equal(title(), "Map");
  assert.deepEqual(choices(), ["Map", "Ship", "Mission", "Planets", "Log"]);
  assert.ok(surface.step(1));
  assert.equal(title(), "Ship");
  surface.update(message("hyperspace"));
  assert.equal(title(), "Map");
});

test("a split map opens references locally and sends a link to an active station in the other pane", () => {
  const station = plain("mission");
  const references: PagePanels<Views> = {
    context: { slot: "orders", current: (v) => (v.place === "port" ? station : plain("orders")), focus: () => "orders" },
    panels: [plain("map"), { ...station, menuOnly: "reference" }],
  };
  const host = new FakeEl("div");
  const peer: string[] = [];
  const s = new PanelSurface(
    host as unknown as HTMLElement,
    () => references as never,
    { width: 640, height: 480, mm: 7 },
    { nav: "tabs", showOther: (id) => peer.push(id) },
  );
  s.update(message("flight"));
  s.choose("mission");
  assert.equal(s.shownPanel(), "mission");
  assert.ok(s.back());
  assert.equal(s.shownPanel(), "map");
  s.update(message("port"));
  s.choose("mission");
  assert.deepEqual(peer, ["orders"]);
  assert.equal(s.shownPanel(), "map");
  assert.equal(s.back(), false);
});

test("optional controls join the row immediately and keep one Menu entry each", () => {
  const host = new FakeEl("div");
  const opts = new Set<string>();
  const saves = { ...plain("saves"), menuOnly: true };
  const tweaks = { ...plain("tweaks"), menuOnly: true };
  const layer = { ...plain("layer"), menuOnly: true };
  const panels = [plain("map"), plain("party"), saves, tweaks, layer];
  const lookup = (game: string) => ({ panels: game === "g" ? panels : [saves], follow: (v: Views) => v.place });
  const s = new PanelSurface(
    host as unknown as HTMLElement,
    lookup as never,
    { width: 640, height: 480, mm: 7 },
    {
      nav: "row",
      extraTab: (id) => opts.has(id),
    },
  );
  const [body, footer, menu] = host.children[0].children;
  s.update(message("map"));
  s.choose("saves");
  assert.equal(s.step(1), false);
  opts.add("saves");
  s.redraw();
  assert.equal(body.text(), "saves1");
  assert.equal(footer.querySelector(".pp-action")!.text(), "All panels");
  assert.equal(s.back(), false);
  assert.ok(s.step(-1));
  assert.equal(body.text(), "party1");
  assert.ok(s.step(1));
  s.update(message("map", 2));
  s.update(message("party", 3));
  assert.equal(body.text(), "saves3");
  opts.add("tweaks");
  s.redraw();
  assert.ok(s.step(1));
  assert.equal(body.text(), "tweaks3");
  s.toggleList(true);
  assert.deepEqual(
    menu
      .querySelectorAll("button")
      .slice(0, -1)
      .map((b) => b.dataset.id),
    ["map", "party", "saves", "tweaks", "layer"],
  );
  assert.ok(s.back());
  opts.delete("tweaks");
  s.redraw();
  assert.equal(body.text(), "tweaks3");
  assert.equal(footer.querySelector(".pp-action")!.text(), "Back");
  assert.ok(s.back());
  assert.equal(body.text(), "saves3");
  s.update({ ...message("map"), game: "other" });
  assert.equal(body.text(), "saves1");
  assert.equal(s.step(1), false);
  assert.equal(footer.hidden, false);
  s.toggleList(true);
  assert.deepEqual(
    menu.querySelectorAll("button").map((b) => b.text()),
    ["SAVES", "Back"],
  );
  assert.ok(s.back());
  opts.delete("saves");
  s.redraw();
  assert.equal(footer.querySelector(".pp-action")!.text(), "All panels");
});

test("tab choices survive reopening and another surface can update just one choice", async () => {
  const { PanelTabPreferences } = await import("../paneltabprefs.ts");
  const data = new Map<string, string>();
  const host = Object.assign(new EventTarget(), {
    localStorage: { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) },
  });
  const prefs = new PanelTabPreferences(host as unknown as Window);
  assert.deepEqual([prefs.has("saves"), prefs.has("tweaks")], [false, false]);
  prefs.set("saves", true);
  const other = new PanelTabPreferences(host as unknown as Window);
  assert.deepEqual([other.has("saves"), other.has("tweaks"), other.has("layer")], [true, false, false]);
  let notices = 0;
  other.onChange(() => notices++);
  prefs.set("tweaks", true);
  host.dispatchEvent(Object.assign(new Event("storage"), { key: "psc.showAsTab.tweaks", newValue: "1" }));
  assert.deepEqual([other.has("saves"), other.has("tweaks"), notices], [true, true, 1]);
  const denied = Object.defineProperty(new EventTarget(), "localStorage", {
    get() {
      throw new Error("Storage denied");
    },
  });
  const session = new PanelTabPreferences(denied as unknown as Window);
  session.set("saves", true);
  assert.deepEqual([session.has("saves"), session.has("tweaks")], [true, false]);
});

test("selecting the same paused map twice redraws its cleared container", () => {
  const map: PagePanel<Views> = {
    id: "map",
    title: "Map",
    draw(root, view, size) {
      if (drewAlready(root, view, size)) return;
      const canvas = document.createElement("div");
      canvas.textContent = "village";
      root.replaceChildren(canvas);
    },
  };
  const { s: panel, body } = surface([map, plain("items")]);
  panel.update(message("village"));
  assert.equal(body.text(), "village");
  panel.choose("map");
  assert.equal(body.text(), "village");
  panel.step(1);
  assert.equal(body.text(), "items1");
  panel.step(-1);
  assert.equal(body.text(), "village");
});
