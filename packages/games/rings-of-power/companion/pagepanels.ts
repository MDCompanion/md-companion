import type { PagePanels, PagePanel, PanelSize, PanelTools } from "../../../companion-kit/src/pagepanels.ts";
import { el } from "../../shared/dom.ts";
import { attachZoom, type MapZoom } from "../../shared/mapzoom.ts";
import { drewAlready } from "../../shared/panelfit.ts";
import { gameStyleFromEvent, type GameStyleView } from "../../shared/gamestyle.ts";
import { bearing, errands, rings, openJourney, type Journey } from "../journey.ts";
import { LAND_BYTES, LAND_H, LAND_KEY, LAND_W, PLACES, seenFrom, square, written } from "../land.ts";
import { QUESTS } from "../quests.ts";
import { span } from "../figures.ts";
import { look } from "./panelstyle.ts";

const style = `
.rop{height:100%;overflow:auto;display:flex;flex-direction:column;gap:.55em;font:calc(5.2 * var(--mm))/1.3 system-ui;color:#f4e7c9;font-variant-numeric:tabular-nums}
.rop>*{flex:none}
.rop .supplies{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,8em),1fr));gap:.5em .8em}
.rop .members{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13.5em),1fr));gap:.5em .8em}
.rop .members .meter{margin:0 0 .15em}
.rop b{color:#ffd078}
.rop .stock{display:flex;justify-content:space-between;gap:.25em;flex-wrap:wrap;border-bottom:1px solid #485d56}
.rop .heading{display:flex;justify-content:space-between;align-items:center;gap:.4em}
.rop .heading button{min-height:calc(9 * var(--mm));padding:.1em .65em}
.rop .bar{display:flex;gap:.35em;flex-wrap:wrap}
.rop button{font:inherit;color:inherit;background:#193c39;border:1px solid #518276;border-radius:.3em;min-height:calc(12 * var(--mm));min-width:calc(12 * var(--mm));padding:.3em .65em;text-align:left}
.rop button[aria-pressed=true],.rop .row.on{color:#132427;background:#91d5be}
.rop canvas{flex:1 1 auto;min-height:calc(18 * var(--mm));height:0;width:100%;touch-action:none}
.rop .meter{display:block;width:100%;height:.28em;background:#2a3940;margin:.25em 0}
.rop .fill{display:block;height:100%;background:#76ceb1}
.rop .row{display:grid;gap:0 .5em;width:100%;padding:.12em .3em;border-bottom:1px solid #485d56}
.rop button.row{min-height:calc(8 * var(--mm));align-items:center}
.rop .row.on b{color:inherit}
.rop .right{text-align:right}
.rop .table .row{line-height:1.12}
.rop .table>.head{display:block;padding:.25em 0 .1em}
.rop button.row{margin:0 0 .1em}
.rop .ringrow{grid-template-columns:7.8em 1fr}
.rop .spell{grid-template-columns:6em 1fr 5em 5.6em}
.rop .learn{grid-template-columns:6em 1fr 5em;border-bottom:0}
.rop .taught{display:flex;justify-content:space-between;gap:.5em;padding:0 .3em .12em;line-height:1.12;border-bottom:1px solid #485d56}
.rop .foe{grid-template-columns:1fr 2em 5.4em 5.2em 4.6em}
.rop .best{grid-template-columns:1fr 6em 4.4em 5.2em}
.rop .sale{grid-template-columns:1fr 4em}
.rop .then{grid-template-columns:1fr 7em 1.2em 7em}
.rop .list button{min-height:calc(8 * var(--mm));padding:.1em .65em}
.rop .list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,11em),1fr));gap:.25em}
`;
function box(root: HTMLElement) {
  let b = root.querySelector<HTMLElement>(".rop");
  if (!b) {
    b = el("div", "rop");
    root.replaceChildren(b);
  }
  return b;
}
function line(name: string, n: number | string, max?: number) {
  const row = el("div", "stock " + (max ? name.toLowerCase() : ""));
  row.append(el("span", "", name), el("b", "", max === undefined ? String(n) : n + " / " + max));
  if (max) {
    const track = el("span", "meter"),
      fill = el("span", "fill");
    fill.style.width = Math.min(100, (100 * Number(n)) / max) + "%";
    track.append(fill);
    row.append(track);
  }
  return row;
}
function status(compact: boolean): PagePanel<Journey> {
  return {
    id: compact ? "dashboard" : "party",
    title: compact ? "Dashboard" : "Party",
    draw(root, v, size) {
      const b = box(root);
      if (drewAlready(b, [v.status, v.members, v.party, v.pin, v.done, v.goal, v.pace, v.casters], size)) return;
      b.replaceChildren();
      if (!v.status || !v.party) {
        if (!compact) b.textContent = "Start or load a game.";
        return;
      }
      const s = v.status;
      if (compact) b.append(line("Health", s.health));
      const supplies = el("div", "supplies");
      supplies.append(line("Food", s.food), line("Water", s.water), line("Gold", s.gold));
      b.append(supplies);
      if (!compact) {
        const members = el("div", "members");
        for (const p of v.members) {
          const card = el("div");
          const who = v.casters.find((c) => c.slot === p.slot - 1);
          card.append(
            line(who?.name ?? "Member " + p.slot, p.xp + " XP"),
            line("Health", p.health, p.maxHealth),
            line("Power", p.power, p.maxPower),
          );
          members.append(card);
        }
        b.append(members);
      }
      b.append(el("div", "", "X " + v.party.x + "   Y " + v.party.y + (v.pin ? "  ·  To pin: " + bearing(v.party, v.pin) : "")));
      // A full party takes the whole page; the goal has a page of its own.
      if (v.goal && (compact || v.members.length < 5)) b.append(el("b", "", v.goal));
      const next = errands.find((_, i) => !v.done[i]);
      if (next && (!v.goal || v.done.some(Boolean))) b.append(el("div", "", "Checklist · " + next));
    },
  };
}

