// Leads: the coordinate recogniser and the derivation of leads from a log. All text and all
// coordinates here are invented for the tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveLeads, findCoordinates, leadsPassedBy, manualLeadId, siteCell, type LoggedEvent } from "../core/index.ts";

const galaxy = (lines: string[]) =>
  findCoordinates(lines)
    .filter((f) => f.kind === "galaxy")
    .map((f) => (f.kind === "galaxy" ? [f.x, f.y] : null));

test("a pair written x,y is found, with its sentence and line", () => {
  const f = findCoordinates(["THE OLD BEACON STILL SENDS FROM", "SYSTEM COORDINATES 87,154 - LOOK THERE.", "NOTHING ELSE IS KNOWN."]);
  assert.equal(f.length, 1);
  const g = f[0];
  assert.equal(g.kind, "galaxy");
  if (g.kind !== "galaxy") return;
  assert.deepEqual([g.x, g.y, g.text, g.line, g.cue], [87, 154, "87,154", 1, true]);
  assert.equal(g.sentence, "THE OLD BEACON STILL SENDS FROM SYSTEM COORDINATES 87,154 - LOOK THERE.");
});

test("forms seen in messages: after 'at', 'system', 'of', a name, at a sentence end, before a comma", () => {
  assert.deepEqual(galaxy(["THE RUINS ARE AT 12,200."]), [[12, 200]]);
  assert.deepEqual(galaxy(["TRY THE SYSTEM 9,8 FIRST."]), [[9, 8]]);
  assert.deepEqual(galaxy(["A WORLD OF 140,33, THEY SAY."]), [[140, 33]]);
  assert.deepEqual(galaxy(["IN FARAWAY 250,220 IT WAITS."]), [[250, 220]]);
  assert.deepEqual(galaxy(["GO TO 0,1 AND THEN 77,7."]), [
    [0, 1],
    [77, 7],
  ]);
});

test("a pair is found across a line break, with its cue word on the line before", () => {
  const f = findCoordinates(["LISTEN WELL. THE SIGNAL CAME FROM COORDINATES", "61,99 AND THEN STOPPED."]);
  assert.equal(f.length, 1);
  assert.equal(f[0].line, 1);
  assert.equal(f[0].sentence, "THE SIGNAL CAME FROM COORDINATES 61,99 AND THEN STOPPED.");
  // Broken right after the comma: taken after a strong place word only.
  assert.deepEqual(galaxy(["THE DERELICT DRIFTS AT 101,", "45 BY OUR RECKONING."]), [[101, 45]]);
  assert.deepEqual(galaxy(["WE NEED ITEMS 3,", "4 AND 5 FROM THE LIST."]), []);
});

test("impossible pairs are rejected: outside the map, leading zeros, part of longer numbers", () => {
  assert.deepEqual(galaxy(["IT IS AT 251,10."]), [], "x beyond the map");
  assert.deepEqual(galaxy(["IT IS AT 10,221."]), [], "y beyond the map");
  assert.deepEqual(galaxy(["WE HAVE 5,000 OF THEM."]), [], "thousands separator");
  assert.deepEqual(galaxy(["IT IS AT 010,20."]), [], "leading zero");
  assert.deepEqual(galaxy(["A POPULATION OF 1,234,567."]), [], "a longer run");
  assert.deepEqual(galaxy(["NUMBERS 1,2,3 ARE LUCKY."]), [], "a list");
  assert.deepEqual(galaxy(["THE RATIO WAS 2.12,40 OR SO."]), [], "after a decimal");
  assert.deepEqual(galaxy(["THE RATIO WAS 12,40.5 OR SO."]), [], "a decimal");
  assert.deepEqual(galaxy(["CODE A12,40 IS VOID."]), [], "glued to a word");
  assert.deepEqual(galaxy(["IT COST $12,40 TODAY."]), [], "a price sign");
});

test("amounts are not places: unit words after, price words before", () => {
  assert.deepEqual(galaxy(["YOUR SHARE IS 12,150 MU."]), [], "currency after");
  assert.deepEqual(galaxy(["WE OWE A SUM OF 12,150", "MONETARY UNITS (M.U.)."]), [], "currency on the next line");
  assert.deepEqual(galaxy(["THE HOLD HAS 3,100 CUBIC METERS LEFT."]), [], "a quantity");
  assert.deepEqual(galaxy(["THE PRICE IS NOW 14,200 FOR ALL."]), [], "a price word before");
  assert.deepEqual(galaxy(["THE PRICE OF A TRIP TO SYSTEM 14,200 IS HIGH."]), [[14, 200]], "a place word right before wins");
});

test("dates, times and stardates never match", () => {
  assert.deepEqual(findCoordinates(["02-14-4625 ORDERS FOLLOW", "AT 13:40 IN THE YEAR 4625, 12 SHIPS LEFT."]), []);
  assert.deepEqual(findCoordinates(["BETWEEN 4620 AND 4630 NOTHING HAPPENED."]), []);
  assert.deepEqual(findCoordinates(["1. BUY FUEL", "2. FIND A CREW"]), []);
});

