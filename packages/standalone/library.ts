// Which games the player with no server has, and which page to show. Plain logic, browser and
// Node alike (test/standalone.test.ts). The server's versions of these (packages/games/library.ts,
// packages/player/routes.ts) read files on the PC; here the player picks ROM files once and the
// page keeps a copy in its own storage (on Android, the app's private storage).

import { ALL_GAMES, GAMES } from "../games/index.ts";
import type { KnownGame } from "../games/index.ts";
import { cartridgeImage } from "../games/romfile.ts";
import { classify, featureTag, plainKnown } from "../games/copies.ts";
import { byTitle } from "../player/chooser.ts";
import { aboutInfo } from "../player/menu.ts";
import { ArchiveError, archiveKind, baseName, romsFromArchive } from "../archive/index.ts";
import { bestPerTitle, chooseRom, takenLine, titlePart } from "../archive/choose.ts";
import type { Judged } from "../archive/choose.ts";
import type { KeyStore } from "./routes.ts";

/** One kept copy of a game. */
export interface StoredCopy {
  /** The store key of its ROM ("rom/<id>" for the first copy kept). */
  rom: string;
  /** The version in a few words, "" when not known. */
  version: string;
  /** The list's short note for it. */
  note: string;
  /** True when it gets the game's wide view and Tweaks. */
  extras: boolean;
  /** Higher is better (identify.ts, rank). */
  rank: number;
  /** What tells two copies apart: the SHA-1 of the image, or the plain player's id. */
  sum: string;
  /** The name of the file it was picked from. */
  file: string;
}

export interface StoredGame {
  id: string;
  /** The game's proper title (the header's for a copy played with the plain player). */
  title: string;
  /** The list's short note: the copy played's. */
  note: string;
  /** True when it plays with the plain player. */
  plain?: boolean;
  /** The copies kept, the one played by default first. Absent in a record from before copies. */
  copies?: StoredCopy[];
}

/** What a picked file is: a game and the copy it is, or why it is not taken. */
export type Picked = { ok: true; game: StoredGame; copy: StoredCopy } | { ok: false; reason: string };

/**
 * Looks at a file the player picked, by the same rule as the PC library (packages/games/copies.ts):
 * any Mega Drive ROM is taken, a copy a game here recognises with that game's features, any other
 * with the plain player; recognised by contents, never by name. `name` is the file's name.
 */
export function identifyPicked(file: Uint8Array, name = ""): Picked {
  // An interleaved SMD file is looked at as the plain image inside it (that image is what is kept).
  const rom = cartridgeImage(file);
  const c = classify(rom);
  if (!c.ok) return { ok: false, reason: c.reason };
  const k = c.copy;
  const copy: StoredCopy = {
    rom: `rom/${k.id}`,
    version: k.version,
    note: k.note,
    extras: k.extras,
    rank: k.rank,
    sum: k.identity.sha1 || k.id,
    file: name,
  };
  const title = k.plain && name && !readableTitle(k.title) ? titleFromFile(name) || k.title : k.title;
  return { ok: true, game: { id: k.id, title, note: k.note, ...(k.plain ? { plain: true } : {}), copies: [copy] }, copy };
}

/** False for a header's title that is no name: empty, the stand-in for none, or mostly not letters and digits. */
export function readableTitle(title: string): boolean {
  const letters = (title.match(/[A-Za-z0-9]/g) ?? []).length;
  return title !== "Untitled cartridge" && letters >= 3 && letters >= title.replace(/\s/g, "").length * 0.7;
}

