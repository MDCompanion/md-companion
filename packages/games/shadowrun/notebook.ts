// Shadowrun's notebook of people: the contacts the player character holds, as the game keeps
// them, with what each offers (the game's own contact cards, read from the ROM) and where the
// companion first saw each one join. Pure.
//
// Found with buttons only: the debug menu's Contacts entry (houserules.ts) changed one long in work
// RAM, $FFFC2C, from 0 to $1C7F (its code at $59C4C is `move.l #$1C7F,($FFFC2C).l`). The long is a
// set of flags: bits 0 to 12 are the 13 contacts (the Pocket Secretary's list loops over 13 with
// `move.w #12,d7` and says there are none when the long is 0); the higher bits are other story
// flags that the game sets with `bset` elsewhere (bits $14, $15, $1A to $1F), so they are masked
// off here.
//   $C66AC  13 longs to the contacts' names, ending $FF.
//   $C66E0  13 longs to their cards: the name, the role and what they offer or know, lines split
//           by $80, a line that goes on beginning with two spaces, ending $FF.
// The opening route (bot/route.ts) gains none: the flags are 0 on every saved position
// it makes, and the debug menu's ten (bits 0 to 6 and 10 to 12) were seen named on the notebook.
//
// Where a contact was gained is the companion's own note: the area's name on the map (a
// building's place, or the street's district) and the district last walked, as the bit turned
// on. Contacts that appear because a save or a saved state was loaded were gained earlier and
// elsewhere, so they are noted with no time and no place: at the first look, after a jump in time
// (the snapshots' frame number goes back, or skips far ahead), and when two or more appear in one
// step (the game's own load, or the debug menu's Contacts). A contact the game no longer holds (a new
// game, an earlier saved position) is not shown:
// the list is always this playthrough's, and the notes are kept for when it comes back.
//
// Tips & Clues: the Genesis game has no talk topics to learn (its talk screens offer fixed A, B
// and C choices, not the keywords of the other console's version); what a talk teaches is kept
// instead as the Pocket Secretary's Tips & Clues pages. They are 96 flags, three longs at
// $FFFC30, each with a text in the ROM (96 longs at $C2716, read by the page's code at $0F9E8).
// Shown here in the game's order, which is the story's.

import { districtName } from "./names.ts";

export const CONTACTS = 0xfc2c;
export const CONTACT_COUNT = 13;
export const CONTACT_MASK = (1 << CONTACT_COUNT) - 1;
export const CONTACT_NAMES = 0xc66ac;
export const CONTACT_CARDS = 0xc66e0;
export const CLUES = 0xfc30;
export const CLUE_COUNT = 96;
export const CLUE_TEXTS = 0xc2716;
const LONGEST = 400;
/** Snapshots come every few frames; a gap longer than this (or a step back) is a loaded position. */
const JUMP_FRAMES = 120;

function long(bytes: Uint8Array, at: number): number {
  return at >= 0 && at + 3 < bytes.length
    ? ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0
    : 0xffffffff;
}

/** The contacts' flags (bits 0 to 12) from one work-RAM snapshot. */
export function contactBits(ram: Uint8Array): number {
  return ram.length < 0x10000 ? 0 : long(ram, CONTACTS) & CONTACT_MASK;
}

/** The text at `at` up to $FF, lines split by $80; null when it is not text. */
function lines(rom: Uint8Array, at: number, longest = LONGEST): string[] | null {
  if (at >= rom.length) return null;
  const out: string[] = [""];
  for (let i = at; i < rom.length && i < at + longest; i++) {
    const c = rom[i];
    if (c === 0xff) return out;
    if (c === 0x80) out.push("");
    else if (c >= 0x20 && c <= 0x7e) out[out.length - 1] += String.fromCharCode(c);
    else return null;
  }
  return null;
}

export interface ContactCard {
  /** The contact's number (its bit). */
  n: number;
  name: string;
  /** "Fixer", "Street Decker" and so on; "" when the card gives none. */
  role: string;
  /** What they sell, offer or know, a line each. */
  offers: string[];
}

const cards = new WeakMap<Uint8Array, ContactCard[]>();

/** The game's 13 contact cards, read from the ROM (empty when it does not hold them). */
export function contactCards(rom: Uint8Array): ContactCard[] {
  let got = cards.get(rom);
  if (got) return got;
  got = [];
  for (let n = 0; n < CONTACT_COUNT; n++) {
    const name = lines(rom, long(rom, CONTACT_NAMES + n * 4));
    const card = lines(rom, long(rom, CONTACT_CARDS + n * 4));
    if (!name || name.length !== 1 || !name[0] || !card) {
      got = [];
      break;
    }
    // The card's first line is the name again; then the role; then the offers, a line that goes
    // on beginning with two spaces.
    const rest = card.slice(1).filter((l) => l.trim());
    const offers: string[] = [];
    for (const l of rest.slice(1)) {
      if (/^\s\s/.test(l) && offers.length) offers[offers.length - 1] += ` ${l.trim()}`;
      else offers.push(l.trim());
    }
    got.push({ n, name: name[0].trim(), role: (rest[0] ?? "").trim(), offers });
  }
  cards.set(rom, got);
  return got;
}

/** The game's short lines joined into paragraphs (a blank line ends one; after a hyphen, no space). */
function paragraphs(ls: string[]): string[] {
  const out: string[] = [];
  let cur = "";
  for (const l of ls.map((x) => x.trim())) {
    if (!l) {
      if (cur) out.push(cur);
      cur = "";
    } else cur = !cur ? l : /\w-$/.test(cur) ? cur + l : `${cur} ${l}`;
  }
  if (cur) out.push(cur);
  return out;
}

