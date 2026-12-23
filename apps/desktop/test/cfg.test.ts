import assert from "node:assert/strict";
import fs, { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { values, CONSOLE_CHOICES, SCALING, VOLUME } from "../../../packages/player/choices.ts";
import { AUTOSAVE_CHOICES, AUTOSAVE_DEFAULT } from "../../../packages/player/autosave.ts";
import { EFFECT_DEFAULT, EFFECTS, FILTER_DEFAULT, FILTERS } from "../../../packages/player/filters.ts";
import { REWIND_CHOICES, REWIND_DEFAULT } from "../../../packages/player/rewind.ts";
import { CFG_NAME, DEFAULTS, defaultCfg, folderPath, parseCfg, portableDir, setCfgLine } from "../cfg.ts";
import { copyFolder, openPortable, PageStore, tryOpenPortable } from "../portable.ts";
import { FileStore } from "../files.ts";

const scratch = () => mkdtempSync(join(tmpdir(), "megadrive-cfg-test-"));

test("a source marked incomplete directs the player back to the original folder", () => {
  const base = scratch();
  const p = openPortable(base);
  mkdirSync(join(p.dirs.saves, ".mdcompanion-copying"));
  const to = scratch();
  assert.throws(() => new PageStore(p).changeFolder("saves", to), /current folder.*\.mdcompanion-copying.*original folder/i);
  assert.deepEqual(readdirSync(to), []);
  assert.equal(openPortable(base).dirs.saves, p.dirs.saves);
});

test("a retry after a partial folder copy cannot adopt stale saves, even after restart", (t) => {
  const base = scratch();
  const p = openPortable(base);
  const partial = scratch();
  const original = join(p.dirs.saves, "one.txt");
  writeFileSync(original, "old");
  writeFileSync(join(p.dirs.saves, "two.txt"), "second");
  const copy = t.mock.method(fs, "cpSync", () => {
    fs.copyFileSync(original, join(partial, "one.txt"));
    throw new Error("disk full");
  });
  syncBuiltinESMExports();
  try {
    assert.throws(() => new PageStore(p).changeFolder("saves", partial), /disk full/);
  } finally {
    copy.mock.restore();
    syncBuiltinESMExports();
  }
  writeFileSync(original, "latest");
  const reopened = openPortable(base);
  assert.equal(reopened.dirs.saves, p.dirs.saves);
  const store = new PageStore(reopened);
  assert.throws(() => store.changeFolder("saves", partial), /incomplete/i);
  assert.equal(openPortable(base).dirs.saves, p.dirs.saves);
  assert.equal(readFileSync(join(partial, "one.txt"), "utf8"), "old");
  const fresh = scratch();
  assert.ok(store.changeFolder("saves", fresh)?.copied);
  assert.equal(openPortable(base).dirs.saves, fresh);
  assert.equal(readFileSync(join(fresh, "one.txt"), "utf8"), "latest");
  assert.equal(readFileSync(join(fresh, "two.txt"), "utf8"), "second");
  assert.equal(readFileSync(original, "utf8"), "latest");
  assert.equal(store.changeFolder("saves", p.dirs.saves)?.copied, false);
  assert.equal(store.changeFolder("saves", fresh)?.copied, false);
});

test("switching folders leaves damaged settings behind and keeps the new settings after restart", () => {
  const base = scratch();
  const p = openPortable(base);
  const broken = join(p.dirs.settings, "settings.json");
  writeFileSync(broken, "{damaged");
  writeFileSync(join(p.dirs.settings, "window.json"), "{}");
  const store = new PageStore(p);
  store.set("zoom", "2");
  const to = scratch();
  assert.ok(store.changeFolder("settings", to)?.copied);
  assert.equal(readFileSync(broken, "utf8"), "{damaged");
  assert.equal(readFileSync(join(to, "window.json"), "utf8"), "{}");
  const reopened = openPortable(base);
  assert.equal(reopened.dirs.settings, to);
  assert.equal(new PageStore(reopened).all().zoom, "2");
});

test("switching Saves keeps healthy files and leaves unreadable play time in the original folder", () => {
  const base = scratch();
  const p = openPortable(base);
  const broken = join(p.dirs.saves, "records.json");
  writeFileSync(broken, "{damaged");
  writeFileSync(join(p.dirs.saves, "other.txt"), "keep");
  const store = new PageStore(p);
  store.set("psc.timePlayed", "42");
  const to = scratch();
  assert.ok(store.changeFolder("saves", to)?.copied);
  assert.equal(readFileSync(broken, "utf8"), "{damaged");
  assert.equal(readFileSync(join(to, "other.txt"), "utf8"), "keep");
  assert.equal(new PageStore(openPortable(base)).all()["psc.timePlayed"], "42");
});

test("changing an unrelated folder keeps the in-memory setting until Settings can move", () => {
  const base = scratch();
  const p = openPortable(base);
  writeFileSync(join(p.dirs.settings, "settings.json"), "{damaged");
  const store = new PageStore(p);
  store.set("zoom", "3");
  assert.ok(store.changeFolder("roms", scratch()));
  assert.equal(store.all().zoom, "3");
  assert.ok(store.changeFolder("settings", scratch()));
  assert.equal(new PageStore(openPortable(base)).all().zoom, "3");
});

test("a failed write cancels the folder change before copying or updating the cfg", () => {
  const base = scratch();
  const p = openPortable(base);
  const to = scratch();
  let warnings = 0;
  const store = new PageStore(p, () => warnings++);
  store.set("zoom", "4");
  mkdirSync(join(p.dirs.settings, "settings.json.partial"));
  assert.equal(store.changeFolder("saves", to), null);
  assert.equal(warnings, 1);
  assert.deepEqual(readdirSync(to), []);
  assert.equal(openPortable(base).dirs.saves, p.dirs.saves);
  assert.equal(store.all().zoom, "4");
});

test("protected settings do not trap the player in a damaged folder", () => {
  const p = openPortable(scratch());
  const broken = join(p.dirs.settings, "settings.json");
  writeFileSync(broken, "{damaged");
  const store = new PageStore(p);
  store.set("zoom", "2");
  assert.ok(store.flush({ changingFolder: true }));
  const next = openPortable(scratch());
  store.moveTo(next);
  assert.equal(readFileSync(broken, "utf8"), "{damaged");
  assert.equal(new PageStore(next).all().zoom, "2");
  next.dirs.settings = join(scratch(), "missing");
  assert.equal(store.flush({ changingFolder: true }), false);
});

test("switching to populated folders preserves their settings and play time", () => {
  const a = new PageStore(openPortable(scratch()));
  a.set("zoom", "old");
  a.set("psc.timePlayed", "old");
  a.flush();
  const p = openPortable(scratch());
  const b = new PageStore(p);
  b.set("zoom", "new");
  b.set("psc.timePlayed", "new");
  b.flush();
  a.moveTo(p);
  assert.deepEqual(new PageStore(p).all(), { zoom: "new", "psc.timePlayed": "new" });
});

test("failed settings writes warn once and flush the latest settings when the folder returns", () => {
  const p = openPortable(scratch());
  const original = p.dirs.settings;
  let warnings = 0;
  const store = new PageStore(p, () => warnings++);
  p.dirs.settings = join(scratch(), "missing");
  store.set("zoom", "1");
  assert.equal(store.flush(), false);
  store.set("zoom", "2");
  assert.equal(store.flush(), false);
  assert.equal(warnings, 1);
  p.dirs.settings = original;
  assert.ok(store.flush());
  assert.equal(new PageStore(p).all().zoom, "2");
});

test("unreadable files are protected even if the player changes another setting", () => {
  const p = openPortable(scratch());
  const records = join(p.dirs.saves, "records.json");
  writeFileSync(records, "{broken");
  const store = new PageStore(p);
  assert.equal(store.fresh, false);
  store.set("zoom", "3");
  assert.equal(store.flush(), false);
  assert.equal(readFileSync(records, "utf8"), "{broken");
  assert.equal(new PageStore(p).all().zoom, "3");
  const disk = new FileStore(p.dirs.saves);
  assert.equal(disk.get("save/game/state1.bin"), null);
  mkdirSync(join(p.dirs.saves, "save/game/state1.bin"), { recursive: true });
  assert.throws(() => disk.get("save/game/state1.bin"), /Not a save file/);
});

test("the written cfg reads back as the defaults, with nothing skipped", () => {
  const cfg = parseCfg(defaultCfg());
  assert.deepEqual(cfg.folders, { roms: "ROMs", saves: "Saves", settings: "Settings" });
  assert.deepEqual(cfg.bad, []);
  assert.equal(cfg.defaults["sfp.volume"], "0.5");
});

test("each default's values and first value are the player's own", () => {
  const player: Record<string, [string[], string]> = {
    volume: [values(VOLUME), "0.5"],
    scaling: [values(SCALING), "fit"],
    filter: [values(FILTERS), FILTER_DEFAULT],
    effect: [values(EFFECTS), EFFECT_DEFAULT],
    console: [values(CONSOLE_CHOICES), "auto"],
    rewind: [values(REWIND_CHOICES), REWIND_DEFAULT],
    autosave: [values(AUTOSAVE_CHOICES), AUTOSAVE_DEFAULT],
    exitsave: [["off", "on"], "off"],
    exitload: [["off", "on"], "off"],
  };
  for (const d of DEFAULTS) {
    assert.deepEqual([...d.choices].sort(), [...player[d.key][0]].sort(), d.key);
    assert.equal(d.value, player[d.key][1], d.key);
  }
});

test("a bad line is skipped and named; unknown sections are kept quietly", () => {
  const cfg = parseCfg("[folders]\nroms = Games\nnonsense\n[defaults]\nvolume = 11\nscaling = whole\n[mine]\nx = 1\n");
  assert.equal(cfg.folders.roms, "Games");
  assert.equal(cfg.defaults["sfp.scaling"], "whole");
  assert.equal(cfg.defaults["sfp.volume"], undefined);
  assert.deepEqual(cfg.bad, ["line 3: nonsense", "line 5: volume = 11"]);
});

test("one line changes; notes, order, CRLF-free text and unknown lines stay", () => {
  const text = "# mine\n[folders]\n# a note\nroms = ROMs\nsaves = Saves\nodd thing\n\n[defaults]\nvolume = 1\n[mine]\nx = 1\n";
  assert.equal(setCfgLine(text, "folders", "saves", "/elsewhere"), text.replace("saves = Saves", "saves = /elsewhere"));
  // A missing key goes after the section's last line; a missing section at the end.
  assert.equal(setCfgLine(text, "folders", "settings", "S"), text.replace("saves = Saves\n", "saves = Saves\nsettings = S\n"));
  assert.equal(setCfgLine("[folders]\n", "defaults", "volume", "0"), "[folders]\n\n[defaults]\nvolume = 0\n");
});

test("a folder is relative to the cfg's folder, or absolute", () => {
  const base = resolve("/games/md");
  assert.equal(folderPath(base, "Saves"), join(base, "Saves"));
  assert.equal(folderPath(base, "../Shared ROMs"), resolve(base, "..", "Shared ROMs"));
  const abs = resolve("/elsewhere/ROMs");
  assert.equal(folderPath(base, abs), abs);
});

test("the start folder is the one-file starter's or the AppImage's, never the unpacked copy", () => {
  const exe = resolve("/tmp/unpacked/MDCompanion.exe");
  assert.equal(portableDir({ PORTABLE_EXECUTABLE_DIR: resolve("/games") }, exe), resolve("/games"));
  assert.equal(portableDir({ APPIMAGE: resolve("/home/deck/MD/MDCompanion.AppImage") }, exe), resolve("/home/deck/MD"));
  assert.equal(portableDir({}, exe), resolve("/tmp/unpacked"));
  // The Windows folder build: the program in App, the portable folder the one that holds App.
  assert.equal(portableDir({}, resolve("/games/MD Companion/App/MDCompanion.exe")), resolve("/games/MD Companion"));
});

test("the first start writes the cfg and makes the three folders", () => {
  const base = scratch();
  const p = openPortable(base);
  assert.deepEqual(readdirSync(base).sort(), ["ROMs", "Saves", "Settings", CFG_NAME].sort());
  assert.equal(p.dirs.saves, join(base, "Saves"));
});

test("a folder's files are copied only into an empty one", () => {
  const from = scratch();
  writeFileSync(join(from, "a.srm"), "a");
  const to = scratch();
  assert.equal(copyFolder(from, to), true);
  assert.equal(readFileSync(join(to, "a.srm"), "utf8"), "a");
  writeFileSync(join(from, "b.srm"), "b");
  assert.equal(copyFolder(from, to), false);
  assert.ok(!existsSync(join(to, "b.srm")));
});

test("the page's storage is two readable files: settings, and records in Saves", () => {
  const p = openPortable(scratch());
  const store = new PageStore(p);
  assert.equal(store.fresh, true);
  store.set("sfp.volume", "1");
  store.set("psc.timePlayed", '{"g":5}');
  store.set("gone", "x");
  store.set("gone", null);
  store.flush();
  assert.deepEqual(JSON.parse(readFileSync(join(p.dirs.settings, "settings.json"), "utf8")), { "sfp.volume": "1" });
  assert.deepEqual(JSON.parse(readFileSync(join(p.dirs.saves, "records.json"), "utf8")), { "psc.timePlayed": '{"g":5}' });
  const again = new PageStore(p);
  assert.equal(again.fresh, false);
  assert.equal(again.all()["sfp.volume"], "1");
});

test("a folder the program cannot write to is found before anything starts", () => {
  assert.ok(tryOpenPortable(scratch()));
  // A folder that cannot be made (a file is in the way).
  const file = join(scratch(), "a file");
  writeFileSync(file, "x");
  assert.equal(tryOpenPortable(join(file, "MD Companion")), null);
  // A cfg that cannot be written (read-only), though it can be read.
  const base = scratch();
  openPortable(base);
  chmodSync(join(base, CFG_NAME), 0o444);
  assert.equal(tryOpenPortable(base), null);
  chmodSync(join(base, CFG_NAME), 0o644);
});