/** A file's name as a title: no folder, no ending, none of the bracketed marks collections add. */
export function titleFromFile(name: string): string {
  const file = name.slice(name.lastIndexOf("/") + 1).replace(/\.[A-Za-z0-9]{1,4}$/, "");
  return file.replace(/\s*[([].*$/, "").trim();
}

/** The game a record names: the project's, else (a plain copy) a plain player of its own. */
export function knownFor(game: { id: string; title: string }): KnownGame {
  return ALL_GAMES.find((g) => g.game.id === game.id) ?? plainKnown(game.id, game.title);
}

/** The small tag on a game's entry ("Wide view + Tweaks"); no companion here. */
export function tagFor(game: StoredGame): string {
  const known = ALL_GAMES.find((g) => g.game.id === game.id);
  return known && !game.plain ? featureTag(known, game.copies?.[0]?.extras !== false, false) : "";
}

/** The games in the order the server finds them (the project's order in ALL_GAMES, then plain copies), of those stored. */
export function inProjectOrder(games: StoredGame[]): StoredGame[] {
  const order = ALL_GAMES.map((g) => g.game.id);
  const at = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  return games
    .map((g, i) => ({ g, i }))
    .sort((a, b) => at(a.g.id) - at(b.g.id) || a.i - b.i)
    .map(({ g }) => g);
}

/** The games in the chooser's order: alphabetical by title, as on the server (chooser.ts, byTitle). */
export function inChooserOrder(games: StoredGame[]): StoredGame[] {
  return byTitle(
    games,
    (g) => g.title,
    (g) => g.id,
  );
}

/** A name as players write it, down to its letters and digits: "Addams Family, The" and "The Addams Family" are one. */
function plainName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/,\s*the\b/, "")
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, "");
}

/**
 * Names collections give two of the games here that their own titles do not hold: Phantasy Star IV
 * under its subtitle (spelt both ways), and Beyond Oasis under its European name.
 */
const ALSO_NAMED = ["Phantasy Star: The End of the Millennium", "Phantasy Star: The End of the Millenium", "The Story of Thor"];

let extrasNames: { full: Set<string>; main: Set<string> } | null = null;

/**
 * True when a file's name matches a game this app has its own features for. A hint for a list of
 * file names, read from the name alone: what a file is, is decided from its contents when it is added.
 * "Title - Subtitle" matches "Title: Subtitle" or a game called just "Title"; a different subtitle of
 * a series does not match.
 */
export function likelyExtras(file: string): boolean {
  if (!extrasNames) {
    extrasNames = { full: new Set(ALSO_NAMED.map(plainName)), main: new Set() };
    for (const { game } of GAMES)
      for (const title of [game.title, ...game.title.split(" / ")]) {
        extrasNames.full.add(plainName(title));
        extrasNames.main.add(plainName(title.split(":")[0]));
      }
  }
  const title = titlePart(file);
  const whole = plainName(title);
  return extrasNames.full.has(whole) || extrasNames.main.has(whole) || extrasNames.full.has(plainName(title.split(" - ")[0]));
}

/**
 * The prefix of a game's remembered settings in the page's storage: the same as the server's
 * (packages/player/routes.ts, storagePrefix; a test checks they agree), so a game's settings are
 * kept the same way with or without a server.
 */
export function storagePrefix(gameId: string): string {
  return GAMES[0] && GAMES[0].game.id === gameId ? "" : `${gameId}.`;
}

export type Page =
  | { kind: "pick" }
  | { kind: "saves" }
  | { kind: "about" }
  | { kind: "chooser"; games: StoredGame[] }
  | { kind: "player"; game: StoredGame | null };

/**
 * Which page "/" shows, by the same rules as the server (routes.ts, pageFor): ?play=<id> plays
 * that game (?copy=<n> one of its copies, boot.ts); ?choose=1, or no query with several games,
 * is the chooser, which lists every game kept (a game the player has is never hidden)
 * in alphabetical order. Otherwise the first game (in the project's order). With no game
 * kept yet, or ?pick=1 (the chooser's "Add ROM files"), the page that asks for the ROM files.
 * ?saves=1, with or without games, is the Saves page (export and import, boot.ts).
 * ?about=1, with or without games, is the About page (boot.ts).
 */
export function pageFor(search: string, stored: StoredGame[]): Page {
  const query = new URLSearchParams(search);
  const games = inProjectOrder(stored);
  const play = query.get("play");
  if (play) return { kind: "player", game: games.find((g) => g.id === play) ?? null };
  if (query.get("saves") === "1") return { kind: "saves" };
  if (query.get("about") === "1") return { kind: "about" };
  if (!games.length || query.get("pick") === "1") return { kind: "pick" };
  if (query.get("choose") === "1" || (search === "" && games.length > 1)) return { kind: "chooser", games: inChooserOrder(games) };
  return { kind: "player", game: games[0] };
}