/** How long food and water last at the pace of the last hours. */
function supplyLine(v: Journey): string {
  if (!v.status || !v.pace) return "";
  const last = (n: number, use: number) => (use ? span(n / use) : "long");
  return (
    "On ground like this the food lasts " + last(v.status.food, v.pace.food) + ", the water " + last(v.status.water, v.pace.water) + "."
  );
}
/** A row of cells; the last ones are figures, set to the right. */
function cells(kind: string, words: string[], figures: number, tag: "div" | "button" = "div") {
  const row = el(tag, "row " + kind);
  for (const [i, w] of words.entries()) row.append(el(i ? "span" : "b", i >= words.length - figures ? "right" : "", w));
  return row;
}
function press(label: string, fn: () => void, on?: boolean) {
  const button = el("button", "", label);
  button.onclick = fn;
  if (on !== undefined) button.setAttribute("aria-pressed", String(on));
  return button;
}
const where = (v: Journey, x: number, y: number) => written(x) + " " + written(y) + (v.party ? " · " + bearing(v.party, { x, y }) : "");

// The checklist and the rings are two panels, so each fits the second screen with nothing to scroll.
const listing = new WeakSet<HTMLElement>();
const goals: PagePanel<Journey> = {
  id: "goals",
  title: "Goals",
  draw(root, v, size, tools) {
    const b = box(root);
    const all = listing.has(root);
    if (drewAlready(b, [v.on, v.done, v.goal, v.steps, v.quest, v.way, v.pattern, v.party, all], size)) return;
    if (!v.on) {
      b.textContent = "Start or load a game.";
      return;
    }
    const turn = (to: boolean) => {
      if (to) listing.add(root);
      else listing.delete(root);
      goals.draw(root, v, size, tools);
    };
    if (all) {
      const list = el("div", "list");
      for (const [i, q] of QUESTS.entries()) {
        const pick = () => {
          tools?.act("quest:" + i);
          turn(false);
        };
        list.append(press((v.steps[i] >= q.steps.length ? "✓ " : "") + q.title, pick, i === v.quest));
      }
      b.replaceChildren(el("b", "head", "Choose a goal"), list);
      return;
    }
    const quest = QUESTS[v.quest],
      at = v.steps[v.quest],
      over = at >= quest.steps.length;
    b.replaceChildren(el("b", "head", quest.title), el("div", "", over ? "Done." : quest.aim), el("div", "bar"));
    b.querySelector(".bar")!.append(
      press(v.way ? "Hide the way" : "Show the way", () => tools?.act("way"), v.way),
      press("All goals", () => turn(true)),
    );
    if (v.way && !over) {
      const now = quest.steps[at],
        then = quest.steps[at + 1];
      b.append(el("b", "head", "Step " + (at + 1) + " of " + quest.steps.length));
      b.append(el("div", "", now.do), el("b", "", where(v, now.at[0], now.at[1])));
      if (v.pattern.length) {
        const walk = el("div");
        for (const words of [...v.pattern, "N, S, E and W as on the game's compass."]) walk.append(el("div", "", words));
        b.append(walk);
      }
      if (then) b.append(el("div", "", "Then: " + then.do));
    }
    if (quest.id === "school" && !v.way) {
      if (v.goal) b.append(el("b", "", v.goal));
      b.append(el("div", "", "Your own checklist:"));
      const table = el("div", "table");
      b.append(table);
      errands.forEach((words, i) => {
        const item = press((v.done[i] ? "✓ " : i + 1 + ". ") + words, () => tools?.act(i), v.done[i]);
        item.classList.add("row");
        table.append(item);
      });
    }
  },
};

