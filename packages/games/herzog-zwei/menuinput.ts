// Herzog Zwei's taps on the game picture (GameModule.menuInput): "Fly here". A click or tap on the
// battlefield flies the player's jet there by the pad (touch.ts Pilot): it takes off if it stands
// as a robot, steers toward the place and lets go once there; any press of the player's own stops
// it. The player's option on its Controls page, off by default as on the console, but on by
// default on a touch screen (onWithTouch): it acts only on taps on the picture, so play with the
// pad is unchanged. Buttons only: it never writes the game's memory. Pure.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { MenuInput, MenuInputSession, MenuPicture } from "../../machine/src/game.ts";
import { u16 } from "../shared/bytes.ts";
import { CAMERA, inBattle } from "./panels.ts";
import { Pilot, mech } from "./touch.ts";
import { STRIP_LINES } from "./wideview.ts";

export class HzTapSession implements MenuInputSession {
  readonly pilot = new Pilot();
  private notes: string[] = [];
  private shownNote = "";

  tap(machine: Genesis, x: number, y: number, picture: MenuPicture | null): boolean {
    const ram = machine.ram;
    if (!inBattle(ram)) return false;
    const me = mech(ram);
    if (me.menu || me.destroyed) {
      this.notes.push(me.menu ? "Close the order menu (C) first." : "Your mech is down.");
      return false;
    }
    const left = picture?.left ?? 0,
      top = picture?.top ?? 0;
    const px = x - left,
      py = y - top;
    // The status strip at the console's own size: not the battlefield. (In the wide view the strip goes to the corners.)
    if (left === 0 && top === 0 && py < STRIP_LINES) return false;
    // The picture's top-left is the camera less the strip (wideview.ts).
    this.pilot.ask("fly", u16(ram, CAMERA) + px, u16(ram, CAMERA + 2) - STRIP_LINES + py);
    this.shownNote = "";
    return true;
  }

  key(_machine: Genesis, _n: number): boolean {
    return false;
  }

  pad(machine: Genesis, held: { buttons: number; any: boolean }, _picture: MenuPicture | null): number {
    if (!this.pilot.busy) return 0;
    const buttons = this.pilot.pad(machine.ram, held);
    if (!this.pilot.busy && this.pilot.note && this.pilot.note !== this.shownNote) {
      this.shownNote = this.pilot.note;
      this.notes.push(this.pilot.note);
    }
    return buttons;
  }

  cancel(): void {
    this.pilot.cancel();
  }

  takeNotes(): string[] {
    const out = this.notes;
    this.notes = [];
    return out;
  }
}

export const menuInput: MenuInput = {
  label: "Tap to fly here",
  hint: "On: a click or tap on the battlefield flies your jet there by the pad (it takes off first if it stands); any pad press takes over. Off: as on the console. On by default on a touch screen.",
  onWithTouch: true,
  controls:
    "Tap to fly here (Controls page; on by default on a touch screen, off elsewhere): a click or tap on the battlefield flies your jet there with the game's own steering, taking off first if your mech stands as a robot, and lets go once there. Any press on the pad takes over at once. The Map panel does the same for a tap on the whole battlefield, and can lift or drop a unit where you tap; the Buy panel orders units through the game's own menu.",
  open(_rom: Uint8Array): MenuInputSession | null {
    return new HzTapSession();
  },
};
