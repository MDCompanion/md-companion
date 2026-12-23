// Shared pieces of Shadowrun's character screens. The pictures are decoded
// from the cartridge at run time, never kept with the playthrough.
import type { PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import { base64ToBytes, VDP_LEVELS } from "../../shared/artmap.ts";
import { u16 } from "../../shared/bytes.ts";
import { redrawWithStyle } from "../../shared/panelstyle.ts";
import { ATTRIBUTE_NAMES, type StatusView } from "../panels.ts";
import type { FieldGuide, Profile } from "../fieldguide.ts";

export const TERMINAL_STYLE = `
.sr-deck{--gold:var(--gs-amber,#ffd46c);--ice:var(--gs-white,#eff6ff);--rule:var(--gs-steel,#80abc7);--glass:var(--gs-screen,#102332);
 display:flex; flex-direction:column; gap:calc(var(--mm)*1.6); height:100%; min-height:0; overflow:auto; font-size:calc(var(--mm)*4.2); line-height:1.16; overflow-wrap:anywhere; color:#c8dfed; scrollbar-width:thin}
.sr-deck * {box-sizing:border-box;min-width:0}
.sr-deck > *{flex-shrink:0}
.sr-deck .sr-title {font-size:calc(var(--mm)*5.4); color:var(--ice);line-height:1.13}
.sr-deck .sr-tag{font-size:calc(var(--mm)*3.6); color:var(--rule);line-height:1.2}
.sr-deck .sr-price{color:var(--gold)}
.sr-deck .sr-line {display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:calc(var(--mm)*1.2)}
.sr-deck .sr-banner {display:flex;align-items:center;justify-content:space-between;gap:calc(var(--mm)*1.4);border-bottom:2px solid var(--rule);padding-bottom:calc(var(--mm)*1.2);flex-wrap:wrap}
.sr-deck .sr-glass {background:var(--glass);padding:calc(var(--mm)*1.8);border-left:calc(var(--mm)*.65) solid var(--gold)}
.sr-deck .sr-navline {display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:calc(var(--mm)*1.4);text-align:center}
.sr-deck button {appearance:none;cursor:pointer;color:inherit;font:inherit;min-height:calc(var(--mm)*12);min-width:calc(var(--mm)*12);background:#101e2c;border:1px solid #6391ad;padding:calc(var(--mm)*.8) calc(var(--mm)*1.6);line-height:1.1}
.sr-deck button:focus-visible {outline:2px solid var(--gold);outline-offset:-3px}
.sr-deck button:disabled {cursor:default;opacity:.55}
.sr-deck button[aria-pressed=true]{color:var(--gold); box-shadow:inset 0 calc(var(--mm)*-.6) var(--gold)}
.sr-deck:has(.sr-selector) .sr-photo{width:calc(var(--mm)*27)}
.sr-deck .sr-photo {display:block;image-rendering:pixelated;width:calc(var(--mm)*32);height:auto;max-width:32%;align-self:flex-start;background:#000;box-shadow:0 0 0 1px var(--rule)}
.sr-deck .sr-person {display:flex;align-items:center;gap:calc(var(--mm)*2.6);padding:calc(var(--mm)*1.6);background:linear-gradient(110deg,var(--glass),transparent);border-top:1px solid var(--rule)}
.sr-deck .sr-person .sr-details {flex:1}
.sr-deck .sr-details {display:grid;gap:calc(var(--mm)*1.05);grid-template-columns:minmax(0,1fr)}
.sr-deck .sr-vital{display:grid;grid-template-columns:8ch minmax(0,1fr) 4ch;align-items:center;gap:calc(var(--mm)*1.4)}
.sr-deck .sr-vital .sr-num {text-align:right;color:var(--ice)}
.sr-deck .sr-meter {height:calc(var(--mm)*3.7); overflow:hidden;background:#0c171f;display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:calc(var(--mm)*.44)}
.sr-meter i{background:#24333b}
.sr-meter i.on {background:#69d985}
.sr-meter.mental i.on {background:#80bbfa}
.sr-deck .sr-dangertext, .sr-deck .sr-vital.low .sr-num {color:#ff8680}
.sr-meter.low i.on {background:#ff7268}
.sr-deck .sr-attributes {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:calc(var(--mm)*4);row-gap:calc(var(--mm)*.5)}
.sr-deck .sr-attributes .sr-line {border-bottom:1px solid #2b414e;padding:calc(var(--mm)*.35) 0}
.sr-deck .sr-attributes b {color:var(--ice)}
.sr-deck .sr-selector {display:flex;flex-wrap:wrap;gap:calc(var(--mm)*1.5)}
.sr-deck .sr-selector button {flex:auto}
.sr-deck.sr-log, .sr-deck.sr-taxi{overflow:auto}
.sr-deck .sr-history{display:grid;gap:calc(var(--mm)*1.6)}
.sr-deck .sr-history[hidden]{display:none}
.sr-deck .sr-stocks{display:grid;gap:calc(var(--mm)*.6)}
.sr-deck .sr-stockline{border-bottom:1px solid #324655;padding:calc(var(--mm)*.5) 0;display:grid;grid-template-columns:minmax(0,1fr) auto}
.sr-deck .sr-note {color:var(--ice);line-height:1.26}
.sr-deck.skinny .sr-attributes {grid-template-columns: minmax(0,1fr);row-gap:0}
.sr-deck.skinny {gap:calc(var(--mm)*1);font-size:calc(var(--mm)*3.9)}
.sr-deck.skinny .sr-attributes .sr-line {padding:calc(var(--mm)*.15) 0}
.sr-deck.skinny.pairs .sr-attributes{grid-template-columns:repeat(2,minmax(0,1fr));column-gap:calc(var(--mm)*1.2)}
.sr-deck.skinny.pairs .sr-attributes .sr-line:nth-child(5),.sr-deck.skinny.pairs .sr-attributes .sr-line:nth-child(6){grid-column:1/-1}
.sr-deck.skinny .sr-title {font-size:calc(var(--mm)*4.4)}
.sr-deck.skinny .sr-vital {grid-template-columns:minmax(0,1fr) auto;gap:calc(var(--mm)*.4)}
.sr-deck.skinny .sr-meter {grid-row:2;grid-column:1/-1}
.sr-deck.skinny .sr-person {align-items:flex-start;gap:calc(var(--mm)*1.5)}
.sr-deck.skinny .sr-photo {max-width:25%}
.sr-deck.skinny .sr-line{flex-wrap:wrap}
`;

export function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ""): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = cls;
  if (text) el.textContent = text;
  return el;
}
export const div = (cls: string, text = "") => node("div", cls, text);
export const price = (n: number) => "¥" + n.toLocaleString("en-US");
export function line(...pieces: HTMLElement[]): HTMLElement {
  const row = div("sr-line");
  row.append(...pieces);
  return row;
}
export function action(text: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = node("button", "", text);
  b.type = "button";
  b.setAttribute("aria-label", label);
  b.addEventListener("click", onClick);
  return b;
}
export function nav(title: string, sub: string, kind: string, step: (delta: number) => void): HTMLElement {
  const bar = div("sr-navline"),
    middle = div("");
  middle.append(div("sr-title", title), div("sr-tag", sub));
  bar.append(
    action("<", "Previous " + kind, () => step(-1)),
    middle,
    action(">", "Next " + kind, () => step(1)),
  );
  return bar;
}
/** Page long lists in whole rows, with one stable pair of targets. Keep
 * the buttons themselves mounted so that a second D-pad press works. */
