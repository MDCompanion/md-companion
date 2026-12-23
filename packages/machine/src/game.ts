// The seam between the console engine and a game. Pure: types, and a few small helpers.
//
// The engine (this package, the player, the companion kit) knows the console and nothing about
// any game: no address, routine or screen of a game is named in it. Everything that is true of
// one game only lives in a game module (packages/games/<game>/module.ts), which is one object of
// the shape below. Every part except the first three is optional: a module with only those is
// a game that boots and plays, with saved states, speed options and filters, and nothing more.

import type { CartridgeOverrides } from "./cartridge.ts";
import type { Button, Genesis } from "./genesis.ts";
import type { RomPatch } from "./patch.ts";

/**
 * "supported": a verified dump the project is tested against.
 * "known-unverified": the right game, but a version or dump nobody has checked here yet.
 * "unsupported": the game's name is on it, but it is a bad dump, a hack or a translation.
 * "not-this-game": another cartridge.
 */
export type GameSupport = "supported" | "known-unverified" | "unsupported" | "not-this-game";

export interface GameIdentity {
  support: GameSupport;
  /** Which version of the game, in a word ("US", "Europe"), or null when not this game. */
  version: string | null;
  /** One or two plain sentences, safe to show the player. Never game content. */
  message: string;
  size: number;
  crc32: string;
  sha1: string;
  /** Whether the checksum in the ROM's header matches its contents. */
  checksumValid: boolean;
  /**
   * False when this copy gets neither the game's wide view nor its tweaks (another layout).
   * Absent: it gets whatever the game has.
   */
  extras?: boolean;
  /** True when the player cannot run this game or version at all (hardware it lacks). */
  cannotRun?: boolean;
  /**
   * Where this verified dump stands in the game's own list of verified dumps (0 or absent: the
   * first, the one the game prefers). Breaks the tie when two verified copies are found.
   */
  order?: number;
}

/**
 * Which console the machine plays, as its version register ($A10001) tells the game:
 * "overseas": overseas, 60 Hz (the default);
 * "japan": domestic, 60 Hz; "europe": overseas, 50 Hz. Europe also selects the PAL frame
 * (313 lines, 49.70 frames a second) and the PAL sound clock. The other two stay at 60 Hz.
 */
export type ConsoleRegion = "overseas" | "japan" | "europe";

/**
 * The console a header names, when it names Europe and nothing else ("E" or the newer "8").
 * A US header, a Japanese header, or one made for several regions returns undefined, so those
 * cartridges keep the overseas 60 Hz console.
 */
export function regionFromHeader(regions: string): ConsoleRegion | undefined {
  const letters = regions.trim().replace(/[^A-Za-z0-9]/g, "");
  if (letters === "E" || letters === "8") return "europe";
  return undefined;
}

/**
 * Which console to power on. A setting of "50", "60" or "japan" forces one. Otherwise the
 * known list wins, then a Europe-only header, and anything else stays the default console.
 */
export function resolveConsole(listed: ConsoleRegion | undefined, header: string, setting: string | undefined): ConsoleRegion | undefined {
  if (setting === "50") return "europe";
  if (setting === "60") return "overseas";
  if (setting === "japan") return "japan";
  if (listed) return listed;
  return regionFromHeader(header);
}

/**
 * Where the console's picture sits in the picture the player shows (the renderer has all of it):
 * the margins of a bigger picture, and where its status panels were moved to in the last frame.
 */
export interface MenuPicture {
  left: number;
  top: number;
  /** True when the last frame was drawn with panels moved. */
  moving: boolean;
  /** Per cell of the console's 40 by 28 grid: the panel it belongs to (0: none). */
  cellGroup: ArrayLike<number>;
  /** Per panel: how far it was moved, in pixels. */
  groupDx: ArrayLike<number>;
  groupDy: ArrayLike<number>;
}

/**
 * A game's menus worked by the mouse, a tap and the number keys (GameModule.menuInput). The
 * module reads its own menus and answers with button presses only, through the player's input
 * path. It does not write the game's memory; Dune's is the one exception (it moves the cursor and the camera). The player
 * owns the setting (kept per game, off unless `onWithTouch` says otherwise), the clicks and the keys.
 */
