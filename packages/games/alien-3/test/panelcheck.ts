// Use a Chromium executable to check both panels at the Duo size on every level and two smaller sizes after a rescue in the standalone host.
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { promisify } from "node:util";
import { Genesis } from "../../../machine/src/genesis.ts";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { localPath } from "../../shared/localdata.ts";
import { recallArtPicture } from "../../shared/artmap.ts";
import { ENERGY_FULL, WEAPONS } from "../level.ts";
import { cartridge, play, starts } from "../bot/play.ts";
import { observer, CHOICE } from "../panels.ts";
import { game } from "../module.ts";

const file = process.argv[2],
  rom = cartridge();
if (!file || !rom) throw Error("Pass the browser path and set ALIEN3_ROM");
const m = new Genesis(rom, { sound: true });
const obs = await observer({ get: async () => null, set: async () => {}, keys: async () => [] });
const feed = game.watch!(m, {
  holding: false,
  push(kind, fields, data) {
    obs.take(m.frame, m.ram, [{ kind, fields, data: Uint8Array.from(data ?? []), frame: m.frame }]);
  },
});
play(m, undefined, () => {
  m.runFrame();
  feed.afterFrame();
  obs.take(m.frame, m.ram, []);
});
await Promise.resolve();
function sample(level: number, rescue = false) {
  const hidden = obs.views();
  obs.act!(CHOICE);
  const shown = obs.views();
  obs.act!(CHOICE);
  if (hidden.status?.level !== level || !hidden.stored || !hidden.gameStyle) throw Error("Missing panel data on level " + level);
  const art = Buffer.from(recallArtPicture(hidden.key)!).toString("base64");
  return { level, rescue, art, views: [hidden, shown] };
}
const samples = [sample(1, true)];
const driver = new Genesis(rom, { sound: true, render: false });
const openings: ReturnType<Genesis["snapshot"]>[] = [];
starts(driver, () => openings.push(driver.snapshot()));
for (const [index, state] of openings.entries()) {
  m.restore(state);
  feed.reset();
  for (let frame = 0; frame < 64; frame++) {
    m.runFrame();
    feed.afterFrame();
    obs.take(m.frame, m.ram, []);
  }
  await Promise.resolve();
  samples.push(sample(index + 1));
}
const page = `<!doctype html><meta charset=utf-8><div id="host"></div>
<script type="module">
import {pagePanels} from "/packages/games/alien-3/pagepanels.ts";
import {PanelFeed} from "/packages/standalone/panelfeed.ts";
import {surfaceSize} from "/packages/standalone/panelpage.ts";
const results=[];
const weapons=${JSON.stringify(WEAPONS)};
for(const {level,rescue,art,views} of ${JSON.stringify(samples)}){
const data=Uint8Array.from(atob(art),c=>c.charCodeAt(0));
for(const size of (rescue?["1280x960","600x960","800x600"]:["1280x960"]))for(const look of ["standard","game"]){
 localStorage.setItem("sfp.alien-3.panelStyle",look);
 const host=document.createElement("div");document.body.append(host);
 let action;
 const feed=new PanelFeed(host,()=>pagePanels,surfaceSize(new URLSearchParams({size}),{},1),
 {storeFor:()=>({get:async()=>data})},msg=>{if(msg.kind==="act")action=msg.action});
 function send(n){feed.receive({kind:"views",game:"alien-3",title:"Alien 3",frame:n+1,views:{...views[n],marks:[],...(look==="game"?{}:{gameStyle:null})}})}
 // The fog counts compare the painted ground only; the marks are checked in alien.test.ts.
 send(0);feed.surface.choose("map");
 await new Promise(resolve=>setTimeout(resolve,60));
 const body=host.querySelector(".pp-body");
 const fits=()=>body.scrollHeight<=body.clientHeight+1&&body.scrollWidth<=body.clientWidth+1;
 const clipped=[];
 const context=document.createElement("canvas").getContext("2d");
 function measure(panel){
   if(size!=="1280x960") return;
   const bounds=body.getBoundingClientRect();
   for(const e of body.querySelectorAll(".a3,.a3 *")){
     if(!e.clientWidth||!e.clientHeight) continue;
     const b=e.getBoundingClientRect(),css=getComputedStyle(e);
     // Standard text may paint beyond its line box. Test the ink's room in the row
     // and every clipping box, including the scrollable Status grid.
     function outside(box,limit){
       return box.left<limit.left-1||box.right>limit.right+1||box.top<limit.top-1||box.bottom>limit.bottom+1;
     }
     if((css.overflowX!=="visible"&&e.scrollWidth>e.clientWidth+1)||
        (css.overflowY!=="visible"&&e.scrollHeight>e.clientHeight+1)||outside(b,bounds))
        clipped.push(panel+" "+(e.className||e.tagName)+" "+[e.clientWidth,e.scrollWidth,e.clientHeight,e.scrollHeight].join("/"));
     if(e.childElementCount||!e.textContent) continue;
     const range=document.createRange();
     range.selectNodeContents(e);
     const text=range.getBoundingClientRect();
     // The DOM range includes the font's unused space above and below a line.
     // Use the actual letters' ink at the same baseline for single-line text.
     if(range.getClientRects().length===1){
       context.font=css.fontWeight+" "+css.fontSize+" "+css.fontFamily;
       const metrics=context.measureText(css.textTransform==="uppercase"?e.textContent.toUpperCase():e.textContent);
       const baseline=text.top+metrics.fontBoundingBoxAscent;
       text.y=baseline-metrics.actualBoundingBoxAscent;
       text.height=metrics.actualBoundingBoxAscent+metrics.actualBoundingBoxDescent;
     }
     for(let p=e;p&&p!==body.parentElement;p=p.parentElement){
       if((p.matches(".a3-row,button,.a3-head")||getComputedStyle(p).overflow!=="visible"||p===body)&&outside(text,p.getBoundingClientRect()))
         clipped.push(panel+" "+e.textContent+" past "+(p.className||p.tagName));
     }
   }
 }
 function count(){
 const canvas=body.querySelector("canvas");
 if(!canvas)return [0,0];
 const bytes=canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;
 let marker=0,art=0;
 for(let i=0;i<bytes.length;i+=4){
   if(bytes[i]===255&&bytes[i+1]===223&&bytes[i+2]===118)marker++;
   if(bytes[i]+bytes[i+1]+bytes[i+2]>90)art++;
 }
 return [marker,art];
 }
 await document.fonts.ready;
 measure("hidden");
 const [dot,covered]=count();
 const button=body.querySelector(".a3 button.fog");
 const map=fits()&&body.querySelector(".a3-head strong")?.textContent==="Level "+level&&button?.textContent==="Unexplored: Hidden"&&dot>0;
 button?.click();send(1);
 const [,whole]=count();
 const reveal=fits()&&action==="unexplored"&&button?.textContent==="Unexplored: Shown"&&whole>covered;
 send(0);const backCount=count()[1],back=backCount===covered;
 // The overview with its marks: the prisoners' green squares are drawn on the map.
 feed.receive({kind:"views",game:"alien-3",title:"Alien 3",frame:9,views:look==="game"?views[1]:{...views[1],gameStyle:null}});
 const px1=body.querySelector("canvas").getContext("2d").getImageData(0,0,body.querySelector("canvas").width,body.querySelector("canvas").height).data;
 let green=0;for(let i=0;i<px1.length;i+=4)if(px1[i]===87&&px1[i+1]===204&&px1[i+2]===153)green++;
 send(0);
 feed.surface.choose("status");
 await new Promise(resolve=>setTimeout(resolve,150));send(0);
 await new Promise(resolve=>setTimeout(resolve,60));
 await document.fonts.ready;
 measure("status");
 const s=views[0].status;
 const expected=[["Prisoners left",s.left],["Time left",s.time],...(views[0].exit?[["Exit",s.left?"Shut":"Open"]]:[]),
 ["Lives",s.lives],["Energy",Math.round(100*s.energy/${ENERGY_FULL})+"%"],...weapons.map((name,i)=>[name,s.ammo[i]])];
 const fields=[...body.querySelectorAll(".a3-row")];
 const status=fits()&&body.querySelector("h3")?.textContent==="Level "+level&&fields.length===expected.length&&
 fields.every((row,i)=>row.querySelector("span").textContent===expected[i][0]&&row.querySelector("strong").textContent===String(expected[i][1]))&&
 body.querySelector(".held span")?.textContent===weapons[s.weapon]&&(!rescue||body.textContent.includes("Level 1")&&body.textContent.includes("Prisoners left7")&&body.textContent.includes("Time left3:41")&&body.textContent.includes("Lives3")&&body.textContent.includes("Pulse rifle"));
 const px=(q)=>Math.round(parseFloat(getComputedStyle(body.querySelector(q)).fontSize));
 const scale=host.querySelector("[data-gs-scale]")?.dataset.gsScale??"";
 const sizes=[px(".a3 h3"),px(".a3-row span"),px(".a3-row strong")].join("/");
 feed.surface.choose("map");await new Promise(resolve=>setTimeout(resolve,30));
 // Under the cover the Key lists only the kinds on seen ground; the overview lists the whole level.
 const coveredRows=body.querySelectorAll(".a3-key button").length,seenKinds=Object.values(views[0].counts).filter(n=>n>0).length;
 feed.receive({kind:"views",game:"alien-3",title:"Alien 3",frame:11,views:look==="game"?views[1]:{...views[1],gameStyle:null}});
 await new Promise(resolve=>setTimeout(resolve,30));
 const tap=Math.round(body.querySelector(".a3 button.fog").getBoundingClientRect().height),key=body.querySelector(".a3-key button span")?px(".a3-key button span"):0;
 const sheet=body.querySelector(".a3-key"),rows=sheet.querySelectorAll("button");
 const keyRows=rows.length,keyRow=Math.round(rows[0]?.getBoundingClientRect().height??0),keyWhole=sheet.scrollHeight<=sheet.clientHeight+1&&[...rows].every(r=>r.scrollWidth<=r.clientWidth+1);
 const mapLeft=Math.round(body.querySelector(".a3-map").getBoundingClientRect().width);
 measure("shown");
 const expectedKinds=Object.keys(views[1].counts).filter(k=>views[1].counts[k]>0);
 const counts=keyRows===expectedKinds.length&&[...rows].every((row,i)=>row.dataset.kind===expectedKinds[i]&&
 row.querySelector("b").textContent===String(views[1].counts[row.dataset.kind]));
 rows[0]?.click();const keyAct=action;
 const correctKey=rescue?keyAct==="key:prisoner":!keyRows||keyAct==="key:"+expectedKinds[0];
 const prisoners=rescue||views[1].counts.prisoner>0?green>0:true;
 const correctSize=size!=="1280x960"||look!=="game"||scale==="4,5"&&sizes==="50/40/50"&&(!keyRows||key===30)&&px(".fog")===40;
 results.push({level,rescue,clipped,counts,correctKey,prisoners,correctSize,size,look,map,reveal,back,status,scale,sizes,key,tap,keyRows,keyRow,keyWhole,keyAct,coveredRows,seenKinds,mapLeft,dot,covered,whole,green});
 host.remove();
}
}
document.body.textContent="RESULT"+JSON.stringify(results)+"END";
</script>`;
const server = createServer((req, res) => {
  if (req.url === "/measure" && req.headers.host === "127.0.0.1:8816") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(page);
  } else
    handleDevRequest(req, res, {
      source: true,
      root: process.cwd(),
      dir: "",
      index: join(process.cwd(), "packages/standalone/index.html"),
    });
});
const profile = mkdtempSync(localPath("alien-panels-"));
server.listen(8816, "127.0.0.1");
await once(server, "listening");
try {
  const { stdout } = await promisify(execFile)(
    file,
    [
      "--headless",
      "--no-first-run",
      "--user-data-dir=" + profile,
      "--virtual-time-budget=30000",
      "--dump-dom",
      "http://127.0.0.1:8816/measure",
    ],
    { windowsHide: true, maxBuffer: 16000000, timeout: 90000 },
  );
  const summary = stdout.match(/RESULT(\[.*?\])END/)?.[1];
  if (!summary) throw Error("Browser did not finish");
  const results = JSON.parse(summary);
  const failed = results.filter(
    (v: Record<string, unknown>) =>
      !v.map ||
      !v.reveal ||
      !v.back ||
      !v.status ||
      !v.keyWhole ||
      !v.prisoners ||
      !v.correctKey ||
      !v.correctSize ||
      !v.counts ||
      (v.clipped as string[]).length ||
      v.coveredRows !== v.seenKinds ||
      (v.look === "game") !== !!v.scale,
  );
  console.log(results.length, "panel pairs,", failed.length, "failed");
  for (const v of failed.slice(0, 6)) console.log(JSON.stringify(v));
  if (failed.length || results.length !== 46) throw Error("Panel check failed");
  for (const v of results.slice(0, 2)) console.log(JSON.stringify(v));
} finally {
  server.close();
}