export function pages(rows: HTMLElement[], perPage: number, label: string, tag: "div" | "ul" = "div", cls = ""): HTMLElement {
  const body = div("sr-details"),
    group = node(tag, cls);
  const count = Math.ceil(rows.length / perPage);
  let at = 0;
  const caption = div("sr-tag");
  const step = (by: number) => {
    at = (at + by + count) % count;
    caption.textContent = label + "   " + (at + 1) + " / " + count;
    group.replaceChildren(...rows.slice(at * perPage, (at + 1) * perPage));
  };
  body.append(group);
  if (count > 1) {
    const nav = div("sr-navline");
    nav.append(
      action("<", "Previous " + label, () => step(-1)),
      caption,
      action(">", "Next " + label, () => step(1)),
    );
    body.append(nav);
  }
  if (count) step(0);
  return body;
}
export function deck(size: PanelSize): HTMLElement {
  return div("sr-deck" + (size.width < 100 * size.mm ? (size.width >= 57 * size.mm ? " skinny pairs" : " skinny") : ""));
}
export function present(root: HTMLElement, body: HTMLElement): void {
  const previous = root.contains(document.activeElement) ? document.activeElement?.getAttribute("aria-label") : null;
  const scroll = root.querySelector(".sr-deck")?.scrollTop ?? 0;
  redrawWithStyle(root, () => root.replaceChildren(body));
  body.scrollTop = scroll;
  if (previous)
    Array.from(body.querySelectorAll("button"))
      .find((b) => b.getAttribute("aria-label") === previous)
      ?.focus({ preventScroll: true });
}
export function photo(image: string, width = 64, height = 80): HTMLCanvasElement | null {
  const data = base64ToBytes(image);
  if (!data || data.length !== 32 + (width * height) / 2) return null;
  const out = node("canvas", "sr-photo");
  out.width = width;
  out.height = height;
  out.setAttribute("aria-hidden", "true");
  const ctx = out.getContext("2d")!;
  const pic = ctx.createImageData(width, height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const code = data[32 + ((y >> 3) * (width >> 3) + (x >> 3)) * 32 + (y & 7) * 4 + ((x & 7) >> 1)];
      const c = x & 1 ? code & 15 : code >> 4;
      const value = u16(data, c * 2);
      const i = (y * width + x) * 4;
      pic.data[i] = VDP_LEVELS[(value >> 1) & 7];
      pic.data[i + 1] = VDP_LEVELS[(value >> 5) & 7];
      pic.data[i + 2] = VDP_LEVELS[(value >> 9) & 7];
      pic.data[i + 3] = 255;
    }
  ctx.putImageData(pic, 0, 0);
  return out;
}
export function vital(label: string, value: number): HTMLElement {
  const low = value <= 3 ? " low" : "";
  const row = div("sr-vital" + low);
  const meter = div("sr-meter" + low + (label === "Mental" ? " mental" : ""));
  for (let i = 0; i < 10; i++) meter.append(node("i", i < value ? "on" : ""));
  row.append(div("", label), meter, div("sr-num", value * 10 + "%"));
  return row;
}
function stats(values: number[], member?: StatusView): HTMLElement {
  const grid = div("sr-attributes");
  const add = (name: string, value: string | number) => grid.append(line(div("", name), node("b", "", String(value))));
  for (const [i, v] of values.entries()) add(ATTRIBUTE_NAMES[i], v);
  if (member) {
    add("Essence", (member.essenceTenths / 10).toFixed(1));
    add("Magic", member.magic);
  }
  return grid;
}
export function ammo(profile: Profile): string {
  const w = profile.weapon;
  if (w.rounds === null) return "";
  if (w.clips === null) return w.rounds + " left";
  return w.rounds + (profile.capacity ? "/" + profile.capacity : "") + " rounds  " + w.clips + " clip" + (w.clips === 1 ? "" : "s");
}
export function person(profile: Profile, member?: StatusView): HTMLElement {
  const box = div("sr-person"),
    info = div("sr-details"),
    pic = photo(profile.face);
  if (pic) box.append(pic);
  box.append(info);
  const alert = member ? Math.min(member.physical, member.mental) : 10;
  info.append(
    line(
      div("sr-title", profile.name),
      div(alert <= 3 ? "sr-dangertext" : "sr-price", alert === 0 ? "Down" : alert <= 3 ? "Low" : profile.term),
    ),
  );
  if (member) info.append(vital("Physical", member.physical), vital("Mental", member.mental));
  info.append(div("sr-note", profile.weapon.name));
  if (member && ammo(profile)) info.append(div(profile.weapon.rounds === 0 ? "sr-dangertext" : "sr-price", ammo(profile)));
  if (alert <= 3 && profile.term) info.append(div("sr-tag", profile.term));
  return box;
}
export function roster(size: PanelSize, guide: FieldGuide, party: StatusView[], index: number, choose: (n: number) => void): HTMLElement {
  const body = deck(size);
  const who = guide.crew[index] ?? guide.crew[0],
    statsNow = party[index] ?? party[0];
  const head = line(div("sr-title", "Crew"), div("sr-price", price(party[0].nuyen)), div("", statsNow.karma + " karma"));
  head.className = "sr-banner";
  body.append(head);
  if (guide.crew.length > 1) {
    const tabs = div("sr-selector");
    guide.crew.forEach((p, i) => {
      const button = action(p.name, "Inspect " + p.name, () => choose(i));
      button.setAttribute("aria-pressed", String(i === index));
      tabs.append(button);
    });
    body.append(tabs);
  }
  body.append(person(who, statsNow), stats(statsNow.attributes, statsNow));
  return body;
}
export function hiring(size: PanelSize, guide: FieldGuide, party: StatusView[]): HTMLElement {
  const body = deck(size),
    c = guide.candidate,
    wallet = party[0].nuyen;
  const head = line(div("sr-title", c ? "Hiring" : "On the team"), div("sr-price", price(wallet)));
  head.className = "sr-banner";
  body.append(head);
  if (c) {
    body.append(person(c.member), stats(c.attributes));
    if (c.fees) {
      const quotes = div("sr-glass sr-details");
      for (const [i, fee] of c.fees.entries())
        quotes.append(
          line(
            div("", i ? "For life" : "One run"),
            div("sr-price", price(fee)),
            div(fee > wallet ? "sr-dangertext" : "", fee > wallet ? price(fee - wallet) + " short" : price(wallet - fee) + " left"),
          ),
        );
      body.append(quotes);
    } else {
      const where =
        guide.screen === "recruit"
          ? "Ask about signing on to see both fees."
          : "Find " + c.member.name + " at Jackal's Lantern in Redmond. Ask about signing on.";
      body.append(div("sr-glass", where));
    }
  } else {
    for (let i = 1; i < guide.crew.length; i++) body.append(person(guide.crew[i], party[i]));
    if (guide.crew.length === 2 && party[1]) body.append(stats(party[1].attributes, party[1]));
    if (guide.crew.length === 1) body.append(div("sr-note", "No runners hired."));
  }
  return body;
}
