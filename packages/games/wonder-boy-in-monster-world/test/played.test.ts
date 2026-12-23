// Wonder Boy in Monster World's start played by buttons from power-on on both builds: the old
// woman's gifts, the snake on the cliff with the Tweaks off and on, and the first pair of boots
// bought and put on. Before the shop the gold for them and full hearts are written into memory, to save the
// time of earning them. Skipped without the local game files.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide } from "../../../wideview/render.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { shionAt, watch } from "../artmap.ts";
import { movedBy, westernRam } from "../builds.ts";
import { wbLogic } from "../companion/pagepanels.ts";
import type { WbPanelViews } from "../companion/pagepanels.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { game } from "../module.ts";
import { RAM, romName } from "../status.ts";
import { BOTH, missingRom } from "./roms.ts";

type Snapshot = ReturnType<Genesis["snapshot"]>;

for (const [version, file] of BOTH)
  test(`${version}: from power-on to the first boots, and each Tweak off and on`, { skip: missingRom(version, file) }, () => {
    const rom = file!;
    const machine = () => new Genesis(rom, { sound: false, cartridge: readCartridge(rom, game.cartridge) });
    const ram = (m: Genesis) => westernRam(rom, m.ram);
    const hold = (m: Genesis, frames: number, buttons = "") => {
      m.setButtons(0, buttons ? buttonMask(buttons) : 0);
      for (let i = 0; i < frames; i++) m.runFrame();
      m.setButtons(0, 0);
    };
    const x = (m: Genesis) => shionAt(ram(m))[0];
    /** Walks to within a pixel of `to`; Shion slides on about seven. */
    const walk = (m: Genesis, to: number) => {
      for (let i = 0; i < 900 && Math.abs(x(m) - to) > 1; i++) hold(m, 1, x(m) < to ? "Right" : "Left");
      hold(m, 20);
    };
    /** Out by the door (x 134, come to from the right) and into the first outdoor area. */
    const leaveHouse = (m: Genesis) => {
      walk(m, 180);
      walk(m, 134);
      hold(m, 3, "Down");
      hold(m, 90);
      assert.ok(!inside(m), "out of the house");
      for (let i = 0; i < 400 && ram(m)[RAM.area] !== 1; i++) hold(m, 1, "Right");
      assert.equal(ram(m)[RAM.area], 1);
    };
    const talking = (m: Genesis) => (ram(m)[RAM.place] & 8) !== 0;
    const inside = (m: Genesis) => (ram(m)[RAM.place] & 16) !== 0;
    const next = (m: Genesis) => (hold(m, 3, "A"), hold(m, 67));

    const m = machine();
    const logic = wbLogic({ rom, kept: {}, keep() {} });
    const view = () => logic.observe(m.ram) as WbPanelViews;
    hold(m, 600);
    assert.equal(view().on, false, "the title is no game");
    hold(m, 40, "Start");
    hold(m, 260);
    hold(m, 40, "Start");
    hold(m, 1060);
    for (let i = 0; i < 20; i++) hold(m, 6, "A"), hold(m, 74);
    hold(m, 400);

    let v = view();
    assert.deepEqual([v.on, v.area, v.room, v.health, v.gold, v.slots[3].worn], [true, 0, 0, 12, 0, romName(rom, 0x1e)]);
    assert.ok(inside(m), "in Shion's house");
    const house = m.snapshot();
    // Out by the door and along to the old woman's stump.
    leaveHouse(m);
    walk(m, 362);
    hold(m, 3, "Up");
    hold(m, 120);
    assert.ok(inside(m), "in the stump");
    walk(m, 334);

    // Faster boots, from the next room on: further along the first outdoor area in the same time.
    const run = (tweak?: string) => {
      const t = at(house, tweak);
      leaveHouse(t);
      hold(t, 60);
      const from = x(t);
      hold(t, 120, "Right");
      return x(t) - from;
    };
    const [slow, fast] = [run(), run("boots")];
    assert.ok(fast > slow * 1.1 && fast < slow * 1.4, `${fast} pixels, not ${slow}`);

    // Instant text: her first page is whole at once.
    const talk = m.snapshot();
    const firstPage = (tweak?: string) => {
      const t = at(talk, tweak);
      hold(t, 2, "Up");
      for (let i = 1; i < 900; i++) {
        hold(t, 1);
        if (ram(t)[RAM.message] === 0xc1) return i;
      }
      return 900;
    };
    const plainPage = firstPage();
    const quickPage = firstPage("messages");
    assert.ok(quickPage * 3 < plainPage && plainPage < 900, `${quickPage} frames, not ${plainPage}`);

    hold(m, 2, "Up");
    hold(m, 30);
    assert.ok(talking(m));
    for (let i = 0; i < 40 && talking(m); i++) next(m);
    v = view();
    assert.deepEqual(
      v.items.map((i) => [i.name, i.count]),
      [[romName(rom, 0x2a), 1]],
    );
    assert.deepEqual(
      v.magic.map((i) => [i.name, i.left]),
      [[romName(rom, 0x20), 3]],
    );

    // Up the cliff by the leaf.
    walk(m, 362);
    hold(m, 3, "Down");
    hold(m, 90);
    // The leaf goes up and down by itself: the jump is tried at a few moments.
    const below = m.snapshot();
    for (let wait = 0; wait < 160 && shionAt(ram(m))[1] !== 48; wait += 10) {
      m.restore(below);
      hold(m, wait);
      hold(m, 25, "Right");
      hold(m, 6, "Right+C");
      hold(m, 6, "Right");
      hold(m, 60);
      hold(m, 16, "Right+C");
      hold(m, 20, "Right");
      hold(m, 40);
    }
    assert.equal(shionAt(ram(m))[1], 48, "on top of the cliff");
    const cliff = m.snapshot();
    // The Map gets the room's picture, and the theme letters for every name written in ASCII: the
    // Japanese font has no small ones, so its capitals are sent for them.
    const sent = new Map<string, Record<string, string>>();
    const seer = new Genesis(rom, { sound: false, render: drawWide, cartridge: readCartridge(rom, game.cartridge) });
    seer.restore(cliff);
    const feed = watch(seer, { push: (kind, fields) => void sent.set(kind, fields) });
    for (let i = 0; i < 200; i++) seer.runFrame(), feed.afterFrame();
    const picture = sent.get("art_map");
    assert.deepEqual([picture?.areaKey, picture?.width, picture?.height], ["wb:1-0", "1024", "192"]);
    const glyphs = base64ToBytes(sent.get("game_style")!.glyphs)!;
    const letter = (c: string) => glyphs.subarray((c.charCodeAt(0) - 1) * 8, c.charCodeAt(0) * 8).join();
    for (const c of "abcdefghijklmnopqrstuvwxyz") {
      assert.match(letter(c), /[1-9]/, c);
      assert.equal(letter(c) === letter(c.toUpperCase()), version === "Japan", c);
    }

    /** A machine of its own at a moment, with one Tweak's choice on. */
    function at(moment: Snapshot, tweak?: string, choice = 0): Genesis {
      const t = machine();
      const rule = HOUSE_RULES.find((r) => r.id === tweak);
      const pick = choice ? rule?.more?.[choice - 1] : rule;
      if (tweak) assert.equal(t.applyPatch(pick!.patchFor!(rom)!), "done");
      t.restore(moment);
      return t;
    }
    // Walking into the snake: a quarter of a heart, or none.
    const hit = (tweak?: string) => {
      const t = at(cliff, tweak);
      hold(t, 20);
      hold(t, 60, "Right");
      hold(t, 60);
      return [ram(t)[RAM.health] * 256 + ram(t)[RAM.health + 1], x(t)];
    };
    const [hurt, back] = hit();
    assert.equal(hurt, 0x02c0);
    assert.deepEqual(hit("hearts"), [0x0300, back], "knocked back all the same");
    // Beating it: its coin, and the coin two and four times over.
    const coin = (tweak?: string, choice?: number) => {
      const t = at(cliff, tweak, choice);
      hold(t, 70, "");
      hold(t, 30, "Right");
      for (let i = 0; i < 3; i++) hold(t, 2, "B"), hold(t, 12);
      hold(t, 18);
      hold(t, 40, "Right");
      hold(t, 30);
      return ram(t)[RAM.gold + 3];
    };
    const coins = [coin(), coin("gold", 0), coin("gold", 1)];
    assert.ok(coins[0] >= 1 && coins[0] <= 4 && coins[1] % 2 === 0 && coins[1] > 0 && coins[2] % 4 === 0 && coins[2] > 0, `${coins}`);
    // To the shop, with 38 gold and full hearts written in for the check.
    const by = movedBy(rom);
    m.ram[RAM.gold + by + 3] = 38;
    const safe = (frames: number, buttons = "") => {
      for (let i = 0; i < frames; i++) {
        m.ram.set([3, 0], RAM.health);
        hold(m, 1, buttons);
      }
    };
    for (let i = 0; i < 14 && x(m) < 625; i++) safe(16, "Right+C"), safe(24, "Right");
    safe(40);
    walk(m, 730);
    hold(m, 60);
    walk(m, 644);
    hold(m, 3, "Up");
    hold(m, 110);
    assert.ok(inside(m), "in the boots shop");
    walk(m, 670);
    hold(m, 3, "Up");
    hold(m, 40);
    for (let i = 0; i < 12 && !view().shop.offer; i++) next(m);
    const boots = romName(rom, 0x1d);
    let offer = view().shop.offer;
    assert.deepEqual([offer?.name, offer?.price, offer?.afford], [boots, 30, true]);
    for (let i = 0; i < 8 && view().gold === 38; i++) next(m);
    assert.equal(view().gold, 8);
    assert.deepEqual(view().slots[3].owned, [boots, romName(rom, 0x1e)]);
    for (let i = 0; i < 12 && talking(m); i++) next(m);

    // Put them on in the Start menu; the panel follows the game's pointer.
    hold(m, 3, "Start");
    hold(m, 60);
    assert.deepEqual(view().guide!.menu, { tab: 0 });
    hold(m, 3, "Down");
    hold(m, 20);
    hold(m, 3, "Right");
    hold(m, 20);
    assert.deepEqual(view().guide!.menu, { tab: 3 });
    hold(m, 3, "A");
    hold(m, 40);
    assert.deepEqual(view().guide!.menu, { tab: 3, choice: 0 });
    hold(m, 3, "A");
    hold(m, 40);
    assert.equal(view().slots[3].worn, boots);
    offer = view().shop.offer;
    assert.equal(offer, null);
  });
