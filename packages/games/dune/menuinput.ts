// Dune's taps on the game picture (GameModule.menuInput): the player's option on its Controls
// page, off by default as on the console, but on by default where the main pointer is a touch
// screen (onWithTouch): it acts only on taps on the picture, so play with the pad is unchanged. A
// click or tap on the battlefield is handed to
// tapselect.ts, which places the game's cursor there and presses A between two frames; one on the
// radar box moves the view (jump.ts). In a building's menu (build.ts) and on the screens before the
// battlefield (frontend.ts) a tap becomes pad presses only. The player
// gives the tap in pixels of the picture shown; `picture` says where the console's own picture is
// in it, so a tap in the wide view's margin is a place left of, right of, above or below it. Pure.
//
// Unlike other games' menu input this one writes the game's memory (the cursor, and the camera for a
// tap in the margin or on the radar box).

import type { Genesis } from "../../machine/src/genesis.ts";
import type { MenuInput, MenuInputSession, MenuPicture } from "../../machine/src/game.ts";
import { TapSelector, radarPlace, tapRefusal } from "./tapselect.ts";
import { CameraJumper } from "./jump.ts";
import { FrontChooser } from "./frontend.ts";
import { ITEM_EMPTY, MENU_ITEMS, MenuChooser, menuOpen, menuPlaceAt, readBuildMenu, readCatalogue } from "./build.ts";
import type { Catalogue } from "./build.ts";
import { wideRenderer } from "../../wideview/render.ts";
import { DuneWideView, picturesKnown, playLayout } from "./wideview.ts";
import { WAIT_FIRST } from "./jump.ts";

/** The session the player talks to: taps in, presses out. */
export class DuneTapSession implements MenuInputSession {
  readonly selector = new TapSelector();
  readonly chooser = new MenuChooser();
  readonly jumper = new CameraJumper();
  readonly front = new FrontChooser();
  private notes: string[] = [];
  private catalogue: Catalogue | null | undefined;

  tap(machine: Genesis, x: number, y: number, picture: MenuPicture | null): boolean {
    // In the console's own picture's pixels (a tap in the wide view's margin is outside 0-319 / 0-223).
    const px = x - (picture?.left ?? 0),
      py = y - (picture?.top ?? 0);
    if (!playLayout(machine)) {
      // A building's menu fills the screen: a tap on one of its places chooses that item with the pad.
      if (menuOpen(machine.ram)) return this.menuTap(machine, px, py);
      // The title, the houses and the mentat: a tap on an entry chooses it with the pad.
      const front = this.front.tap(machine, px, py);
      if (front === false) this.notes.push(this.front.note);
      if (front !== null) return front;
    }
    const r = wideRenderer(machine);
    const side = picture && r?.mapDrawn && r.map instanceof DuneWideView ? r.map.side : null;
    const radar = radarPlace(machine.ram, px - (side?.dx ?? 0), py - (side?.radar ?? 0));
    if (radar && !tapRefusal(machine)) {
      // The radar box: the view moves there (the jump of jump.ts), nothing is selected.
      this.selector.cancel();
      this.jumper.ask(radar.x, radar.y);
      return true;
    }
    const taken = this.selector.tap(machine, px, py, side);
    if (!taken && this.selector.note) this.notes.push(this.selector.note);
    return taken;
  }

  private menuTap(machine: Genesis, x: number, y: number): boolean {
    const place = menuPlaceAt(x, y);
    const code = place < 0 ? ITEM_EMPTY : machine.ram[MENU_ITEMS + place];
    if (code === ITEM_EMPTY) {
      this.notes.push("Tap one of the menu's pictures or words.");
      return false;
    }
    if (this.catalogue === undefined) this.catalogue = readCatalogue(machine.rom);
    const item = readBuildMenu(machine.ram, this.catalogue).items.find((i) => i.place === place);
    this.selector.cancel();
    this.chooser.choose(place, code, item?.name ?? "that");
    return true;
  }

  key(_machine: Genesis, _n: number): boolean {
    return false;
  }

  pad(machine: Genesis, held: { buttons: number; any: boolean }, _picture: MenuPicture | null): number {
    if (this.front.busy) {
      const buttons = this.front.pad(machine, held);
      if (!this.front.busy && buttons === 0 && this.front.note) this.notes.push(this.front.note);
      return buttons;
    }
    if (this.chooser.busy) {
      const buttons = this.chooser.pad(machine.ram, held);
      if (!this.chooser.busy && buttons === 0 && this.chooser.note) this.notes.push(this.chooser.note);
      return buttons;
    }
    if (this.jumper.waiting) {
      this.jumper.between(machine);
      if (!this.jumper.waiting && this.jumper.note) this.notes.push(this.jumper.note);
      return 0;
    }
    if (!this.selector.waiting) return 0;
    const buttons = this.selector.pad(machine);
    if (!this.selector.waiting && buttons === 0 && this.selector.note) this.notes.push(this.selector.note);
    return buttons;
  }

  cancel(): void {
    this.selector.cancel();
    this.chooser.cancel();
    this.jumper.cancel();
    this.front.cancel();
  }

  takeNotes(): string[] {
    const out = this.notes;
    this.notes = [];
    return out;
  }
}

export const menuInput: MenuInput = {
  label: "Tap to select and command",
  hint: "On: a click or tap on the picture works as the game's cursor and buttons there. Tap your unit to select it, then tap ground to move it there or an enemy to attack it; tap your building to open its menu, then a picture in the menu to build it; with a building ready, tap where it goes. Tap the radar box to move the view. On the title, the houses, the mentat's questions and the options, tap what you want. Off: as on the console. On by default on a touch screen.",
  onWithTouch: true,
  controls:
    "Tap to select and command (Controls page; on by default on a touch screen, off elsewhere): a click or tap on the battlefield puts the cursor there and presses A. Tap one of your units to select it, then ground to send it there or an enemy to attack; tap your building for its menu, and a picture or word in the menu to choose it; with a finished building waiting, tap where its top left goes. A tap on the radar box or in the wide view's margin moves the view there. On the title, the houses, the mentat's talk and questions, the options and ARE YOU SURE?, a tap chooses what it is on (the mentat's talk: anywhere, to go on).",
  open(rom: Uint8Array): MenuInputSession | null {
    // Only on the cartridge whose pictures and wait loop are known (jump.ts checks the loop's bytes too).
    if (!picturesKnown(rom) || rom.length <= WAIT_FIRST) return null;
    return new DuneTapSession();
  },
};