/** A record from before copies were kept: one copy, at "rom/<id>". */
function copiesOf(game: StoredGame): StoredCopy[] {
  return game.copies?.length
    ? game.copies
    : [{ rom: `rom/${game.id}`, version: "", note: game.note, extras: true, rank: 1, sum: "", file: "" }];
}

const encode = (game: StoredGame) => new TextEncoder().encode(JSON.stringify(game));

/**
 * Each kept copy is looked at again from its ROM, so the list's note, version, extras and rank follow
 * today's identification rules, not the ones in force when the file was picked. A copy whose ROM
 * cannot be read or is no longer taken keeps its record. The record is written back only if it changed.
 * The ROMs are large, so storedGames does this once per app version (see REFRESHED).
 */
async function refreshed(store: KeyStore, key: string, game: StoredGame): Promise<StoredGame> {
  const copies: StoredCopy[] = [];
  for (const c of game.copies ?? []) {
    const bytes = (await store.get(c.rom))?.bytes;
    const again = bytes ? identifyPicked(bytes) : null;
    const { version, note, extras, rank } = again?.ok ? again.copy : c;
    copies.push({ ...c, version, note, extras, rank });
  }
  const next = { ...game, note: copies[0]?.note ?? game.note, copies };
  if (JSON.stringify(next) !== JSON.stringify(game)) await store.set(key, encode(next));
  return next;
}

/** The key of the app version the kept copies were last looked at under. */
const REFRESHED = "meta/refreshed";

/**
 * The games whose ROM is kept. A record from before copies were kept (its title the header's, its
 * note the long text) is looked at again once from its ROM and written back in today's form; every
 * copy kept is refreshed from today's rules too, once after each app update (refreshed).
 */
export async function storedGames(
  store: KeyStore,
  appVersion = aboutInfo().version,
  /** Told as each game is looked at again after an app update, which reads its ROM: (games done, games in all). */
  checking?: (done: number, total: number) => void,
): Promise<StoredGame[]> {
  const out: StoredGame[] = [];
  const due = new TextDecoder().decode((await store.get(REFRESHED))?.bytes ?? new Uint8Array()) !== appVersion;
  const keys = await store.keys("game/");
  for (const [n, key] of keys.entries()) {
    if (due && keys.length) checking?.(n, keys.length);
    const info = await store.get(key);
    if (!info) continue;
    let game: StoredGame;
    try {
      game = JSON.parse(new TextDecoder().decode(info.bytes)) as StoredGame;
    } catch {
      continue; // a record that cannot be read: the game is picked again
    }
    // A store that reads ROMs on demand says whether the file is there; no ROM is opened to list the games.
    if (store.has && game.copies && !due) {
      if (await store.has(copiesOf(game)[0].rom)) out.push(game);
      continue;
    }
    const rom = await store.get(copiesOf(game)[0].rom);
    if (!rom) continue;
    if (!game.copies) {
      const again = identifyPicked(rom.bytes);
      if (again.ok) {
        game = { ...again.game, id: game.id, copies: [{ ...again.copy, rom: `rom/${game.id}` }] };
        await store.set(key, encode(game));
      }
    } else if (due) {
      game = await refreshed(store, key, game);
    }
    out.push(game);
  }
  if (due) await store.set(REFRESHED, new TextEncoder().encode(appVersion));
  return out;
}

/** A different copy of a game already kept, picked now: what the player may still choose. */
export interface CopyQuestion {
  id: string;
  /** "both": keep the other copy too. "new": play the new copy instead of the one kept. */
  choices: ("both" | "new")[];
  /** The copy not in use now, and its image (kept in memory until answered). */
  copy: StoredCopy;
  image: Uint8Array;
}