export interface MenuInput {
  /** Only the name box. No menu taps or number keys. */
  typingOnly?: boolean;
  /** The row on the Controls page, and its line of explanation. */
  label: string;
  hint: string;
  /** A paragraph for the list of all controls (HTML written by the module itself). */
  controls: string;
  /** Made once per machine, with its ROM; null when this copy's menus are not known (the row is then not offered). */
  open(rom: Uint8Array): MenuInputSession | null;
  /**
   * True when the option starts on for a player whose main pointer is a touch screen (a phone, a
   * handheld) and who has not chosen: for a game whose input acts only on taps on the picture, so
   * play with the pad is unchanged. Without it the option starts off everywhere.
   */
  onWithTouch?: boolean;
}

/**
 * Back to normal speed when something needs the player (GameModule.slowDown): an option on the
 * Speed page, on by default (it changes nothing in the game). Reads the game's memory only.
 */
export interface SlowDown {
  label: string;
  hint: string;
  /** Made once per machine, with its ROM; null when this copy is not known (the row is then not offered). */
  open(rom: Uint8Array): SlowDownWatch | null;
}

/** Looks at work RAM now and then, whatever the speed; says what is new that needs the player, or null. */
export interface SlowDownWatch {
  update(ram: Uint8Array): string | null;
  reset(): void;
}

/** A prompt of the game that takes typing (MenuInputSession.typingPrompt). */
export interface TypingPrompt {
  /** Changes when another prompt opens (the same prompt keeps it while it stays open). */
  id: string;
  /** "name": letters; "amount": a number (the page asks for the number keyboard). */
  kind: "name" | "amount";
  /** What is asked, as the box's label: "Ship's name", "Amount to buy". */
  label: string;
  /** The most characters the game takes. */
  maxLength: number;
  /** The characters the game has, upper case for letters (lower case typed counts as upper). */
  chars: string;
  /** What the game holds now (a name's letters), to start the box with; "" for none. */
  text: string;
  /** A short line under the label ("8 letters", "Most 12.5"). */
  hint?: string;
}

export interface MenuInputSession {
  /**
   * A click or tap at pixel (x, y) of the picture shown (`picture` says where the console's own
   * picture is in it). True when it was taken for a menu (now, or kept until the game is ready).
   */
  tap(machine: Genesis, x: number, y: number, picture: MenuPicture | null): boolean;
  /** Optional single-pointer drag or stationary hold, on release in picture pixels. */
  gesture?(machine: Genesis, points: readonly { x: number; y: number }[], picture: MenuPicture, hold: boolean): boolean;
  /** The key 1 to 9. True when it was taken. */
  key(machine: Genesis, n: number): boolean;
  /**
   * Optional: a typed key ("0" to "9", ".", "Backspace" or "Enter") where the game asks for
   * typing, such as an amount. True when it was taken.
   */
  typed?(machine: Genesis, key: string): boolean;
  /**
   * Optional: the prompt the game is waiting in now that takes typing (a name, an
   * amount), or null. The player then offers a typing box that the system's on-screen keyboard
   * fills. Read every few frames, so it must be cheap and must only look.
   */
  typingPrompt?(machine: Genesis): TypingPrompt | null;
  /**
   * Optional: the whole text typed in that box, given to the game by its own buttons
   * (through `pad`, one press at a time) and finished as the game finishes a name or an amount.
   * Returns the characters it could not type; why goes to `takeNotes`.
   */
  typeText?(machine: Genesis, text: string): { dropped: string };
  /** Called before every frame of play: the buttons to add for that frame (0 when there is nothing to press). */
  pad(machine: Genesis, held: { buttons: number; any: boolean }, picture: MenuPicture | null): number;
  /** Drops whatever was waiting (the option switched off, a state loaded). */
  cancel(): void;
  /** Lines to show the player since the last call (why a tap was dropped). */
  takeNotes(): string[];
}

