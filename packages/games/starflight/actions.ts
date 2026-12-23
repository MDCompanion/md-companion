// What a panel may ask the companion to do to the leads, the trip planner's route and the goals,
// checked before anything is written to the playthrough's log. Pure. The bodies arrive as panel actions
// (session.ts, `act`):
//
// Leads:      { "do": "mark", "lead": "<id>", "state": "new" | "visited" | "dismissed" }
//             { "do": "note", "lead": "<id>", "note": "<text>" }
//             { "do": "add",  "x": 0-250, "y": 0-220, "note": "<text>" }
// Route:      { "do": "add", "x", "y" } | { "do": "remove", "at", "x", "y" } | { "do": "clear" }
//             { "do": "home", "x", "y" } | { "do": "home", "reset": true }
// Goals:      { "do": "mark", "id": "<objective>", "done": true | false }
//             { "do": "hint", "id": "<objective>", "n": 1 | 2 | 3 }   (in order, one at a time)

import { GALAXY_MAX_X, GALAXY_MAX_Y, manualLeadId, mapPoint, ROUTE_MAX } from "./core/index.ts";
import type { Lead, LeadActionBody, ObjectiveActionBody, ObjectiveView, Route, RouteActionBody } from "./core/index.ts";

/** Notes are short: what to remember, not a diary. */
export const NOTE_MAX = 200;

export function leadActionFromRequest(body: unknown, leads: Lead[]): { action: LeadActionBody } | { error: string } {
  if (!body || typeof body !== "object") return { error: "expected a JSON object" };
  const b = body as Record<string, unknown>;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this removes or rejects
  const control = /[\u0000-\u001f]+/g;
  const note = typeof b.note === "string" ? b.note.replace(control, " ").trim().slice(0, NOTE_MAX) : "";
  if (b.do === "add") {
    // Number("") is 0: an empty box must not become the map's corner.
    const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN);
    const x = num(b.x),
      y = num(b.y);
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x > GALAXY_MAX_X || y > GALAXY_MAX_Y)
      return { error: `coordinates must be whole numbers, x 0-${GALAXY_MAX_X} and y 0-${GALAXY_MAX_Y}` };
    return { action: { type: "lead_added", lead: manualLeadId(x, y), x, y, note } };
  }
  const lead = typeof b.lead === "string" ? leads.find((l) => l.id === b.lead) : undefined;
  if (!lead) return { error: "no such lead" };
  if (b.do === "mark") {
    if (b.state !== "new" && b.state !== "visited" && b.state !== "dismissed") return { error: "state must be new, visited or dismissed" };
    return { action: { type: "lead_marked", lead: lead.id, state: b.state } };
  }
  if (b.do === "note") {
    if (note === lead.note) return { error: "note unchanged" };
    return { action: { type: "lead_note", lead: lead.id, note } };
  }
  return { error: "unknown request" };
}

export function planActionFromRequest(body: unknown, route: Route): { action: RouteActionBody } | { error: string } {
  if (!body || typeof body !== "object") return { error: "expected a JSON object" };
  const b = body as Record<string, unknown>;
  const bounds = `coordinates must be whole numbers, x 0-${GALAXY_MAX_X} and y 0-${GALAXY_MAX_Y}`;
  if (b.do === "add") {
    const p = mapPoint(b.x, b.y);
    if (!p) return { error: bounds };
    if (route.stops.length >= ROUTE_MAX) return { error: `a route holds ${ROUTE_MAX} stops at most` };
    return { action: { type: "route_added", ...p } };
  }
  if (b.do === "remove") {
    const p = mapPoint(b.x, b.y);
    if (!p || !Number.isInteger(b.at)) return { error: "which stop: its place in the list and its coordinates" };
    const at = b.at as number;
    const s = route.stops[at];
    if (!(s && s.x === p.x && s.y === p.y) && !route.stops.some((t) => t.x === p.x && t.y === p.y)) return { error: "no such stop" };
    return { action: { type: "route_removed", at, ...p } };
  }
  if (b.do === "clear") {
    if (!route.stops.length) return { error: "the route is already empty" };
    return { action: { type: "route_cleared" } };
  }
  if (b.do === "home") {
    if (b.reset === true) {
      if (route.home.source !== "player") return { error: "home is already the starting starport" };
      return { action: { type: "home_reset" } };
    }
    const p = mapPoint(b.x, b.y);
    if (!p) return { error: bounds };
    if (route.home.x === p.x && route.home.y === p.y) return { error: "that is home already" };
    return { action: { type: "home_set", ...p } };
  }
  return { error: "unknown request" };
}

export function objectiveActionFromRequest(body: unknown, known: ObjectiveView[]): { action: ObjectiveActionBody } | { error: string } {
  if (!body || typeof body !== "object") return { error: "expected a JSON object" };
  const b = body as Record<string, unknown>;
  const o = typeof b.id === "string" ? known.find((x) => x.id === b.id) : undefined;
  if (!o) return { error: "no such objective" }; // one not yet known is not there either
  if (b.do === "mark") {
    if (typeof b.done !== "boolean") return { error: "done must be true or false" };
    if (b.done === (o.state === "done")) return { error: b.done ? "already done" : "not done" };
    return { action: { type: "objective_marked", objective: o.id, done: b.done } };
  }
  if (b.do === "hint") {
    const n = b.n;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > o.hintCount) return { error: `hint must be 1 to ${o.hintCount}` };
    if (n !== o.hints.length + 1) return { error: "hints are revealed in order" };
    return { action: { type: "objective_hint", objective: o.id, hint: n } };
  }
  return { error: "unknown request" };
}