/** One ROM of an archive the player is asked about: what it is, and its bytes (in memory until answered). */
export interface ArchiveOption {
  /** Its name inside the archive. */
  name: string;
  /** The game's title (the header's for a plain copy). */
  title: string;
  /** The version in a few words, "" when not known. */
  version: string;
  /** "Wide view + Tweaks", or the plain player's note. */
  what: string;
  /** True for the one recommended (listed first). */
  recommended: boolean;
  bytes: Uint8Array;
}

/** An archive holding several ROMs where the best is not clear: the player picks one or several. */
export interface ArchiveQuestion {
  /** The archive's name. */
  archive: string;
  /** Recommended first. */
  options: ArchiveOption[];
}

/** One line of the pick report: "ps4.gen: Phantasy Star IV", or why a file was refused. */
export interface PickLine {
  name: string;
  ok: boolean;
  text: string;
  /** True when a game not kept before was added. */
  added?: boolean;
  ask?: CopyQuestion;
  /** An archive of several ROMs whose best is not clear: which to add. */
  pick?: ArchiveQuestion;
  /** True when the line says which ROM of an archive was taken (worth showing before the list). */
  told?: boolean;
}

/** A file to keep: a picked file, or (`unpacked`) a ROM already taken out of an archive. */
export interface PickedFile {
  name: string;
  bytes: Uint8Array;
  /** The ROM's own name when it differs from `name` (a ROM taken out of an archive). */
  file?: string;
  /** True when the bytes are a ROM already taken out of an archive: never looked at as an archive again. */
  unpacked?: boolean;
  /** What unpackAll gave for these bytes, when the caller has it already: the archive is not unpacked twice. */
  looked?: Unpacked;
}

/** How keepPicked treats an archive of several ROMs. */
export interface KeepOptions {
  /** "ask" (a few files picked): take the best when clear, else ask. "all" (many files ticked at once): the best of each game, no question. */
  several?: "ask" | "all";
  /** Games not to add. */
  skip?: Set<string>;
}

/** The words for what a copy gets: "Wide view + Tweaks", or the note of a copy that plays without them. */
function whatItGets(game: StoredGame, copy: StoredCopy): string {
  const tag = tagFor(game);
  return tag || copy.note || "";
}

/**
 * Keeps the picked files that are Mega Drive ROMs and says what happened to each, one short line
 * per file, refusals last. A second copy never silently replaces the first: the better copy by
 * rank is the one played, and the line asks once whether to keep both (or, when the new copy is
 * not the better one, to use it instead). Saves belong to the game, not the copy
 * ("save/<game id>/...", routes.ts), so changing copies keeps them.
 *
 * An archive that holds several ROMs: every one is looked at (classify, as the library) and the
 * best taken by packages/archive/choose.ts, its line saying which and why; when that is not clear,
 * the line asks (`pick`) and answerPick keeps the ones the player chose. A copy of the plain player
 * kept before from one of the archive's other ROMs is replaced by the one taken (its saves stay).
 */
