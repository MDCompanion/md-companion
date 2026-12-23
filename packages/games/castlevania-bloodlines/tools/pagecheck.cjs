// Run with the project's Electron from the repository root. Only the source
// page is served. The local ROM and button-made snapshots go directly into
// the isolated, in-memory test window's own IndexedDB.
const { app, BrowserWindow } = require("electron");
const { createServer } = require("node:http");
const { readFileSync, writeFileSync, mkdirSync } = require("node:fs");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");
const id = "castlevania-bloodlines";
const out = resolve("local", "bloodlines-check");
mkdirSync(out, { recursive: true });
app.setPath("userData", out);
app.commandLine.appendSwitch("force-device-scale-factor", "1");
app.disableHardwareAcceleration();
const delay = (ms) => new Promise((done) => setTimeout(done, ms));
let server;
const limit = setTimeout(() => app.exit(1), 180000);
async function check() {
  const { handleDevRequest } = await import("../../../standalone/cli/serve.ts");
  const { findGames } = await import("../../library.ts");
  const { Genesis } = await import("../../../machine/src/genesis.ts");
  const { encodeState } = await import("../../../machine/src/state.ts");
  const { buttons, opening } = await import("../opening.ts");
  const rom = readFileSync(findGames().find((g) => g.known.game.id === id).path);
  server = createServer((req, res) =>
    handleDevRequest(req, res, { source: true, root: process.cwd(), dir: "", index: resolve("packages/standalone/index.html") }),
  );
  await new Promise((done, fail) => server.once("error", fail).listen(8818, "127.0.0.1", done));
  const site = "http://127.0.0.1:8818/";
  const windowFor = (width, height) =>
    new BrowserWindow({
      width,
      height,
      show: false,
      useContentSize: true,
      webPreferences: { partition: "bloodlines-test", backgroundThrottling: false },
    });
  const win = windowFor(1920, 1080);
  const js = (s, w = win) => w.webContents.executeJavaScript(s);
  const until = async (s, w = win) => {
    for (let i = 0; i < 120; i++) {
      if (await js(s, w)) return;
      await delay(100);
    }
    throw Error(s + " failed: " + (await js("document.body.innerText.slice(0,200)", w)));
  };
  const bytes = (b) => "Uint8Array.from(atob('" + Buffer.from(b).toString("base64") + "'),c=>c.charCodeAt(0))";
  const key = (code) =>
    js(`for(const type of ["keydown","keyup"])document.dispatchEvent(new KeyboardEvent(type,{bubbles:true,code:"${code}"}))`);
  const measure = async (w, selector) => {
    const info = await js(
      `(async()=>{
     await document.fonts.ready;
     const panel=document.querySelector('${selector}'),box=panel.querySelector('.cv');
     const cut=[panel,box,...box.querySelectorAll('*')].filter(e=>e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1).map(e=>[e.tagName,e.className,e.scrollWidth,e.clientWidth,e.scrollHeight,e.clientHeight]);
     return {scale:panel.closest('.pp-surface').dataset.gsScale,cut,body:getComputedStyle(box.querySelector('span')).fontSize,heading:getComputedStyle(box.querySelector('h3')).fontSize,font:getComputedStyle(box.querySelector('span')).fontFamily};
   })()`,
      w,
    );
    console.log(JSON.stringify(info));
    assert.deepEqual(info.cut, []);
    return info;
  };
  await win.loadURL(site);
  await js(
    `(async()=>{const {keepPicked}=await import('/packages/standalone/library.ts');const {openStore}=await import('/packages/standalone/idb.ts');await keepPicked(await openStore(),[{name:'bloodlines.gen',bytes:${bytes(rom)}}])})()`,
  );
  await win.loadURL(site + "?play=" + id + "&bg=1&touch=off&debug=1&view=fill&present=2d");
  await until("window.pageHost?.latest()?.frame>140");
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const m = new Genesis(rom);
    for (const mask of buttons([...opening(n), [n === 2 ? 125 : 190, "Right"]])) {
      m.setButtons(0, mask);
      m.runFrame();
    }
    await js(
      `(async()=>{const {openStore}=await import('/packages/standalone/idb.ts');await (await openStore()).set("save/${id}/state0.bin",${bytes(encodeState(m.snapshot()))})})()`,
    );
    await key("F8");
    await until("pageHost.latest()?.views.on && pageHost.latest().views.stage===" + n);
    await delay(1550);
    const stats = await js(
      `(()=>{let s=pageHost.latest().views;return [innerWidth,innerHeight,s.stage,s.character,s.health,!!s.gameStyle,...[...document.querySelectorAll("canvas")].filter(c=>c.offsetWidth).map(c=>c.width)]})()`,
    );
    console.log("Page", JSON.stringify(stats));
    assert.deepEqual(stats.slice(0, 3), [1920, 1080, n]);
    assert.ok(stats[5]);
    assert.ok(stats.includes(n === 6 ? 320 : 480));
    await key("Escape");
    await until("document.querySelector('[data-section=house]')?.offsetWidth>0");
    await js("document.querySelector('[data-section=house]').click()");
    await until("document.querySelector('[data-section=house].sfp-on')?.offsetWidth>0");
    const menu = await js(`[...document.querySelectorAll('.sfp-item')].filter(e=>e.offsetWidth).map(e=>[e.querySelector('.sfp-label')?.textContent,e.querySelector('.sfp-val')?.textContent])`);
    console.log("Tweaks", n, JSON.stringify(menu));
    assert.deepEqual(menu, [
      ["Health", "Normal"],
      ["Lives", "Normal"],
      ["Jewels", "Normal"],
      ["Stage 1 intro", "Show"],
    ]);
    await js("document.querySelector('[data-act=close]').click()");
    await until("!document.querySelector('[data-section=house]')?.offsetWidth");
    if (n === 1) {
      await js("window.overLayer.setTabs(true)");
      for (const [w, h] of [
        [1920, 1080],
        [1280, 800],
      ]) {
        win.setContentSize(w, h);
        await until("innerWidth===" + w + " && document.querySelector('.ov-tab')?.offsetHeight>0");
        await delay(350);
        const tab =
          await js(`(()=>{const c=[...document.querySelectorAll('canvas')].find(c=>c.width===480&&c.offsetWidth).getBoundingClientRect();
         const buttons=[...document.querySelectorAll('.ov-tab')];return [c.top+c.height*32/224,Math.min(...buttons.map(b=>b.getBoundingClientRect().top)),buttons.length]})()`);
        console.log("Window bottom, first square, count", w, h, tab);
        assert.ok(tab[1] >= tab[0] && tab[2] === 2);
      }
      win.setContentSize(1920, 1080);
      await key("KeyM");
    }
    await until("document.querySelector('#psc-companion .cv b')?.offsetWidth>0");
    await delay(350);
    await measure(win, "#psc-companion .pp-body");
    if (n === 4) await delay(2200);
    if (n === 4) writeFileSync(resolve(out, "stage4.png"), (await win.webContents.capturePage()).resize({ width: 448 }).toPNG());
  }
  await key("KeyM");
  await until("document.querySelector('.psc-margin .cv b')?.offsetWidth>0");
  console.log("Dashboard", await js("document.querySelector('.psc-margin .cv').innerText"));
  assert.ok(await js("document.querySelector('.psc-margin').scrollHeight<=document.querySelector('.psc-margin').clientHeight"));
  // Optional button-made save at the start of the knight fight.
  const knight = process.argv.indexOf("--knight");
  if (knight >= 0) {
    const state = readFileSync(process.argv[knight + 1]);
    await js(
      `(async()=>{const {openStore}=await import('/packages/standalone/idb.ts');await (await openStore()).set("save/${id}/state0.bin",${bytes(state)})})()`,
    );
    await key("F8");
    await until("pageHost.latest()?.views.area===11 && pageHost.latest()?.views.enemy===20");
  }
  for (const width of [1280, 600]) {
    const panel = windowFor(width, 960);
    await panel.loadURL(site + "?panel=1&size=" + [width, 960].join("x") + "&mm=14.02");
    await until("document.querySelector('.pp-body .cv b')?.offsetWidth>0", panel);
    if (knight >= 0) {
      const enemy = await js(`(()=>{const box=document.querySelector(".pp-body .cv");
        return [box.querySelectorAll("b")[0].textContent,box.querySelectorAll("b")[2].textContent,box.querySelectorAll(".meter")[1].querySelectorAll("i:not(.empty)").length]})()`,panel);
      console.log("Knight", width, JSON.stringify(enemy));
      assert.deepEqual(enemy, ["1-11", "20 / 20", 20]);
    }
    for (const theme of ["game", "standard"]) {
      await js(`localStorage.setItem("sfp.${id}.panelStyle","${theme}")`);
      await delay(600);
      const data = await measure(panel, ".pp-body");
      if (theme === "game") assert.equal(data.scale, "4,5");
      else assert.equal(data.scale, undefined);
    }
    panel.destroy();
  }
}
app
  .whenReady()
  .then(check)
  .then(
    () => finish(0),
    (err) => {
      console.error(err);
      finish(1);
    },
  );
function finish(code) {
  clearTimeout(limit);
  for (const w of BrowserWindow.getAllWindows()) w.destroy();
  if (server?.listening) server.close();
  app.exit(code);
}