const ringList: PagePanel<Journey> = {
  id: "rings",
  title: "Rings",
  draw(root, v, size, tools) {
    const b = box(root);
    if (drewAlready(b, [v.on, v.rings], size)) return;
    const flags = v.rings;
    if (!v.on || flags === null) {
      b.textContent = v.on ? "Waiting for the party inventory." : "Start or load a game.";
      return;
    }
    b.replaceChildren(el("b", "head", "Rings held · " + rings.filter((_, i) => flags & (1 << i)).length + " / " + rings.length));
    const table = el("div", "table");
    b.append(table);
    for (const [i, [name, lead]] of rings.entries()) {
      const row = cells("ringrow", [name, flags & (1 << i) ? "✓ Collected" : lead], 0, "button");
      row.onclick = () => {
        tools?.act("quest:" + QUESTS.findIndex((q) => q.id === "ring" + i));
        tools?.show("goals");
      };
      table.append(row);
    }
  },
};

/** The next of the party, for the one button that turns from one to another. */
function nextOf(v: Journey, slot: number) {
  const i = v.casters.findIndex((c) => c.slot === slot);
  return v.casters[(i + 1) % v.casters.length];
}
/** Which spells a page shows: known or to learn, and from which on. */
const shown = new WeakMap<HTMLElement, { learn: boolean; from: number }>();
const spells: PagePanel<Journey> = {
  id: "spells",
  title: "Spells",
  draw(root, v, size, tools) {
    const b = box(root),
      { learn, from } = shown.get(root) ?? { learn: false, from: 0 };
    if (drewAlready(b, [v.spells, v.casters, v.caster, learn, from], size)) return;
    const who = v.casters.find((c) => c.slot === v.caster);
    if (!v.spells.length || !who) {
      b.textContent = v.on ? "Waiting for the party." : "Start or load a game.";
      return;
    }
    const turn = (to: { learn: boolean; from: number }) => {
      shown.set(root, to);
      spells.draw(root, v, size, tools);
    };
    const list = learn ? v.spells.filter((s) => !s.known) : v.spells.filter((s) => s.known).sort((a, b) => Number(b.now) - Number(a.now));
    const most = learn ? 6 : 9,
      start = from < list.length ? from : 0;
    const bar = el("div", "bar"),
      table = el("div", "table");
    const heading = el("div", "heading");
    heading.append(el("b", "head", who.name), el("span", "", "Level " + who.level + " · " + who.mood));
    b.replaceChildren(heading, bar, table);
    if (v.casters.length > 1) {
      const next = nextOf(v, v.caster);
      heading.append(press(next.name, () => tools?.act("caster:" + next.slot)));
    }
    bar.append(press(learn ? "Known spells" : "Spells to learn", () => turn({ learn: !learn, from: 0 })));
    if (list.length > most) bar.append(press("More", () => turn({ learn, from: start + most < list.length ? start + most : 0 })));
    if (!list.length) table.append(el("div", "", "Nothing left to learn."));
    let group = "";
    for (const s of list.slice(start, start + most)) {
      if (learn) {
        const row = cells("learn", [s.name, s.what, s.harm], 1),
          more = el("div", "taught");
        more.append(el("span", "", "Level " + s.level), el("span", "", s.cost + " power"), el("span", "", s.sold || "In no guild"));
        table.append(row, more);
        continue;
      }
      const title = s.now ? "Cast now" : "Not now";
      if (title !== group) table.append(cells("spell", [(group = title), "", "Harm", s.now ? "Power" : "Why"], 2));
      table.append(cells("spell", [s.name, s.what, s.harm, s.now ? String(s.cost) : s.why], 2));
    }
  },
};