export async function keepPicked(store: KeyStore, files: PickedFile[], options: KeepOptions = {}): Promise<PickLine[]> {
  const good: PickLine[] = [];
  const bad: PickLine[] = [];
  const several = options.several ?? "ask";
  for (const chosen of files) {
    // A ROM packed in a .zip (or .7z) is taken out first and kept unpacked, under its own name.
    const looked = chosen.unpacked
      ? { roms: [{ name: chosen.name, file: chosen.file ?? chosen.name, bytes: chosen.bytes }] }
      : (chosen.looked ?? (await unpackAll(chosen)));
    if ("reason" in looked) {
      bad.push({ name: chosen.name, ok: false, text: `${chosen.name}: ${looked.reason}` });
      continue;
    }
    if (looked.roms.length === 1) {
      const f = looked.roms[0];
      const line = await keepOne(store, f.name, f.file, f.bytes, options.skip);
      if (line) (line.ok ? good : bad).push(line);
      continue;
    }
    const seen = looked.roms.map((r) => ({ r, p: identifyPicked(r.bytes, baseName(r.file)) }));
    const usable = seen.filter((x) => x.p.ok) as { r: (typeof seen)[number]["r"]; p: Extract<Picked, { ok: true }> }[];
    if (!usable.length) {
      bad.push({ name: chosen.name, ok: false, text: `${chosen.name}: none of the ${seen.length} files inside is a Mega Drive ROM` });
      continue;
    }
    const judged: Judged[] = usable.map(({ r, p }) => ({
      name: r.file,
      game: p.game.id,
      rank: p.copy.rank,
      plain: !!p.game.plain,
      sum: p.copy.sum,
    }));
    const keepAt = async (i: number, text?: (title: string) => string) => {
      const { r } = usable[i];
      return keepOne(store, `${baseName(r.file)} (from ${chosen.name})`, baseName(r.file), r.bytes, options.skip, text);
    };
    if (several === "all") {
      for (const i of bestPerTitle(judged, chosen.name)) {
        const line = await keepAt(i);
        if (line) (line.ok ? good : bad).push(line);
      }
      continue;
    }
    const choice = chooseRom(judged, chosen.name);
    if (choice.kind === "take") {
      const j = judged[choice.take];
      const line = await keepAt(choice.take, (title) => `${chosen.name}: ${title}`);
      if (!line) continue;
      if (!line.ok) {
        bad.push(line);
        continue;
      }
      const replaced = await replacePlain(
        store,
        choice.others.map((i) => usable[i].p.game).filter((g) => g.plain && g.id !== j.game),
      );
      const told =
        takenLine(baseName(j.name), j, choice.others.length) +
        (replaced.length ? `; it replaces ${replaced.join(", ")} in your list (saves kept)` : "");
      good.push({ ...line, text: `${line.text}. ${told}`, told: true });
      continue;
    }
    if (choice.kind === "none") continue;
    const opts: ArchiveOption[] = choice.order.map((i, n) => {
      const { r, p } = usable[i];
      return {
        name: r.file,
        title: p.game.title,
        version: p.copy.version,
        what: whatItGets(p.game, p.copy),
        recommended: n === 0,
        bytes: r.bytes,
      };
    });
    const why =
      choice.why === "games"
        ? "holds different games"
        : choice.why === "equal"
          ? "holds versions that are equally good"
          : "holds ROMs no game here recognises";
    good.push({
      name: chosen.name,
      ok: true,
      text: `${chosen.name} ${why}: choose which to add`,
      pick: { archive: chosen.name, options: opts },
    });
  }
  return [...good, ...bad];
}

/** Keeps one ROM and says what happened; null when its game is in `skip`. `say` words the line of a game added. */
async function keepOne(
  store: KeyStore,
  name: string,
  file: string,
  bytes: Uint8Array,
  skip?: Set<string>,
  say?: (title: string) => string,
): Promise<PickLine | null> {
  const picked = identifyPicked(bytes, file);
  if (!picked.ok) return { name, ok: false, text: `${name}: ${picked.reason}` };
  const { game, copy } = picked;
  if (skip?.has(game.id)) return null;
  const image = cartridgeImage(bytes);
  const key = `game/${game.id}`;
  const old = await store.get(key);
  let had: StoredGame | null = null;
  try {
    if (old) had = JSON.parse(new TextDecoder().decode(old.bytes)) as StoredGame;
  } catch {
    // a damaged record: kept anew, as storedGames promises ("the game is picked again")
  }
  const hadRom = had ? await store.get(copiesOf(had)[0].rom) : null;
  if (!had || !hadRom) {
    await store.set(copy.rom, image);
    await store.set(key, encode(game));
    return { name, ok: true, text: say ? say(game.title) : `${name}: ${game.title}`, added: true };
  }
  const kept = copiesOf(had);
  // A record from before copies: its copy's sum is not known, so it is worked out now.
  if (!kept[0].sum) {
    const again = identifyPicked(hadRom.bytes);
    if (again.ok) kept[0] = { ...again.copy, rom: kept[0].rom, file: kept[0].file };
  }
  if (kept.some((c) => c.sum === copy.sum))
    return { name, ok: true, text: say ? `${say(game.title)} (already kept)` : `${name}: ${game.title} (already kept)` };
  const inUse = kept[0];
  const what = copy.version ? `${copy.version} copy` : "another copy";
  if (copy.rank > inUse.rank) {
    // The better copy is played from now on; the old one can still be kept beside it.
    await store.set(inUse.rom, image);
    const next = [{ ...copy, rom: inUse.rom }, ...kept.slice(1)];
    await store.set(key, encode({ ...had, note: copy.note, copies: next }));
    return {
      name,
      ok: true,
      text: `${say ? say(game.title) : `${name}: ${game.title}`}, ${what} (a better copy, played from now on)`,
      ask: { id: game.id, choices: ["both"], copy: { ...inUse, rom: "" }, image: hadRom.bytes },
    };
  }
  if (!had.copies) await store.set(key, encode({ ...had, copies: kept }));
  return {
    name,
    ok: true,
    text: `${say ? say(game.title) : `${name}: ${game.title}`}, ${what} (you already have an equal or better copy)`,
    ask: { id: game.id, choices: ["both", "new"], copy: { ...copy, rom: "" }, image },
  };
}

