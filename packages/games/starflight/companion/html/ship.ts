// The Ship and Crew panels and the cargo hold (with the Trade Depot's prices).

import { reachOneWay } from "../../core/session/planner.ts";
import { ELEMENT_NAMES } from "../../core/ram/trade.ts";
import { SYSTEM_NAMES } from "../../core/ram/combat.ts";
import { esc, nameOf, newUi, planRule, stat, unv, unvMark } from "../html.ts";
import type { Ui } from "../html.ts";
import type { SessionView } from "../../session.ts";

type V = SessionView;

const mu = (n: number) => n.toLocaleString("en-US");

/**
 * The cargo hold and what it sells for at the Trade Depot (one price per cubic metre, the same for
 * selling and buying), and, while the player is in the depot, every element's price. Empty when the
 * ROM's price table is not recognised. The game keeps the hold as it was until the player leaves
 * the depot's Buy or Sell list, so the numbers here follow it then.
 */
export function holdHtml(v: V): string {
  const t = v.state?.trade;
  if (!t) return "";
  const rows = t.hold.flatMap((tenths, i) => {
    if (!tenths) return [];
    const price = t.prices[i];
    return [
      "<tr><td>" +
        esc(ELEMENT_NAMES[i]) +
        "</td><td>" +
        (tenths / 10).toFixed(1) +
        "</td><td>" +
        (price === null ? "?" : mu(price)) +
        "</td><td>" +
        (price === null ? "?" : mu(Math.round((tenths * price) / 10))) +
        "</td></tr>",
    ];
  });
  let html = '<h3 class="holdhead">Cargo hold</h3>';
  if (!rows.length) html += '<div class="empty">The hold is empty.</div>';
  else
    html +=
      '<table class="hold"><tr><th>Element</th><th>m³</th><th>MU each</th><th>Worth</th></tr>' +
      rows.join("") +
      "</table>" +
      '<div class="notes">The hold sells for ' +
      mu(t.value) +
      " MU at the Trade Depot" +
      (t.complete ? "" : " (some prices are not known)") +
      "</div>";
  if (v.state?.location.screen === "starport.tradeDepot")
    html +=
      '<h3 class="holdhead">Trade Depot prices <small>MU per m³, buying and selling</small></h3>' +
      '<div class="prices">' +
      t.prices.map((p, i) => "<span>" + esc(ELEMENT_NAMES[i]) + "</span><b>" + (p === null ? "?" : mu(p)) + "</b>").join("") +
      "</div>";
  return html;
}

/** In a fight only: our shields, armour and systems, and each enemy ship (the panel follows to Ship then). */
export function combatHtml(v: V): string {
  const c = v.state?.combat;
  if (!c) return "";
  const low = (bad: boolean, text: string) => (bad ? '<span class="low">' + text + "</span>" : text);
  const enemies = c.enemies.map(
    (e) =>
      "<tr><td>" +
      esc(e.type) +
      "</td><td>" +
      esc(e.weapon) +
      "</td><td>" +
      (e.destroyed ? "destroyed" : e.hitPoints + (e.full ? " / " + e.full : "")) +
      "</td></tr>",
  );
  return (
    '<h3 class="holdhead">Combat</h3><div class="stats main">' +
    stat("Shields", c.shieldsRaised ? low(c.shields === 0, String(c.shields)) : "lowered") +
    stat("Armor", low(c.armor === 0, String(c.armor))) +
    stat("Damage", low(c.damage > 0, String(c.damage))) +
    '</div><div class="prices">' +
    SYSTEM_NAMES.map((name, i) => "<span>" + name + "</span><b>" + low(c.systems[i] < 50, String(c.systems[i])) + "</b>").join("") +
    "</div>" +
    '<h3 class="holdhead">Enemy ships <small>shields ' +
    (c.enemyShieldsRaised ? "raised" : "lowered") +
    ", weapons " +
    (c.enemyWeaponsArmed ? "armed" : "disarmed") +
    "</small></h3>" +
    (enemies.length
      ? '<table class="hold"><tr><th>Ship</th><th>Weapon</th><th>Hit points</th></tr>' + enemies.join("") + "</table>"
      : '<div class="empty">None left.</div>')
  );
}