const fight: PagePanel<Journey> = {
  id: "fight",
  title: "Fight",
  draw(root, v, size, tools) {
    const b = box(root),
      f = v.fight;
    if (drewAlready(b, [v.on, f, v.casters], size)) return;
    if (!f) {
      b.textContent = v.on ? "In battle, check each foe's health and your strongest spell against them." : "Start or load a game.";
      return;
    }
    const heading = el("div", "heading");
    heading.append(el("b", "head", f.by.name), el("span", "", f.by.health + "/" + f.by.maxHealth + " · power " + f.by.power));
    if (v.casters.length > 1) {
      const next = nextOf(v, f.by.slot);
      heading.append(press(next.name, () => tools?.act("fighter:" + next.slot)));
    }
    b.replaceChildren(heading);
    const table = el("div", "table");
    b.append(table);
    table.append(cells("foe", ["Foe", "Lv", "Health", "You hit", "It hits"], 4));
    for (const foe of f.foes) {
      const row = cells(
        "foe",
        [foe.name, String(foe.level), foe.health + "/" + foe.maxHealth, foe.safe ? "None" : String(foe.blow), String(foe.theirs)],
        4,
        "button",
      );
      if (foe.id === f.on) row.classList.add("on");
      row.onclick = () => tools?.act("foe:" + foe.id);
      table.append(row);
    }
    const on = f.foes.find((x) => x.id === f.on)!;
    if (on.safe) {
      table.append(el("div", "", "Nothing harms " + on.name + "."));
      return;
    }
    table.append(cells("best", ["Best at " + on.name, "Harm", "Power", "Casts"], 3));
    for (const s of f.best)
      table.append(
        cells("best", [s.name, s.harm + (s.many ? " each" : s.all ? " to all" : ""), String(s.cost), s.many ? "" : String(s.casts)], 3),
      );
  },
};

const shop: PagePanel<Journey> = {
  id: "shop",
  title: "Shop",
  draw(root, v, size) {
    const b = box(root),
      s = v.shop;
    if (drewAlready(b, [v.on, s, s ? 0 : [v.goods, v.pace, v.status]], size)) return;
    if (!v.on || !v.status) {
      b.textContent = "Start or load a game.";
      return;
    }
    if (s) {
      b.replaceChildren(el("b", "head", s.pick));
      b.append(cells("then", ["Gold", String(s.gold), "→", s.left < 0 ? "Too dear" : String(s.left)], 3));
      for (const [label, now, then] of s.lines) b.append(cells("then", [label, now, "→", then], 3));
      for (const words of s.notes) b.append(el("div", "", words));
      const table = el("div", "table");
      b.append(table);
      for (const r of s.rows) {
        const row = cells("sale", [r.name + (r.can ? "" : " · too dear"), String(r.price)], 1);
        if (r.on) row.classList.add("on");
        table.append(row);
      }
      return;
    }
    b.replaceChildren(
      el("b", "head", "Supplies"),
      line("Food", v.status.food),
      line("Water", v.status.water),
      el("div", "", supplyLine(v) || "Walk a little to see how long they last."),
      el("b", "head", "Goods to sell"),
    );
    for (const g of v.goods) b.append(line(g.n + " " + g.name, g.towns ? "Twice the price in " + g.towns : "No town pays more"));
    if (!v.goods.length) b.append(el("div", "", "No trade goods. Open a shop's Buy list to see item effects and gold left."));
  },
};

// A long journey may need less than one pixel per cell. Keep a border
// for the party ring and the return pin even at the furthest two cells.
export function overview(b: NonNullable<Journey["bounds"]>, width: number, height: number) {
  return {
    centre: { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 },
    cell: Math.min(48, Math.max(1, width - 24) / (1 + b.x1 - b.x0), Math.max(1, height - 24) / (1 + b.y1 - b.y0)),
    zoomed: false,
  };
}