/** Where a game's record goes when a better copy replaces it in the list: out of the list, never deleted. */
export const REPLACED_PREFIX = "replaced/";

/**
 * Takes plain-player games kept before out of the list: the archive's poorer ROMs, now that its
 * best is kept. Nothing is deleted: each record moves to `replaced/game/<id>`, and its ROM (an
 * earlier Android build's copy included) and its saves stay as they are. Only the player's own
 * Remove deletes (removeGame). Returns their titles.
 */
async function replacePlain(store: KeyStore, games: StoredGame[]): Promise<string[]> {
  const out: string[] = [];
  for (const g of games) {
    const record = await store.get(`game/${g.id}`);
    if (!record) continue;
    await store.set(`${REPLACED_PREFIX}game/${g.id}`, record.bytes);
    await store.delete(`game/${g.id}`);
    out.push(g.title);
  }
  return out;
}

/** Keeps the ROMs the player chose from an archive's question (by index into its options). */
export async function answerPick(store: KeyStore, q: ArchiveQuestion, chosen: number[]): Promise<PickLine[]> {
  const files = chosen
    .map((i) => q.options[i])
    .filter(Boolean)
    .map((o) => ({ name: `${baseName(o.name)} (from ${q.archive})`, file: baseName(o.name), bytes: o.bytes, unpacked: true }));
  return keepPicked(store, files);
}

/** Every ROM of a picked file (one, when it is not an archive), or why there is none. */
export type Unpacked = { roms: { name: string; file: string; bytes: Uint8Array }[] } | { reason: string };

/**
 * A picked file as the ROMs it holds: an archive's ROMs taken out (packages/archive), anything
 * else as it is. `name` is the picked file's name (shown in the report), `file` the ROM's own name
 * inside the archive (folders included). An archive that cannot be read gives the reason instead.
 */
export async function unpackAll(f: { name: string; bytes: Uint8Array }): Promise<Unpacked> {
  if (!archiveKind(f.bytes, f.name)) return { roms: [{ name: f.name, file: f.name, bytes: f.bytes }] };
  try {
    const all = await romsFromArchive(f.bytes, f.name);
    if (all.roms.length === 1) return { roms: [{ name: f.name, file: baseName(all.roms[0].name), bytes: all.roms[0].bytes }] };
    if (!all.roms.length) return { reason: all.problems[0]?.reason ?? "This archive could not be read." };
    return { roms: all.roms.map((r) => ({ name: f.name, file: r.name, bytes: r.bytes })) };
  } catch (e) {
    return { reason: e instanceof ArchiveError ? e.message : "This archive could not be read." };
  }
}

/**
 * A picked file as the ROM it holds: an archive's (first) ROM taken out, anything else as it is.
 * `name` is the picked file's name (shown in the report), `file` the ROM's own name (kept with the
 * copy). An archive that cannot be read gives the reason instead.
 */
export async function unpackPicked(f: {
  name: string;
  bytes: Uint8Array;
}): Promise<{ name: string; file: string; bytes: Uint8Array } | { reason: string }> {
  const all = await unpackAll(f);
  if ("reason" in all) return all;
  const r = all.roms[0];
  return { name: r.name, file: baseName(r.file), bytes: r.bytes };
}