export function shipHtml(v: V, ui: Ui = newUi()): string {
  const s = v.state?.ship;
  if (!s) return '<div class="empty">Waiting for a game in progress.</div>';
  const R = planRule(v),
    range = reachOneWay(s.fuel, R);
  const flight = [
    [
      "Fuel",
      '<span class="' + (s.fuel < 5 ? "low" : "") + '">' + s.fuel.toFixed(1) + "</span> <small>m³</small>" + unvMark(v, ["fuelTenths"]),
    ],
    [
      "Range",
      range.toFixed(0) +
        " <small>map units</small>" +
        (R.source === "assumed" ? '<sup class="q" title="Worked out at the class 1 fuel rate">*</sup>' : ""),
    ],
    ["Balance", s.balance.toLocaleString("en-US") + " <small>MU</small>" + unvMark(v, ["balance"])],
  ];
  const fitted = [
    ["Engines", "class " + s.engineClass + unvMark(v, ["engineClass"])],
    ["Shields", (s.shieldClass ? "class " + s.shieldClass : "none") + unvMark(v, ["shieldClass"])],
    ["Armor", (s.armorClass ? "class " + s.armorClass : "none") + unvMark(v, ["armorClass"])],
    ["Weapon", (s.weaponId ? "type " + s.weaponId : "none") + unvMark(v, ["weaponId"])],
    ["Cargo pods", s.cargoPods + unvMark(v, ["cargoPods"])],
    ["Mass", s.massTons + " <small>tons</small>" + unvMark(v, ["massTons"])],
    ["Acceleration", s.acceleration + unvMark(v, ["acceleration"])],
  ];
  const html =
    combatHtml(v) +
    '<div class="shiphead"><span class="name">' +
    esc(nameOf(ui, s.name) || "(unnamed)") +
    unvMark(v, ["shipName"]) +
    '</span><span class="dim">Captain ' +
    esc(nameOf(ui, s.captain) || "-") +
    unvMark(v, ["captainName"]) +
    "</span></div>" +
    '<div class="stats main">' +
    flight.map((r) => stat(r[0], r[1])).join("") +
    '</div><div class="stats">' +
    fitted.map((r) => stat(r[0], r[1])).join("") +
    "</div>";
  const notes = (html.includes('class="q" title="Not') ? ['<sup class="q">?</sup> not yet confirmed against the game'] : []).concat(
    R.source === "assumed" ? ['<sup class="q">*</sup> range worked out at the class 1 fuel rate'] : [],
  );
  return html + (notes.length ? '<div class="notes">' + notes.join(" · ") + "</div>" : "") + holdHtml(v);
}

const STATION: Record<string, string> = {
  scienceOfficer: "Science",
  navigator: "Navigator",
  engineer: "Engineer",
  communications: "Comms",
  doctor: "Doctor",
};
const SKILLS = [
  ["science", "Sci", "Science"],
  ["navigation", "Nav", "Navigation"],
  ["engineering", "Eng", "Engineering"],
  ["communications", "Com", "Communications"],
  ["medicine", "Med", "Medicine"],
];

export function crewHtml(v: V, ui: Ui = newUi()): string {
  const crew = v.state ? v.state.crew : [];
  if (!crew.length) return '<div class="empty">No crew yet.</div>';
  const head =
    '<tr><th>Name</th><th>Vit<span class="race">ality</span></th>' +
    SKILLS.map((k) => '<th title="' + k[2] + '">' + k[1] + "</th>").join("") +
    "</tr>";
  return (
    '<table class="crew">' +
    head +
    crew
      .map(
        (c) =>
          '<tr><td><div class="name">' +
          esc(nameOf(ui, c.name)) +
          '</div><div class="sub"><span class="race">' +
          esc(c.race) +
          (c.station ? " · </span>" + STATION[c.station] : "</span>") +
          "</div></td>" +
          '<td class="' +
          (c.vitality < 50 ? "low" : "") +
          '"><span class="vit"><i style="width:' +
          Math.max(0, Math.min(100, c.vitality)) +
          '%"></i></span>' +
          c.vitality +
          "</td>" +
          SKILLS.map((k) => "<td>" + (c.skills as Record<string, number>)[k[0]] + "</td>").join("") +
          "</tr>",
      )
      .join("") +
    "</table>" +
    (unv(v, ["crewVitality"]) ? '<div class="empty" style="padding:6px 14px">Vitality' + unv(v, ["crewVitality"]) + "</div>" : "")
  );
}