/**
 * The version register's value for a region: bit 7 overseas, bit 6 50 Hz, bit 5 no expansion
 * unit, bits 0-3 the console's version (0: no licence-screen ROM). Undefined gives $A0.
 */
export function versionRegister(region: ConsoleRegion | undefined): number {
  return region === "japan" ? 0x20 : region === "europe" ? 0xe0 : 0xa0;
}

export interface GameModule {
  /** Folder-safe name: saves are kept under local/runtime-save/<id>. */
  id: string;
  /** The game's name as the player sees it (window title, menu heading). */
  title: string;
  /** Recognises the game and its version from the header and a hash of the ROM. */
  identify(rom: Uint8Array): GameIdentity;
  /** What to say differently from the ROM header about the cartridge, if anything. */
  cartridge?: CartridgeOverrides;
  /** True when the game wants 6-button pads. Default: 3-button. */
  sixButton?: boolean;
  /** Optional console button taps on right-stick flicks, once per return to centre. */
  rightStick?: Partial<Record<"left" | "right" | "up" | "down", Button>>;
  /**
   * The console this copy of the game needs (see ConsoleRegion), for a version that stops on any
   * other. Without it, or when it gives undefined, the console is "overseas".
   */
  region?(rom: Uint8Array): ConsoleRegion | undefined;
  /**
   * True while no game is in progress (logos, opening, title screen and its menus). Used to
   * keep autosaves and playthrough logs away from the title. Without it, a game is taken to be
   * in progress from power-on.
   */
  atTitle?(machine: Genesis): boolean;
  /**
   * True when the title screen is listening for its button, given how often the game read the
   * controller during the last frame. With it the player offers "Skip the opening" and shows a
   * hint on the title screen; without it, neither.
   */
  titleReady?(machine: Genesis, padReadsLastFrame: number): boolean;
  /** The console buttons that answer the title screen, for the hint ("Start"). */
  titleButtons?: string[];
  /**
   * The buttons to give the game this frame, from those the player holds (a bit mask, see
   * buttonMask). For a game whose screens want a different button from the one players expect.
   */
  mapButtons?(machine: Genesis, mask: number): number;
  /** One sentence on what the console's buttons do in this game, for the welcome page (HTML written by the module itself). */
  buttonsHelp?: string;
  /**
   * The mouse, a tap and the number keys in the game's own menus: an option the player offers on
   * its Controls page, off by default unless `onWithTouch` applies (off, nothing here is ever called and the game is as on the
   * console). See MenuInput.
   */
  menuInput?: MenuInput;
  /**
   * True when the fast-forward button should step the speed by default (2x, 4x, 8x, 16x, then
   * normal, a press each) instead of running fast while held: for real-time strategy. The player
   * may change it on the Speed page either way.
   */
  speedSteps?: boolean;
  /**
   * The game's own starting values for player settings, by the setting's key (for example a game
   * made for the wide view starts at `{ view: "fill", zoom: "4" }`). A value the player has chosen
   * always wins; without this every setting starts at the player's own default.
   */
  settingDefaults?: Readonly<Record<string, string>>;
  /** Back to normal speed on danger while the game runs fast (see SlowDown). */
  slowDown?: SlowDown;
  /**
   * The game's own watchers for a companion: made once per machine. They look at the running
   * game (hooks on its routines, a look at its memory after each frame) and add what they
   * notice to the report the machine sends (for example each line of text as it is unpacked).
   */
  watch?(machine: Genesis, feed: WatchFeed): GameWatch;
  /**
   * The rules for a picture bigger than the console's: made once per machine. With it the player
   * offers its View, Zoom and Status bars settings; without it the picture is the console's own.
   */
  wideView?(machine: Genesis): WideViewRules;
  /**
   * Tweaks: deliberate changes to the game's rules that the player may choose, each one a
   * patch to the machine's copy of the ROM (patch.ts). Every one is off by default, and with all
   * of them off the machine is exactly the original. With them the player offers a Tweaks
   * page. Never a way to drive the game in tests: tests press buttons.
   */
  houseRules?: HouseRule[];
}