/**
 * Takes a game out of the list at the player's request: its record and the app's stored copies of
 * its ROM. The player's own file is not touched (only the copy picked into this app's storage),
 * and saves and saved states ("save/<id>/...") are kept unless `saves` is true, so adding the game
 * again continues where it was. Returns the number of keys removed.
 */
export async function removeGame(store: KeyStore, id: string, opts: { saves?: boolean } = {}): Promise<number> {
  const key = `game/${id}`;
  const keys = new Set<string>([`rom/${id}`, ...(await store.keys(`rom/${id}/`))]);
  if (opts.saves) for (const k of await store.keys(`save/${id}/`)) keys.add(k);
  keys.add(key);
  // A ROM folder's store gives no bytes for a ROM whose file is gone, yet still lists the key (desktop.ts).
  const listed = new Set(await store.keys(`rom/${id}`));
  let n = 0;
  for (const k of keys) {
    if (!listed.has(k) && !(await store.get(k))) continue;
    await store.delete(k);
    n++;
  }
  return n;
}

/** Answers a pick line's question once. Returns the line's new words. */
export async function answerCopy(store: KeyStore, ask: CopyQuestion, choice: "both" | "new"): Promise<string> {
  const key = `game/${ask.id}`;
  const e = await store.get(key);
  if (!e) return "That game is no longer kept.";
  const game = JSON.parse(new TextDecoder().decode(e.bytes)) as StoredGame;
  const kept = copiesOf(game);
  if (choice === "new") {
    await store.set(kept[0].rom, ask.image);
    kept[0] = { ...ask.copy, rom: kept[0].rom };
    await store.set(key, encode({ ...game, note: ask.copy.note, copies: kept }));
    return "The new copy is played from now on.";
  }
  if (kept.some((c) => c.sum === ask.copy.sum)) return "Both copies are kept.";
  const rom = `rom/${ask.id}/${(ask.copy.sum || String(Date.now())).slice(0, 12).toLowerCase()}`;
  await store.set(rom, ask.image);
  // The one played by default stays first; the others follow, the better first.
  const rest = [...kept.slice(1), { ...ask.copy, rom }].sort((a, b) => b.rank - a.rank);
  await store.set(key, encode({ ...game, copies: [kept[0], ...rest] }));
  return "Both copies are kept: the game's entry asks which to play.";
}

/** The store key of the ROM to play for a game and a copy number (0, the default, when out of range). */
export function romKeyFor(game: StoredGame, copy: number): string {
  const all = copiesOf(game);
  return (all[copy] ?? all[0]).rom;
}

/** A copy's words in the one-line choice of copy. */
export function copyLabel(c: StoredCopy): string {
  return `${c.version || "Unknown version"}${c.file ? `: ${c.file}` : ""}`;
}

/**
 * The settings a handheld starts with, before the player has chosen any:
 * the bigger picture that fills the screen, square pixels, and Fit for the scenes that
 * stay at the console's size (battles, menus), so they fill the screen's height. Keys are the
 * player's (packages/player/settings.ts): "view" belongs to each game, the others are shared.
 */
export const HANDHELD_DEFAULTS: { key: string; value: string; perGame: boolean }[] = [
  { key: "view", value: "fill", perGame: true },
  { key: "shape", value: "square", perGame: false },
  { key: "scaling", value: "fit", perGame: false },
];

/**
 * Writes the handheld's starting settings where nothing is remembered yet; a setting the player
 * has chosen is never changed. `get` and `set` are the page's storage (localStorage).
 * Returns the keys written.
 */
export function seedDefaults(get: (key: string) => string | null, set: (key: string, value: string) => void, gameIds: string[]): string[] {
  const written: string[] = [];
  for (const d of HANDHELD_DEFAULTS) {
    const keys = d.perGame ? gameIds.map((id) => `sfp.${storagePrefix(id)}${d.key}`) : [`sfp.${d.key}`];
    for (const key of keys) {
      if (get(key) !== null) continue;
      set(key, d.value);
      written.push(key);
    }
  }
  return written;
}