test("surface positions: hemisphere letters, attached to the pair in the same sentence", () => {
  const f = findCoordinates(["THE CACHE IS ON THE 2ND PLANET OF SYSTEM 33,44", "AT 12N X 34E. BRING A VEHICLE."]);
  assert.equal(f.length, 1);
  const g = f[0];
  assert.equal(g.kind, "galaxy");
  if (g.kind !== "galaxy") return;
  assert.deepEqual([g.x, g.y, g.planet], [33, 44, 2]);
  assert.deepEqual(g.site, { lat: 12, lon: 34, text: "12N X 34E" });
  const h = findCoordinates(["LAND AT 5S X 120W ON PLANET 3 OF THE SYSTEM 200,10."])[0];
  assert.ok(h.kind === "galaxy" && h.planet === 3 && h.site && h.site.lat === -5 && h.site.lon === -120);
  const w = findCoordinates(["THE THIRD PLANET OF 18,19 IS COLD."])[0];
  assert.ok(w.kind === "galaxy" && w.planet === 3 && w.site === null);
});

test("a surface position without a pair in its sentence is a find of its own; impossible ones are not", () => {
  const f = findCoordinates(["SYSTEM 70,70 IS QUIET.", "BUT DIG AT COORDINATES 45N X 90W."]);
  assert.deepEqual(
    f.map((x) => x.kind),
    ["galaxy", "surface"],
  );
  assert.ok(f[0].kind === "galaxy" && f[0].site === null);
  assert.ok(f[1].kind === "surface" && f[1].site.lat === 45 && f[1].site.lon === -90 && f[1].line === 1);
  assert.deepEqual(findCoordinates(["DIG AT 95N X 10E OR 10N X 181E."]), [], "latitude over 90, longitude over 180");
  assert.deepEqual(findCoordinates(["THE ANSWER IS 12NE OF 30."]), []);
  assert.equal(findCoordinates(["DIG AT 12N", "X 34E SOON."]).length, 1, "a surface position across a line break");
});

test("'planet 12,34' is not planet number twelve", () => {
  const f = findCoordinates(["THE PLANET 12,34 HAS NO NAME."])[0];
  assert.ok(f.kind === "galaxy" && f.planet === null);
});

let seq = 0;
const ctx = (galaxy: { x: number; y: number } | null, stardate = "10:01-02-4621") => ({
  frame: 0,
  stardate,
  hoursElapsed: 1,
  galaxy,
  screen: null,
});
const line = (
  message: number,
  text: string,
  opts: { rom?: boolean; galaxy?: { x: number; y: number } | null; t?: number } = {},
): LoggedEvent => ({
  type: "text_line",
  id: opts.rom === false ? `ram:${text.length}${seq}` : `rom:${(message + seq).toString(16)}`,
  message,
  source: "message",
  text,
  ...ctx(opts.galaxy ?? { x: 1, y: 1 }),
  seq: ++seq,
  t: opts.t,
});
const entered = (x: number, y: number): LoggedEvent => ({ type: "entered_system", system: { x, y }, ...ctx({ x, y }), seq: ++seq });
const mark = (lead: string, state: "new" | "visited" | "dismissed", auto?: "passed"): LoggedEvent => ({
  type: "lead_marked",
  lead,
  state,
  ...(auto ? { auto } : {}),
  ...ctx(null),
  seq: ++seq,
});

test("leads come from messages; a message spread over lines is read as one", () => {
  const leads = deriveLeads([
    line(0x1000, "SEEK THE SYSTEM"),
    line(0x1000, "40,60 WHERE THE LIGHTS ARE."),
    entered(9, 9),
    line(0x2000, "NOTHING HERE."),
  ]);
  assert.equal(leads.length, 1);
  const l = leads[0];
  assert.deepEqual([l.origin, l.kind, l.system, l.state, l.text], ["heard", "galaxy", { x: 40, y: 60 }, "new", "40,60"]);
  assert.equal(l.message, "SEEK THE SYSTEM 40,60 WHERE THE LIGHTS ARE.");
  assert.equal(l.stardate, "10:01-02-4621");
  assert.match(l.id, /^g:40,60@m1000$/);
});

test("a later line of the message can withdraw what an earlier one seemed to say", () => {
  const evs: LoggedEvent[] = [line(0x5000, "WHAT WE ASK FOR THE SURVEY IS 12,150")];
  assert.equal(deriveLeads(evs).length, 1, "read alone, the first line looks like a place");
  evs.push(line(0x5000, "MONETARY UNITS. DIG AT 20N X 45W ON THE"));
  assert.deepEqual(
    deriveLeads(evs).map((l) => l.kind),
    ["surface"],
    "the amount is gone; the surface position stands alone for now",
  );
  evs.push(line(0x5000, "SECOND PLANET OF SYSTEM 88,33."));
  const leads = deriveLeads(evs);
  assert.deepEqual(
    leads.map((l) => [l.kind, l.text, l.planet, l.site?.text]),
    [["galaxy", "88,33", 2, "20N X 45W"]],
  );
});

