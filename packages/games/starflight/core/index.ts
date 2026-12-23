// Starflight's companion core: reading work RAM, the ROM and the screen, and the session logic
// (tracker, leads, trip planner, travel log, goals, "Last time"). Pure: nothing here imports `node:`
// (test/core-pure.test.ts), so the same files run in Node and in the browser page.
//
// The goals data (data/objectives.json) holds spans of the ROM and encoded hints, no game text.

export * from "../../../machine/src/hash.ts";
export { computeChecksum } from "../../../machine/src/cartridge.ts";
export * from "./rom/identify.ts";
export * from "./rom/stars.ts";
export * from "./memory/source.ts";
export * from "./memory/byteorder.ts";
export * from "./ram/map-rev01.ts";
export * from "./ram/decode.ts";
export * from "./ram/trade.ts";
export * from "./ram/combat.ts";
export * from "./session/tracker.ts";
export * from "./session/leads.ts";
export * from "./session/recap.ts";
export * from "./session/planner.ts";
export * from "./session/travel.ts";
export * from "./session/objectives.ts";
export * from "./session/objectives-work.ts";
export * from "./screen/text.ts";