const clueTexts = new WeakMap<Uint8Array, string[][]>();

/** The 96 Tips & Clues texts from the ROM, paragraphs each (empty when it does not hold them). */
export function clues(rom: Uint8Array): string[][] {
  let got = clueTexts.get(rom);
  if (got) return got;
  got = [];
  for (let n = 0; n < CLUE_COUNT; n++) {
    // The longest, a letter, is under 800 bytes.
    const text = lines(rom, long(rom, CLUE_TEXTS + n * 4), 1000);
    if (!text) {
      got = [];
      break;
    }
    got.push(paragraphs(text));
  }
  clueTexts.set(rom, got);
  return got;
}

/** The Tips & Clues the game holds now, by number (0 to 95, the game's order). */
export function clueNumbers(ram: Uint8Array): number[] {
  const out: number[] = [];
  if (ram.length < 0x10000) return out;
  for (let n = 0; n < CLUE_COUNT; n++) if ((long(ram, CLUES + (n >> 5) * 4) >>> (n & 31)) & 1) out.push(n);
  return out;
}

/** The companion's note of where and when a contact joined. */
export interface ContactNote {
  n: number;
  /** Milliseconds since 1970. */
  at: number;
  /** "Jump House, Redmond Barrens", or the district alone on its street; "" before any area was named. */
  where: string;
}

export interface NotebookRecord {
  contacts: ContactNote[];
}

export interface NotebookContact extends ContactCard {
  where: string;
  at: number;
}

export interface NotebookView {
  /** False before a game is under way. */
  on: boolean;
  /** The contacts held now, in the order they joined (the ones noted first, then the game's order). */
  contacts: NotebookContact[];
  /** The game's Tips & Clues held now, in its order: each a list of paragraphs. */
  clues: string[][];
}

export const NO_NOTEBOOK: NotebookView = { on: false, contacts: [], clues: [] };

/**
 * Follows the contacts' flags from one snapshot to the next and notes where each joined.
 * `kept` is what `record()` gave in an earlier session.
 */
export class Notebook {
  notes: ContactNote[] = [];
  version = 0;
  private bits = -1;
  private district = "";
  private frame = -1;
  private readonly now: () => number;

  constructor(kept?: unknown, now: () => number = Date.now) {
    this.now = now;
    const k = kept as Partial<NotebookRecord> | null | undefined;
    if (k && Array.isArray(k.contacts)) {
      const seen = new Set<number>();
      for (const c of k.contacts) {
        if (c && Number.isInteger(c.n) && c.n >= 0 && c.n < CONTACT_COUNT && !seen.has(c.n)) {
          seen.add(c.n);
          this.notes.push({ n: c.n, at: Number(c.at) || 0, where: typeof c.where === "string" ? c.where : "" });
        }
      }
    }
  }

  record(): NotebookRecord {
    return { contacts: this.notes };
  }

  forget(): void {
    this.notes = [];
    this.bits = -1;
    this.frame = -1;
    this.version++;
  }

  /**
   * One snapshot while a game is under way: `area` the area's number (-1 for none) and `where`
   * its name on the map. The contacts of the first snapshot, of one after a jump in time and of
   * a step that gives two or more are noted with no place (held already, or from a load).
   * `frame` is the snapshot's frame number, when known.
   */
  observe(ram: Uint8Array, rom: Uint8Array, area: number, where: string, frame?: number): void {
    if (frame !== undefined) {
      if (this.frame >= 0 && (frame < this.frame || frame - this.frame > JUMP_FRAMES)) {
        // A saved state was loaded: what was noted of the place and the flags no longer applies.
        this.bits = -1;
        this.district = "";
      }
      this.frame = frame;
    }
    const street = districtName(rom, area);
    if (street) this.district = street;
    const bits = contactBits(ram);
    if (bits === this.bits) return;
    const gained = bits & ~(this.bits < 0 ? 0 : this.bits);
    // Two or more at once is a load (the game's own, or a menu's), not a meeting.
    const first = this.bits < 0 || (gained & (gained - 1)) !== 0;
    this.bits = bits;
    for (let n = 0; n < CONTACT_COUNT; n++) {
      if (!(gained & (1 << n)) || this.notes.some((c) => c.n === n)) continue;
      const place = first ? "" : where && this.district && where !== this.district ? `${where}, ${this.district}` : where || this.district;
      this.notes.push({ n, at: first ? 0 : this.now(), where: place });
      this.version++;
    }
  }

  view(ram: Uint8Array, rom: Uint8Array): NotebookView {
    const all = contactCards(rom);
    const bits = contactBits(ram);
    const texts = clues(rom);
    const held = texts.length ? clueNumbers(ram).map((n) => texts[n]) : [];
    if (!all.length) return { on: true, contacts: [], clues: held };
    const order = [...this.notes.map((c) => c.n), ...all.map((c) => c.n).filter((n) => !this.notes.some((c) => c.n === n))];
    const contacts: NotebookContact[] = [];
    for (const n of order) {
      if (!(bits & (1 << n))) continue;
      const note = this.notes.find((c) => c.n === n);
      contacts.push({ ...all[n], where: note?.where ?? "", at: note?.at ?? 0 });
    }
    return { on: true, contacts, clues: held };
  }
}