test("the same message heard again (an older state loaded, a rewind) gives no second lead", () => {
  const ram = (text: string) => line(0xff8000, text, { rom: false });
  const leads = deriveLeads([
    line(0x1000, "GO TO 40,60."),
    line(0x2000, "SOMETHING ELSE."),
    line(0x1000, "GO TO 40,60."),
    ram("THEY SPOKE OF 90,91."),
    line(0x2000, "SOMETHING ELSE."),
    ram("THEY SPOKE OF 90,91."),
  ]);
  assert.deepEqual(
    leads.map((l) => l.text),
    ["40,60", "90,91"],
  );
  // The same pair in another message is another lead.
  assert.equal(deriveLeads([line(0x1000, "GO TO 40,60."), line(0x3000, "ALSO 40,60 MATTERS.")]).length, 2);
});

test("entering a system at a lead's coordinates visits it; marks and notes are applied in order", () => {
  const evs: LoggedEvent[] = [line(0x1000, "GO TO 40,60. ALSO SEE 100,100.")];
  let [a, b] = deriveLeads(evs);
  evs.push(entered(41, 61)); // within two units
  [a, b] = deriveLeads(evs);
  assert.deepEqual([a.state, a.stateBy, b.state], ["visited", "entered", "new"]);
  evs.push(mark(a.id, "new"), { type: "lead_note", lead: b.id, note: "bring fuel", ...ctx(null), seq: ++seq });
  [a, b] = deriveLeads(evs);
  assert.deepEqual([a.state, b.note], ["new", "bring fuel"], "unticked by hand");
  evs.push(mark(b.id, "dismissed"), entered(100, 100), entered(40, 60));
  [a, b] = deriveLeads(evs);
  assert.deepEqual([a.state, b.state], ["visited", "dismissed"], "a later visit ticks again; a dismissed lead stays dismissed");
  evs.push(mark(b.id, "visited", "passed"));
  assert.equal(deriveLeads(evs)[1].state, "dismissed", "automatic marks never undo a dismissal");
});

test("a message about the system the ship is in is visited at once", () => {
  const [l] = deriveLeads([line(0x1000, "WELCOME TO SYSTEM 20,30.", { galaxy: { x: 20, y: 30 } })]);
  assert.deepEqual([l.state, l.stateBy], ["visited", "here"]);
});

test("a lead with a surface position is visited by landing near it, not by entering the system", () => {
  const site = { lat: 30, lon: -60 };
  const cell = siteCell({ ...site, text: "" });
  const planet = { system: { x: 50, y: 50 }, x: 0, y: 0, key: "50,50:p2", index: 2 };
  const land = (x: number, y: number): LoggedEvent => ({ type: "landed", planet, site: { x, y }, ...ctx({ x: 50, y: 50 }), seq: ++seq });
  const evs: LoggedEvent[] = [line(0x1000, "IN SYSTEM 50,50 DIG AT 30N X 60W."), entered(50, 50)];
  assert.equal(deriveLeads(evs)[0].state, "new");
  evs.push(land(Math.round(cell.x) + 10, Math.round(cell.y)));
  assert.equal(deriveLeads(evs)[0].state, "new", "too far");
  evs.push(land(Math.round(cell.x) + 2, Math.round(cell.y) - 1));
  assert.deepEqual([deriveLeads(evs)[0].state, deriveLeads(evs)[0].stateBy], ["visited", "landed"]);
});

test("leads added by hand, and passing over a lead in hyperspace", () => {
  const id = manualLeadId(77, 88);
  const evs: LoggedEvent[] = [
    { type: "lead_added", lead: id, x: 77, y: 88, note: "a hunch", ...ctx(null), seq: ++seq },
    line(0x1000, "SEE 10,10 AND 200,5."),
  ];
  const leads = deriveLeads(evs);
  assert.deepEqual(
    leads.map((l) => [l.origin, l.text, l.note]),
    [
      ["manual", "77,88", "a hunch"],
      ["heard", "10,10", ""],
      ["heard", "200,5", ""],
    ],
  );
  assert.deepEqual(
    leadsPassedBy(leads, { x: 77.5, y: 89 }).map((l) => l.id),
    [id],
  );
  assert.deepEqual(leadsPassedBy(leads, { x: 80, y: 88 }), []);
  // Added again by hand: reopened, note replaced.
  evs.push(mark(id, "dismissed"), { type: "lead_added", lead: id, x: 77, y: 88, note: "second look", ...ctx(null), seq: ++seq });
  const again = deriveLeads(evs).find((l) => l.id === id)!;
  assert.deepEqual([again.state, again.note], ["new", "second look"]);
});

test("lines of different messages at the same address are not merged when the address is 0", () => {
  const leads = deriveLeads([line(0, "FIRST SAYS 11,12.", { rom: false }), line(0, "SECOND SAYS 13,14.", { rom: false })]);
  assert.deepEqual(
    leads.map((l) => l.message),
    ["FIRST SAYS 11,12.", "SECOND SAYS 13,14."],
  );
});