/** A prompt offered when the player picks one choice: set another rule to a value, marked recommended. */
export interface RuleSuggest {
  /** The other rule's id ("rewards"). */
  rule: string;
  /** The value to set if the player says yes ("on", "x1.5", "x3"). */
  value: string;
}

/** One Tweak. Two values, the original game ("off") and the changed one ("on"), plus any further choices. */
export interface HouseRule {
  /** Folder-safe word; the player keeps the setting as "house.<id>". */
  id: string;
  /** The setting's name ("Random encounters"). */
  label: string;
  /** The words for the original game ("Normal") and for the change ("Off", "Fast"). */
  normal: string;
  changed: string;
  /** One line on what the change does, shown while the row has the focus. Mechanics only. */
  hint: string;
  /**
   * Offered when the player picks the changed value ("on") from the Tweaks page. Absent: picking
   * it asks nothing. A saved setting and the address never ask.
   */
  suggest?: RuleSuggest;
  /** What is changed in the ROM while the rule is on ("on"). */
  patch: RomPatch;
  /**
   * Optional: the patch for this ROM as loaded (same id; another home for the same change), or
   * null when none fits. Without it, `patch` is used.
   */
  patchFor?(rom: Uint8Array): RomPatch | null;
  /**
   * Choices after "off" (the original) and "on" (the change). The setting then holds "off",
   * "on", or one of these values, and at most one of the rule's patches is on. Absent: the
   * rule is two-valued.
   */
  more?: {
    /** Stored in "house.<id>". Not "off" or "on". */
    value: string;
    /** The words for this choice on the Tweaks page. */
    label: string;
    patch: RomPatch;
    /** As `patchFor`: another home for this choice, or null when none fits. */
    patchFor?(rom: Uint8Array): RomPatch | null;
    /** As `HouseRule.suggest`, for this choice. */
    suggest?: RuleSuggest;
  }[];
}

/** Where a game module's watchers put what they notice (the companion kit's feed is one). */
export interface WatchFeed {
  push(kind: string, fields: Record<string, string>, data?: ArrayLike<number>): void;
  /**
   * True when what is pushed now will be held, not sent with this frame's report: for a moment
   * after a game starts from the title screen, while it is not yet known which playthrough it is
   * (the companion kit's `CompanionFeed.holding`). A watcher that reports a state (a screen) rather
   * than a happening may leave it out meanwhile. Absent: never held.
   */
  readonly holding?: boolean;
  /** The playthrough tag in force: what a state saved now carries. Absent: not known. */
  readonly tag?: string;
  /**
   * Gives play from here on another playthrough tag (letters, digits, "-" and "_", 64 at most), so that every
   * state saved and every moment rewound to later names the run it came from. A watcher that wants this
   * calls it in `afterFrame`: a loaded state brings its own tag after `reset`, and would undo it there.
   * On the title screen it is the game that starts next which gets the tag. Absent: not offered.
   */
  adopt?(tag: string): void;
}

/** A game module's watchers on one machine. */
export interface GameWatch {
  /** Call once after every frame the game ran in earnest (not while rewinding or skipping). */
  afterFrame(): void;
  /** A saved state was loaded or time was rewound: forget anything half-noticed. */
  reset(): void;
}

/**
 * What a game module's wide view gives the player. Before each frame the player says how big
 * a picture it would like; `beforeFrame` decides, from what the game is doing, how much of that
 * can be filled with something true, and sets the renderer's margins (render.ts) to match.
 */
