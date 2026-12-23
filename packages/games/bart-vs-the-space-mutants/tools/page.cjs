// Invoked by positions.ts using the project's desktop runtime. An in-memory
// partition keeps the library and the quick slot separate from the player's.
const { app, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const { readFileSync, writeFileSync, mkdirSync } = require("node:fs");
const { basename, join } = require("node:path");
const [, , file, dir] = process.argv;
const id = basename(dir);
const url = "http://127.0.0.1:8816/";
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
process.on("uncaughtException", (e) => {
  console.error(e);
  app.exit(1);
});
const profile = join(dir, "../../display-preview");
mkdirSync(profile, { recursive: true });
app.setPath("userData", profile);
app.commandLine.appendSwitch("force-device-scale-factor", "1");
app.disableHardwareAcceleration();

async function check() {
  const page = new BrowserWindow({
    show: false,
    width: 1280,
    height: 720,
    useContentSize: true,
    webPreferences: { offscreen: true, partition: "display-check", backgroundThrottling: false },
  });
  const run = (expr) => page.webContents.executeJavaScript(expr);
  const bytes = (path) => "Uint8Array.from(atob('" + readFileSync(path).toString("base64") + "'),c=>c.charCodeAt(0))";
  async function waitFor(expr) {
    for (let n = 0; n < 90; n++) {
      if (await run(expr)) return;
      await delay(100);
    }
    console.log(
      await run(
        "[document.body.innerText.slice(0,240),[...document.querySelectorAll('canvas,.bart,.ov-tab')].map(b=>[b.className,b.width,b.textContent.slice(0,45)])]",
      ),
    );
    throw Error("Not ready: " + expr);
  }
  console.log("Opening standalone page");
  await page.loadURL(url);
  await run(`(async()=>{
   const {openStore}=await import('/packages/standalone/idb.ts');
   const {keepPicked}=await import('/packages/standalone/library.ts');
   await keepPicked(await openStore(),[{name:${JSON.stringify(basename(file))},bytes:${bytes(file)}}]);
 })()`);
  for (const level of [2, 3, 4, 5, 1]) {
    await run(`(async()=>{
     const {openStore}=await import('/packages/standalone/idb.ts');
     await (await openStore()).set('save/${id}/state0.bin',${bytes(join(dir, "level" + level + ".state"))});
   })()`);
    await run('localStorage.setItem("sfp.companion","hidden")');
    console.log("level", level);
    await page.loadURL(url + "?play=" + id + "&view=fill&present=2d&touch=off&welcome=0&bg=1");
    await waitFor("document.querySelector('canvas:not([hidden])') && document.querySelector('.ov-tab[data-panel=status]')");
    await delay(500);
    await run(`for(const type of ['keydown','keyup'])window.dispatchEvent(new KeyboardEvent(type,{code:'F8',key:'F8',bubbles:true}))`);
    await waitFor(`document.querySelector('.bart h3')?.textContent==='Level ${level}'`);
    await waitFor("document.querySelector('canvas:not([hidden])')?.width>320");
    await delay(1400);
    await run("document.querySelector('.ov-tab[data-panel=status]').click()");
    await waitFor("document.querySelector('.ov-layer .bart.gs-on')");
    page.webContents.invalidate();
    await delay(1000);
    const result = await run(`(()=>{
      const c=document.querySelector('canvas:not([hidden])');
      const b=document.querySelector('.ov-layer .bart');
      return {width:c.width,height:c.height,status:b.textContent,rect:b.getBoundingClientRect().toJSON(), open:b.closest('.ov-layer').className,scale:b.closest('.pp-surface').dataset.gsScale,overflow:b.parentNode.scrollHeight-b.parentNode.clientHeight};
   })()`);
    console.log("Tab", level, result.width, result.height, result.status, result.scale, result.overflow);
    assert.ok(result.status.startsWith("Level " + level));
    assert.ok(result.rect.width > 0 && result.open.includes("ov-beside"));
    assert.equal(result.overflow, 0);
    await run("document.querySelector('.ov-tab[data-panel=status]').click()");
    await delay(220);
    await run(`for(const type of ['keydown','keyup'])window.dispatchEvent(new KeyboardEvent(type,{code:'KeyM',key:'m',bubbles:true}))`);
    await waitFor("document.querySelector('#psc-companion .gs-on')?.clientWidth>0");
    await delay(700);
    const beside = await run(`(()=>{
     const e=document.querySelector('#psc-companion .bart');
     const c=document.querySelector('canvas:not([hidden])');
     return {level:e.querySelector("h3").textContent,width:c.width,height:c.height,font:getComputedStyle(e.querySelector('span')).fontSize,panel:e.clientWidth,over:e.parentNode.scrollHeight-e.parentNode.clientHeight};
   })()`);
    console.log("Beside", beside);
    assert.equal(beside.level, "Level " + level);
    assert.ok(beside.width > 320 && beside.over === 0);
    if (level === 5) writeFileSync(join(dir, "../..", "bart.png"), (await page.webContents.capturePage()).resize({ width: 448 }).toPNG());
  }
  for (const width of [1280, 600])
    for (const theme of ["game", "standard"]) {
      await run(`localStorage.setItem("sfp.${id}.panelStyle","${theme}")`);
      const panel = new BrowserWindow({
        show: false,
        width,
        height: 960,
        useContentSize: true,
        webPreferences: { partition: "display-check", backgroundThrottling: false },
      });
      await panel.loadURL(url + "?panel=1&size=" + width + "x" + 960 + "&mm=14.02");
      await delay(2300);
      const result = await panel.webContents.executeJavaScript(`(()=>{
      const b=document.querySelector(".bart");
      if(!b)return document.body.innerText.slice(0,120);
      return {scale:b.closest(".pp-surface").dataset.gsScale,over:b.parentNode.scrollHeight-b.parentNode.clientHeight,wide:[b,...b.querySelectorAll("*")].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className),sizes:[...new Set([...b.querySelectorAll("*")].map(e=>getComputedStyle(e).fontSize))]};
   })()`);
      console.log(width, theme, result);
      panel.destroy();
      assert.equal(result.scale, theme === "game" ? "4,5" : undefined);
      assert.equal(result.over, 0);
      assert.deepEqual(result.wide, []);
    }
  page.destroy();
}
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
