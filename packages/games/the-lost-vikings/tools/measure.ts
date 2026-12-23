// Check both panels through the standalone surface. Pass a Chromium executable and a verified ROM.
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { versionRegister } from "../../../machine/src/game.ts";
import { crossLaser, enterRoom } from "../bot/opening.ts";
import { game } from "../module.ts";
import { observer, watch } from "../panels.ts";

const [exe, file] = process.argv.slice(2);
const rom = new Uint8Array(readFileSync(file));
if (game.identify(rom).support !== "supported") throw Error("Expected a verified copy");
const m = new Genesis(rom, { sound: true, sixButton: true, version: versionRegister(game.region?.(rom)) });
enterRoom(m);
let bytes = "";
const reader = observer({
  get: async () => null,
  keys: async () => [],
  set: async (_k, b) => {
    bytes = Buffer.from(b).toString("base64");
  },
});
const watcher = watch(m, {
  push(kind, fields, data = []) {
    reader.take(m.frame, m.ram, [{ frame: m.frame, kind, fields, data: Uint8Array.from(data) }]);
  },
});
crossLaser((frames, buttons = "") => {
  m.setButtons(0, buttonMask(buttons));
  for (let i = 0; i < frames; i++) {
    m.runFrame();
    watcher.afterFrame();
  }
});
reader.take(m.frame, m.ram, []);
await Promise.resolve();
const views = reader.views();
if (!views.stored) throw Error("Map not ready");
const html = `<!doctype html><body><script>window.onunhandledrejection=e=>fetch('/error',{method:'POST',body:String(e.reason)});window.onerror=(msg,url,line)=>fetch('/error',{method:'POST',body:msg+' '+url+':'+line});</script><script type="module">
import {pagePanels} from "/packages/games/the-lost-vikings/pagepanels.ts";
import {PanelFeed} from "/packages/standalone/panelfeed.ts";
import {surfaceSize,panelUiMm} from "/packages/standalone/panelpage.ts";
const store={get:async()=>Uint8Array.from(atob("${bytes}"),c=>c.charCodeAt(0))};
const results=[];
for(const width of [1280,600]) {
 const host=document.createElement("div");
 document.body.append(host);
 const size=surfaceSize(new URLSearchParams("size="+width+"x"+960+"&mm=14.02"),window,devicePixelRatio);
 let action;
 const feed=new PanelFeed(host,()=>pagePanels,size,{storeFor:()=>store},m=>{if(m.kind==="act")action=m.action});
 feed.receive({kind:"views",session:"s",game:"the-lost-vikings",title:"The Lost Vikings",frame:1,views:${JSON.stringify(views)}});
 for(const id of ["vikings","map"]){
   feed.surface.choose(id,false);
   await new Promise(resolve=>setTimeout(resolve,120));
   feed.surface.redraw();
   const body=host.querySelector(".pp-body");
   const buttons=[...body.querySelectorAll(".lv-card")];
   const canvas=body.querySelector(".lv-field canvas");
   const mm=panelUiMm(size.mm);
   const bad=[body,...body.querySelectorAll("*")].filter(e=>e.clientWidth && (e.scrollWidth>e.clientWidth+1 || e.scrollHeight>e.clientHeight+1));
   if(buttons.length)buttons[1].click();
   let ok=false;
   if(id==="map" && canvas && canvas.width && canvas.height){
     const before=canvas.toDataURL();
     const rect=canvas.getBoundingClientRect();
     canvas.dispatchEvent(new WheelEvent("wheel",{clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2,deltaY:-120,cancelable:true}));
     ok=before!==canvas.toDataURL();
   }else if(id==="vikings"){
     ok=buttons.length===3 && action===1 && body.querySelector(".lv-slot canvas")
       && body.querySelectorAll(".lv-slot").length===12
       && [...body.querySelectorAll(".lv-life span")].every(e=>e.offsetHeight>0)
       && buttons.every(b=>Math.min(b.offsetHeight,b.offsetWidth)>=12*mm);
   }
   results.push([width,id,ok?"ok":"missing",bad.length,buttons.length?Math.round(buttons[0].offsetWidth/mm):canvas?.width]);
 }
}
await fetch("/report",{method:"POST",body:JSON.stringify(results)});
</script>`;
const root = resolve(import.meta.dirname, "../../../..");
let result = "";
const server = createServer(async (req, res) => {
  if (req.method === "POST") {
    for await (const chunk of req) result += chunk;
    res.end();
    return;
  }
  if (req.url === "/") {
    res.setHeader("Content-Type", "text/html");
    res.end(html);
  } else handleDevRequest(req, res, { source: true, root, dir: "", index: resolve(root, "packages/standalone/index.html") });
});
const temp = resolve(root, "local/panel-measure");
mkdirSync(temp, { recursive: true });
const profile = mkdtempSync(resolve(temp, "measure-"));
let port = 8813;
for (;;) {
  server.listen(port, "127.0.0.1");
  try {
    await once(server, "listening");
    break;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE" || port === 8818) throw error;
    port++;
  }
}
try {
  const z = await promisify(execFile)(
    exe,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-default-browser-check",
      "--no-first-run",
      "--user-data-dir=" + profile,
      "--force-device-scale-factor=2.25",
      "--window-size=600,500",
      "--virtual-time-budget=5000",
      "--screenshot=" + resolve(profile, "panels.png"),
      "http://127.0.0.1:" + port + "/",
    ],
    { windowsHide: true, timeout: 60000, maxBuffer: 4000000 },
  );
  for (let i = 0; !result && i < 100; i++) await new Promise((done) => setTimeout(done, 100));
  if (!result) throw Error("No measurements " + z.stderr.slice(-530));
  console.log("Width, panel, contents, overflow count, card width (units) or map width (pixels)", result);
  if (JSON.parse(result).some((row: unknown[]) => row[2] !== "ok" || row[3] !== 0)) process.exitCode = 1;
} finally {
  server.closeAllConnections();
  server.close();
}