/** The land's picture in the page: four dots a square for a far look, the game's own eight near by; and the dark over what is not seen. */
interface LandArt {
  far: HTMLCanvasElement;
  near: HTMLCanvasElement;
  dark: HTMLCanvasElement;
  bytes: Uint8Array;
  seen: number;
}
function sheet(width: number, height: number, dot: (x: number, y: number, out: Uint8ClampedArray, at: number) => void) {
  const canvas = el("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!,
    image = ctx.createImageData(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) dot(x, y, image.data, 4 * (y * width + x));
  ctx.putImageData(image, 0, 0);
  return canvas;
}
function landArt(bytes: Uint8Array): LandArt {
  // The 256 little pictures side by side, each as the game draws it.
  const seen = new Map<number, Uint8Array>();
  for (let i = 0; i < LAND_W * LAND_H; i++) if (!seen.has(bytes[i])) seen.set(bytes[i], square(bytes, i % LAND_W, Math.floor(i / LAND_W)));
  const colours = bytes.subarray(LAND_BYTES - 48);
  const dot = (scale: number) => (x: number, y: number, out: Uint8ClampedArray, at: number) => {
    const picture = scale === 1 ? x >> 3 : bytes[(y >> 2) * LAND_W + (x >> 2)];
    const dots = seen.get(picture);
    const c = dots ? dots[scale === 1 ? (y & 7) * 8 + (x & 7) : (y & 3) * 16 + (x & 3) * 2] : 0;
    out[at] = colours[3 * c];
    out[at + 1] = colours[3 * c + 1];
    out[at + 2] = colours[3 * c + 2];
    out[at + 3] = 255;
  };
  return { far: sheet(4 * LAND_W, 4 * LAND_H, dot(2)), near: sheet(2048, 8, dot(1)), dark: el("canvas"), bytes, seen: -1 };
}

export function paint(
  canvas: HTMLCanvasElement,
  v: Journey,
  cell: number,
  centre: { x: number; y: number },
  land: LandArt | null = null,
  letters = { px: 0, family: "" },
) {
  const ctx = canvas.getContext("2d")!;
  const x = (n: number) => Math.round(canvas.width / 2 + (n - centre.x) * cell),
    y = (n: number) => Math.round(canvas.height / 2 + (n - centre.y) * cell);
  ctx.fillStyle = "#0e1920";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (land) {
    if (land.seen !== v.cells.length) {
      const seen = seenFrom(v.cells);
      land.dark = sheet(LAND_W, LAND_H, (i, j, out, at) => {
        out[at + 3] = seen[j * LAND_W + i] ? 0 : 205;
      });
      land.seen = v.cells.length;
    }
    ctx.imageSmoothingEnabled = false;
    const left = x(-0.5),
      top = y(-0.5),
      wide = LAND_W * cell,
      high = LAND_H * cell;
    if (cell < 8) ctx.drawImage(land.far, left, top, wide, high);
    else
      for (let j = Math.max(0, Math.floor(-top / cell)); j < LAND_H && y(j - 0.5) < canvas.height; j++)
        for (let i = Math.max(0, Math.floor(-left / cell)); i < LAND_W && x(i - 0.5) < canvas.width; i++) {
          const px = x(i - 0.5),
            py = y(j - 0.5);
          ctx.drawImage(land.near, 8 * land.bytes[j * LAND_W + i], 0, 8, 8, px, py, x(i + 0.5) - px, y(j + 0.5) - py);
        }
    ctx.drawImage(land.dark, left, top, wide, high);
  } else {
    if (cell >= 12) {
      ctx.fillStyle = "#192b35";
      for (let i = x(-0.5) % cell; i < canvas.width; i += cell) ctx.fillRect(Math.round(i), 0, 1, canvas.height);
      for (let j = y(-0.5) % cell; j < canvas.height; j += cell) ctx.fillRect(0, Math.round(j), canvas.width, 1);
    }
    ctx.fillStyle = "#42977c";
    for (let i = 0; i < v.cells.length; i += 2)
      ctx.fillRect(x(v.cells[i] - 0.5), y(v.cells[i + 1] - 0.5), Math.max(1, cell - 1), Math.max(1, cell - 1));
  }
  if (land && letters.px && v.names) {
    ctx.font = letters.px + "px " + letters.family;
    ctx.textBaseline = "alphabetic";
    const taken: number[][] = v.party ? [[x(v.party.x) - 14, y(v.party.y) - 14, 28, 28]] : [];
    const high = Math.round(letters.px * 0.9),
      r = Math.max(4, Math.round(letters.px / 8));
    // Towns first; the other places once the look is near enough to tell them apart.
    for (const place of PLACES) {
      if (!place.town && cell < 6) continue;
      const px = x(place.x),
        py = y(place.y);
      if (px < 0 || py < 0 || px > canvas.width || py > canvas.height) continue;
      ctx.fillStyle = "#000000";
      ctx.fillRect(px - r - 2, py - r - 2, 2 * r + 4, 2 * r + 4);
      ctx.fillStyle = place.town ? "#ffffff" : "#ffd078";
      ctx.fillRect(px - r, py - r, 2 * r, 2 * r);
      const wide = Math.ceil(ctx.measureText(place.name).width) + r * 2;
      const spot = [
        [px + r + 4, py - high / 2],
        [px - r - 4 - wide, py - high / 2],
        [px - wide / 2, py - r - 4 - high],
        [px - wide / 2, py + r + 4],
      ].find(
        ([l, t]) =>
          l >= 0 &&
          t >= 0 &&
          l + wide <= canvas.width &&
          t + high <= canvas.height &&
          !taken.some(([a, b, c, d]) => l < a + c && l + wide > a && t < b + d && t + high > b),
      );
      if (!spot) continue;
      const [l, t] = spot.map(Math.round);
      taken.push([l, t, wide, high]);
      ctx.fillStyle = "#000000";
      ctx.fillRect(l, t, wide, high);
      ctx.fillStyle = place.town ? "#ffffff" : "#ffd078";
      ctx.fillText(place.name, l + r, t + Math.round(letters.px * 0.8));
    }
  }
  const mark = (at: { x: number; y: number }, colour: string) => {
    ctx.fillStyle = colour;
    const r = Math.max(5, Math.round(cell * 0.3));
    ctx.fillRect(x(at.x) - r, y(at.y) - r, 2 * r, 2 * r);
  };
  const goal = goalSpot(v);
  if (goal) {
    mark(goal, "#000000");
    const r = Math.max(3, Math.round(cell * 0.3) - 3);
    ctx.fillStyle = "#ff5050";
    ctx.fillRect(x(goal.x) - r, y(goal.y) - r, 2 * r, 2 * r);
  }
  if (v.pin) mark(v.pin, "#ffc05e");
  if (v.party) {
    ctx.strokeStyle = "white";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x(v.party.x), y(v.party.y), Math.max(8, cell * 0.5), 0, Math.PI * 2);
    ctx.stroke();
  }
}
/** Where the goal looked at leads, once its way is shown. */
function goalSpot(v: Journey) {
  const step = v.way ? QUESTS[v.quest]?.steps[v.steps[v.quest]] : undefined;
  return step ? { x: step.at[0], y: step.at[1] } : null;
}
function build(b: HTMLElement, act: (a: string) => void) {
  const canvas = el("canvas"),
    note = el("div", "note"),
    stock = el("div", "stock"),
    bar = el("div", "bar"),
    clear = el("button", "", "Clear pin");
  b.replaceChildren(note, stock, bar, canvas);
  let v: Journey, zoom: MapZoom | null | undefined;
  let close = 24;
  let land: LandArt | null = null,
    asked = false,
    letters = { px: 0, family: "" };
  const plan = (z: MapZoom | null) => {
    if (!z && land)
      return {
        centre: { x: LAND_W / 2 - 0.5, y: LAND_H / 2 - 0.5 },
        cell: Math.min(canvas.width / LAND_W, canvas.height / LAND_H),
        zoomed: false,
      };
    const fit = overview(v.bounds!, canvas.width, canvas.height);
    if (!z) return { ...fit, cell: Math.min(close, fit.cell) };
    return { cell: z.cell, centre: z.centre ?? v.party!, zoomed: true };
  };
  function render() {
    if (!v.party) return;
    const ratio = globalThis.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    const p = plan(zoom ?? null);
    paint(canvas, v, p.cell, p.centre, land, letters);
  }
  const step = attachZoom(canvas, {
    plan: () => (v.party ? plan : null),
    get: () => zoom ?? null,
    set: (z) => {
      zoom = z;
    },
    render,
    ratio: () => globalThis.devicePixelRatio || 1,
  });
  function button(label: string, fn: () => void) {
    const btn = el("button", "", label);
    btn.onclick = fn;
    bar.append(btn);
  }
  button("−", () => step(false));
  button("+", () => step(true));
  // Fingers pinch and drag; the two buttons are for a mouse or a controller.
  if (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches)
    for (const b of bar.querySelectorAll("button")) b.hidden = true;
  button("Follow", () => {
    zoom = { cell: zoom?.cell ?? close, centre: null };
    render();
  });
  button("Overview", () => {
    zoom = null;
    render();
  });
  button("Pin here", () => act("pin"));
  clear.onclick = () => act("clear");
  const names = press("Names", () => act("names"), false);
  bar.append(clear, names);
  return (next: Journey, size: PanelSize, tools?: PanelTools) => {
    v = next;
    if (v.land && !asked && tools?.store) {
      asked = true;
      tools.store.get(LAND_KEY).then(
        (bytes) => {
          if (bytes?.length === LAND_BYTES) land = landArt(bytes);
          render();
        },
        () => {},
      );
    }
    const ratio = globalThis.devicePixelRatio || 1;
    letters = {
      px: Math.max(1, Math.floor((size.mm * 5.2 * ratio) / 10)) * 10,
      family: typeof getComputedStyle === "function" ? getComputedStyle(b).fontFamily || "system-ui" : "system-ui",
    };
    names.hidden = !v.land;
    names.setAttribute("aria-pressed", String(v.names));
    close = Math.max(8, Math.min(48, Math.round(size.mm * 5 * (globalThis.devicePixelRatio || 1))));
    if (zoom === undefined) zoom = { cell: close, centre: null };
    clear.hidden = !v.pin;
    const s = v.status;
    stock.replaceChildren();
    if (s)
      for (const label of ["Gold " + s.gold, "Health " + s.health, "Food " + s.food, "Water " + s.water])
        stock.append(el("span", "", label));
    const goal = goalSpot(v);
    note.textContent = v.party
      ? [
          (v.town ? "Near " + v.town + " · " : "") + written(v.party.x) + " " + written(v.party.y),
          v.pin ? "To pin: " + bearing(v.party, v.pin) : "",
          goal ? "To goal: " + bearing(v.party, goal) : "",
        ]
          .filter(Boolean)
          .join("  ·  ")
      : "Walk to start the trail.";
    render();
  };
}
const maps = new WeakMap<HTMLElement, ReturnType<typeof build>>();
const map: PagePanel<Journey> = {
  id: "map",
  title: "Map",
  ownDrags: true,
  draw(root, v, size, tools) {
    const b = box(root);
    if (!v.party) {
      b.textContent = "Start or load a game.";
      maps.delete(b);
      return;
    }
    let update = maps.get(b);
    if (!update) {
      update = build(b, (a) => tools?.act(a));
      maps.set(b, update);
    } else if (drewAlready(b, [v.party, v.pin, v.cells, v.status, v.land, v.names, v.way, v.quest, v.steps], size)) return;
    update(v, size, tools);
  },
};
type RopViews = Journey & { gameStyle?: GameStyleView | null };

export const pagePanels: PagePanels<RopViews> = {
  open(setup) {
    const journey = openJourney(setup);
    let gameStyle: GameStyleView | null = null;
    return {
      ...journey,
      observe: (ram) => ({ ...journey.observe(ram), gameStyle }),
      event(ev) {
        gameStyle = gameStyleFromEvent(ev) ?? gameStyle;
      },
    };
  },
  style: style + look.css,
  panels: [map, status(false), goals, ringList, spells, fight, shop].map((p) => look.wrap(p)),
  follow: (v) => (v.fight ? "fight" : v.shop ? "shop" : null),
  margin: look.wrap(status(true)),
  dress: (p) => look.wrap(p),
  displaySettings: [look.display],
  oneScreenTabs: {},
  quick: { label: "Map", panel: "map", key: "n" },
};