export interface WideViewRules {
  /** The picture size wanted, in game pixels. */
  viewWidth: number;
  viewHeight: number;
  /** Status panels at the edges of a bigger picture (true), or left where the console has them. */
  panelsAtEdges: boolean;
  /** True for rules that can move status panels to the edges; the player then offers the "Status bars" setting. */
  movesPanels?: boolean;
  /**
   * Only for rules that can move one status panel to the right edge of a bigger picture: the
   * player then offers "Status panel: Where the game puts it / At the right edge" (where the game
   * puts it by default) and sets this before each frame.
   */
  panelAtRight?: boolean;
  /**
   * With `panelAtRight`: true when the rules' own default is the right edge (the player's setting
   * then starts at "on"). Absent: the setting starts where the game puts the panel.
   */
  panelAtRightByDefault?: boolean;
  /** While true the picture is the console's own, whatever the scene (to take a plain picture of the screen). */
  forceConsole: boolean;
  /** A word for what the last frame was taken to be, for the log. */
  scene: string;
  /** Call before each frame is run. Returns true when the renderer's pixel buffer was replaced. */
  beforeFrame(): boolean;
  /**
   * Only for rules that keep parts of the world hidden until the player has been shown them:
   * true shows everything of the current place anyway. The player then offers "Unexplored
   * areas: Shown / Hidden" (Shown by default for every game: the fog of war is only ever an option).
   */
  showUnexplored?: boolean;
  /**
   * With `showUnexplored`: false only for rules that must start Hidden. Absent or true: the
   * player's setting starts at "on" = Shown.
   */
  unexploredShownByDefault?: boolean;
  /**
   * A picture aid the player offers on the Tweaks page (off by default, kept as `house.<id>`).
   * It is not a change to the game: the player draws it on its own layer, never into the game's pixels.
   */
  aid?: { id: string; label: string; normal: string; changed: string; hint: string };
  /** Set by the player before each frame, from the Tweaks choice. Absent or false: the aid is not drawn. */
  aidOn?: boolean;
  /**
   * Targets for `aid`, in game pixels relative to the top-left of the picture now shown.
   * They may lie outside it. Called only while the aid is on.
   */
  pointer?(): { x: number; y: number; kind: "exit" | "key" }[];
  /**
   * Only for rules that remember something that belongs to one moment of play (which parts of
   * each map have been shown so far): `stateSave` gives it as text, with nothing of the game's
   * content in it, when the player saves a state (a slot or an autosave), and the player keeps
   * the text in the state. `stateLoad` is called right after a state is put into the machine,
   * with that state's text (null: a state without one).
   */
  stateSave?(): string;
  stateLoad?(text: string | null): void;
  /**
   * Only for rules that keep something beside the cartridge's own save memory (for example a
   * record for each of the game's own save slots): as `dirty`, `save` and `load` below, but one
   * text for the cartridge, not one per playthrough. The player loads it into every new machine
   * (power-on, power cycle) and writes it when `cartridgeDirty` is true.
   */
  cartridgeDirty?: boolean;
  cartridgeSave?(): string;
  cartridgeLoad?(text: string | null): void;
  /**
   * Only for rules that remember something for each playthrough (which parts of each map have
   * been shown): `dirty` is true when there is something new to keep, `save` gives it as text
   * with nothing of the game's content in it, and `load` takes it back (null: a playthrough
   * with nothing remembered). The player keeps the text beside the playthrough's saves.
   */
  dirty?: boolean;
  save?(): string;
  load?(text: string | null): void;
}

function noIdentity(rom: Uint8Array): GameIdentity {
  return {
    support: "not-this-game",
    version: null,
    message: "A cartridge no game module recognises. It plays with the plain player.",
    size: rom.length,
    crc32: "",
    sha1: "",
    checksumValid: false,
  };
}

/** The module used for a cartridge no game module recognises: the plain player. */
export const NO_GAME: GameModule = { id: "unknown", title: "Genesis", identify: noIdentity };

/**
 * Finds a run of bytes in the ROM (a routine is found by its first instructions, so that
 * another version of a game either matches or is left alone). Returns its address, or -1.
 * `step` 2 looks at even addresses only, where code always starts.
 */
export function findBytes(rom: Uint8Array, bytes: ArrayLike<number>, from = 0, limit = rom.length, step = 1): number {
  const last = Math.min(limit, rom.length) - bytes.length;
  outer: for (let at = from; at <= last; at += step) {
    for (let i = 0; i < bytes.length; i++) if (rom[at + i] !== bytes[i]) continue outer;
    return at;
  }
  return -1;
}
