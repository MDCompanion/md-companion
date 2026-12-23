// From the checkout root, run with the project's Electron. No server or
// persistent browser storage. Reuse the standalone surface and real views.
const { app, BrowserWindow } = require("electron");
const { resolve, sep } = require("node:path");
const { readFileSync, mkdirSync, writeFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");
const assert = require("node:assert/strict");
const out = resolve("local", "crack-down-panels");
mkdirSync(out, { recursive: true });
app.setPath("userData", out);
app.commandLine.appendSwitch("force-device-scale-factor", "1");
app.disableHardwareAcceleration();

async function examples() {
  const { Genesis } = await import("../../../machine/src/genesis.ts");
  const { decodeState } = await import("../../../machine/src/state.ts");
  const { localPath } = await import("../../shared/localdata.ts");
  const { recallArtPicture, bytesToBase64 } = await import("../../shared/artmap.ts");
  const { watch, observer } = await import("../artmap.ts");
  const { file } = await import("../bot/play.ts");
  const rom = new Uint8Array(readFileSync(file)),
    m = new Genesis(rom, { render: false });
  const { thirdAct, clearThird } = await import("./third.ts");
  const result = [];
  function take(m, rom) {
    const events = [];
    const map = observer(rom, { set: async () => {} });
    const hook = watch(m, { push: (kind, fields, data) => events.push({ frame: m.frame, kind, fields, data }) });
    for (let i = 0; i < 72; i++) {
      m.runFrame();
      hook.afterFrame();
      map.take(i, m.ram, events.splice(0));
    }
    const v = map.views();
    assert.ok(v.gameStyle && v.status && v.key);
    result.push([v, bytesToBase64(recallArtPicture(v.key))]);
  }
  for (const name of ["crackdown_act1", "first-mark", "exit", "act-two"]) {
    m.restore(decodeState(readFileSync(localPath("states/crack-down/" + name + ".state"))));
    take(m, rom);
  }
  // The third act at its opening and once every mark is done, reached by buttons.
  // The route needs the exact frame the second act ends on, so each starts from a fresh replay.
  const opening = thirdAct();
  take(opening, opening.rom);
  const done = thirdAct();
  clearThird(done);
  take(done, done.rom);
  return result;
}
async function inspect(examples, width, theme, id) {
  const { PanelSurface } = await import("/packages/standalone/panelpage.ts");
  const { rememberArtPicture, base64ToBytes } = await import("/packages/games/shared/artmap.ts");
  const { pagePanels } = await import("/packages/games/crack-down/companion/pagepanels.ts");
  const game = "crack-down";
  localStorage.setItem("sfp." + game + ".panelStyle", theme);
  const root = document.createElement("main");
  document.body.style.margin = "0";
  document.body.replaceChildren(root);
  const surface = new PanelSurface(root, () => pagePanels, { width, height: 960, mm: 14.02 }, { nav: "row" });
  const overflow = new Set(),
    sizes = new Set(),
    buttons = new Set();
  for (const [views, data] of examples) {
    rememberArtPicture(views.key, base64ToBytes(data));
    surface.update({ game, kind: "views", title: "Crack Down", frame: 1, views });
    surface.choose(id);
    for (let i = 0; theme === "game" && i < 40 && ![...document.fonts].some((f) => f.family.startsWith(game)); i++)
      await new Promise((r) => setTimeout(r, 20));
    await document.fonts.ready;
    surface.redraw();
    const box = root.querySelector(".cdboard." + id);
    if (!box || getComputedStyle(box).fontFamily.includes(game + "-window-") !== (theme === "game"))
      throw Error("wrong font " + box?.textContent);
    for (const node of root.querySelectorAll(".pp-body, .pp-body *, .pp-nav *")) {
      if (!node.clientWidth || !node.clientHeight) continue;
      if (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1)
        overflow.add(
          [node.className || node.tagName, node.scrollWidth - node.clientWidth, node.scrollHeight - node.clientHeight].join("/"),
        );
      if (node.firstChild?.nodeType === 3) sizes.add(getComputedStyle(node).fontSize);
      if (node.tagName === "BUTTON") buttons.add(node.offsetWidth + "x" + node.offsetHeight);
    }
    const s = views.status;
    if (id === "map") {
      const ctx = box.querySelector("canvas").getContext("2d");
      const colour = (x, y, r, g, b) => {
        const d = ctx.getImageData(x, y, 1, 1).data;
        if (d[0] !== r || d[1] !== g || d[2] !== b) throw Error("marker " + [x, y, d]);
      };
      colour(s.x, s.y, 75, 242, 255);
      for (const p of s.marks)
        if (p.kind === 0) colour(p.x + 8, p.y + 8, 255, 86, 91);
        else colour(p.x + 4, p.y + 8, 255, 219, 97);
      for (const p of s.exits) colour(p.x + 1, p.y + 8, 104, 255, 173);
    } else {
      const values = [...box.querySelectorAll("b")].map((el) => el.textContent);
      if (values.join() !== [s.lives, s.credits, s.special, s.ammo, s.reserve, s.marks.filter((p) => p.kind).length].join())
        throw Error("totals");
    }
  }
  return {
    width,
    theme,
    id,
    sizes: [...sizes],
    buttons: [...buttons],
    overflow: [...overflow],
    scale: root.querySelector(".pp-surface").dataset.gsScale,
  };
}
async function check() {
  const data = await examples();
  const win = new BrowserWindow({
    width: 1280,
    height: 960,
    useContentSize: true,
    show: false,
    webPreferences: { partition: "crack-down-panel-test", backgroundThrottling: false },
  });
  const origin = "https://panels.invalid";
  win.webContents.session.protocol.handle("https", (req) => {
    const { pathname, origin: host } = new URL(req.url);
    const file = resolve("." + pathname);
    if (host !== origin) return new Response("", { status: 403 });
    if (pathname === "/")
      return new Response("<!doctype html><meta charset=utf-8><body></body>", { headers: { "content-type": "text/html" } });
    if (!file.startsWith(resolve("packages") + sep) || !file.endsWith(".ts")) return new Response("", { status: 404 });
    return new Response(stripTypeScriptTypes(readFileSync(file, "utf8")), { headers: { "content-type": "text/javascript" } });
  });
  const cuts = [];
  for (const width of [1280, 600]) {
    win.setContentSize(width, 960);
    for (const theme of ["game", "standard"])
      for (const id of ["map", "status"]) {
        await win.loadURL(origin + "/");
        const row = await win.webContents.executeJavaScript(
          "(" + inspect.toString() + ")(..." + JSON.stringify([data, width, theme, id]) + ")",
        );
        console.log(JSON.stringify(row));
        assert.equal(row.scale, theme === "game" ? "4,5" : undefined);
        assert.ok(row.buttons.includes("98x98"));
        if (row.overflow.length) cuts.push(row);
        await new Promise((done) => setTimeout(done, 120));
        if (width === 1280 && theme === "game")
          writeFileSync(resolve(out, id + ".png"), (await win.webContents.capturePage()).resize({ width: 512 }).toPNG());
      }
  }
  assert.deepEqual(cuts, []);
}
setTimeout(() => app.exit(2), 120000);
app
  .whenReady()
  .then(check)
  .then(
    () => app.exit(0),
    (error) => {
      console.error(error);
      app.exit(1);
    },
  );
