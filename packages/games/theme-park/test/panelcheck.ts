// Run with a Chromium executable as the argument. An isolated, headless
// panel host receives the same snapshots that power the button test.
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { promisify } from "node:util";
import { mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { cartridge, startPark } from "../bot/play.ts";
import { localPath, ROOT } from "../../shared/localdata.ts";
import { park } from "../park.ts";
import type { TpViews } from "../map.ts";
import { readTpStyle } from "../gamestyle.ts";

const exe = process.argv[2];
if (!exe) throw Error("Pass a Chromium executable");
const rom = cartridge();
if (!rom) throw Error("Verified Theme Park cartridge required");
const m = new Genesis(rom, { sound: true });
const samples: TpViews[] = [];
// In the Game theme, the default: the look the module's watcher sends, read from the same ROM.
const gameStyle = readTpStyle(m.rom);
if (!gameStyle) throw Error("No Game theme look in this ROM");
startPark(m, () => samples.push({ park: park(m.ram), gameStyle }));
const port = Number(process.env.PANEL_PORT ?? 8813);
const page = `<!doctype html><meta charset="utf-8"><div id="host"></div>
<script type="module">
import {pagePanels} from "/packages/games/theme-park/pagepanels.ts";
import {PanelFeed} from "/packages/standalone/panelfeed.ts";
import {surfaceSize} from "/packages/standalone/panelpage.ts";
import {marginBox} from "/packages/standalone/margin.ts";
window.addEventListener("error",e=>document.body.textContent=e.message);
// Exercise the real player listeners with and without the optional callback.
// Only the displayed dimensions matter for this canvas fixture.
import {gameMenuInput} from "/packages/player/gamemenu.ts";
import {WideRenderer} from "/packages/wideview/render.ts";
const renderer=Object.create(WideRenderer.prototype,{outWidth:{value:512},outHeight:{value:224}})
const stage=document.createElement("div")
const canvas=document.createElement("canvas")
canvas.width=256
canvas.height=112
stage.append(canvas)
document.body.prepend(stage)
const calls=[]
const plain={tap:()=>calls.push("tap"),takeNotes:()=>[]}
const gestures={...plain,gesture:(m,points,r,hold)=>calls.push(hold?"hold":"drag "+points.map(p=>p.x).join(","))}
let session=plain
const no=()=>false
gameMenuInput({stage,canvas,glCanvas:document.createElement("canvas"),surface:()=>canvas,
 state:{machine:{renderer}},settings:{},nav:{isOpen:false},touch:{sawTouch:no},
 menuInputOn:()=>session,typeBarOn:no,quickIsOpen:no,toggleFullscreen:no,say:no,log:no})
const send=(name,x,id=1)=>{
 const rect=canvas.getBoundingClientRect()
 canvas.dispatchEvent(new PointerEvent(name,{pointerId:id,clientX:rect.left+x,clientY:rect.top+20}))
}
function stroke(x){
 send("pointerdown",10)
 send("pointermove",35)
 send("pointerup",x)
 send("click",x)
}
stroke(55)
send("pointerdown",10)
send("pointerup",10)
send("click",10)
session=gestures
stroke(10)
send("pointerdown",10)
send("pointerdown",20,2)
send("pointerup",20,2)
send("pointerup",10)
send("click",10)
send("pointerdown",10)
await new Promise(done=>setTimeout(done,650))
send("pointerup",10)
send("click",10)
session=null
stroke(55)
if(calls.join("|")!=="tap|drag 20,70,20|hold")throw Error("Player gestures: "+calls.join("|"))
stage.hidden=true
const samples=${JSON.stringify(samples)};
let fits=0;
const scales=new Set();
function check(host,text){
 const board=host.querySelector(".tp-board");
 if(!board || !board.clientWidth || !board.clientHeight || !board.textContent.includes(text) ||
 board.scrollWidth>board.clientWidth+1 || board.scrollHeight>board.clientHeight+1)throw Error("Panel failed "+text+" "+[board?.clientWidth,board?.scrollWidth,board?.clientHeight,board?.scrollHeight,board?.textContent?.slice(0,50)]);
 fits++;
}
for(const size of ["1280x960","800x600"]){
 const host=document.querySelector("#host");
 const feed=new PanelFeed(host,()=>pagePanels,surfaceSize(new URLSearchParams({size}),{},1),{},()=>{});
 for(const [frame,views] of samples.entries()){
  feed.receive({kind:"views",game:"theme-park",title:"Theme Park",frame,views});
  feed.surface.choose("park");
  if(!frame)await document.fonts.ready.then(()=>new Promise(done=>setTimeout(done,300)));
  check(host,views.park.cash.toLocaleString("en-US"));
  const mapButton=host.querySelector(".tp-heading button")
  mapButton.click()
  check(host,"Key")
  const canvas=host.querySelector(".tp-plot canvas")
  if(!canvas||canvas.width<48||canvas.width%48||canvas.height!==canvas.width)throw Error("Bad map size")
  const filter=host.querySelector(".tp-key button")
  filter.click()
  if(filter.getAttribute("aria-pressed")!=="false")throw Error("Key did not hide paths")
  filter.click()
  host.querySelector(".tp-heading button").click()
  scales.add(size+":"+(host.querySelector("[data-gs-scale]")?.dataset.gsScale??"standard")+":"+getComputedStyle(host.querySelector(".tp-board")).fontFamily.split(",")[0]);
  feed.surface.choose("bank");
  check(host,"100,000");
  feed.surface.choose("rides");
  check(host,views.park.rides.length?"Entrance linked":"No rides");
 }
}
const dash=document.createElement("div");
document.body.appendChild(dash);
const style=document.createElement("style");
style.textContent=pagePanels.style;
document.head.appendChild(style);
for(const left of [144,260]){
 const size=marginBox(left,0,720);
 dash.style.cssText="width:"+size.width+"px;height:"+size.height+"px;--mm:"+size.mm+"px";
 pagePanels.margin.draw(dash,samples.at(-1),size);
 check(dash,"197,810");
}
if(location.search){
 const preview=document.createElement("div")
 preview.style.cssText="width:400px;height:300px;background:#101f2a;color:white;--mm:3px;font-family:sans-serif"
 document.body.style.margin="0"
 document.body.replaceChildren(style,preview)
 const draw=()=>pagePanels.panels[0].draw(preview,samples.at(-1),{width:400,height:300,mm:3},{redraw:draw})
 draw()
 preview.querySelector("button").click()
}else document.body.textContent="MEASURED "+fits+" "+[...scales].join(" ");
</script>`;
const root = process.cwd();
const dir = localPath("panelcheck", { root: ROOT, main: ROOT });
mkdirSync(dir, { recursive: true });
const profile = mkdtempSync(join(dir, "profile-"));
console.log("Profile", profile);
const server = createServer((req, res) => {
  if ((req.url === "/measure" || req.url === "/measure?map") && req.headers.host === `127.0.0.1:${port}`) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(page);
  } else handleDevRequest(req, res, { source: true, root, dir: "", index: join(root, "packages/standalone/index.html") });
});
server.listen(port, "127.0.0.1");
await once(server, "listening");
try {
  const { stdout } = await promisify(execFile)(
    exe,
    [
      "--headless",
      "--no-first-run",
      "--disable-background-networking",
      "--user-data-dir=" + profile,
      "--virtual-time-budget=5000",
      "--dump-dom",
      `http://127.0.0.1:${port}/measure`,
    ],
    { timeout: 90000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
  );
  if (!stdout.includes("MEASURED 42")) throw Error("Did not measure all panels " + stdout.slice(-230));
  console.log(stdout.match(/MEASURED [^<]*/)?.[0]);
  if (process.argv.includes("--preview"))
    await promisify(execFile)(
      exe,
      [
        "--headless",
        "--no-first-run",
        "--disable-background-networking",
        "--user-data-dir=" + profile,
        "--virtual-time-budget=5000",
        "--window-size=400,300",
        "--screenshot=" + join(dir, "park-map.png"),
        `http://127.0.0.1:${port}/measure?map`,
      ],
      { timeout: 90000, windowsHide: true },
    );
  console.log("42 layouts fit: Park, map, Rides, Bank and dashboard");
} finally {
  server.close();
}
