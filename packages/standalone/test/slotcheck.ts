// Run with node packages/standalone/test/slotcheck.ts <Chromium executable>.
// Exercise the actual panel styles with invented tiles and dates, without a ROM or a player's saves.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync, globSync, mkdirSync, mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { promisify } from "node:util";
import { handleDevRequest } from "../cli/serve.ts";

const exe = process.argv[2];
if (!exe) throw Error("Pass the path of a Chromium browser");
const games = globSync("packages/games/*/companion/styleguide.ts").map((file) => {
  const game = file.split(/[\\/]/)[2]!;
  const base = `packages/games/${game}`;
  const path = existsSync(`${base}/companion/pagepanels.ts`) ? "companion/pagepanels.ts" : "pagepanels.ts";
  return { game: game === "shinobi-3" ? "shinobi-iii" : game, path: `/${base}/${path}` };
});
assert.ok(games.length);
const dpr = 2.25; // Same Duo surface as the Phantasy Star IV panel check.
const page = `<!doctype html><meta charset=utf-8><style>body{margin:0}</style><div id="host"></div>
<script type="module">
import {PanelFeed} from "/packages/standalone/panelfeed.ts";
import {surfaceSize, addKitStyle} from "/packages/standalone/panelpage.ts";
addKitStyle();
const host=document.querySelector("#host");
const size=surfaceSize(new URLSearchParams("size=1280x960&mm=14.02"),{width:innerWidth,height:innerHeight},devicePixelRatio);
const slots=Array.from({length:12},(_,slot)=>({slot,savedAt:Date.now()-86400000+slot,thumb:false}));
const results=[];
for(const {game,path} of ${JSON.stringify(games)}) {
 try {
  const {pagePanels}=await import(path);
  const setStyle=enabled=>{
   for(const sheet of document.styleSheets) if(sheet.ownerNode.textContent===pagePanels.style) sheet.disabled=!enabled;
  };
  setStyle(true);
  // Match the checks for readable colours in each game's panel style.
  const gameStyle={glyphs:btoa("xxxxxxxx".repeat(255)),frame:btoa("\\x01".repeat(576)),
    palette:",#000000,#eeeeee",accents:"screen=#000000",back:game==="sword-of-vermilion"?"#000066":"#000000",
    text:game==="crack-down"?"#cccccc":"#eeeeee"};
  for(const mode of ["game","standard"]) {
   host.replaceChildren();
   localStorage.setItem("sfp."+game+".panelStyle",mode);
   const feed=new PanelFeed(host,()=>({style:pagePanels.style,dress:pagePanels.dress,panels:[]}),size,{hasTweaks:()=>true},()=>{});
   feed.receive({kind:"views",session:"s",game,title:game,frame:1,views:{gameStyle}});
   feed.receive({kind:"game",session:"s",game,title:game,panels:true,ready:true,paused:false,slots,slot:11,tweaks:[]});
   feed.surface.choose("saves",false);
   await new Promise(resolve=>setTimeout(resolve,50));
   feed.surface.redraw();
   const bar=host.querySelector(".slot.current"), box=bar.getBoundingClientRect();
   const lines=[...bar.querySelectorAll(":scope > span > *")];
   const px=n=>Math.round(n*devicePixelRatio);
   const spill=lines.map(line=>{
    const r=line.getBoundingClientRect();
    return px(Math.max(0,box.top-r.top,r.bottom-box.bottom,r.right-box.right,box.left-r.left));
   });
   const metrics=()=>[...host.querySelectorAll(".pp-body *, .pp-nav *")].map(e=>{
    const r=e.getBoundingClientRect(),s=getComputedStyle(e);
    return [r.x,r.y,r.width,r.height,s.fontSize,s.lineHeight].join(",");
   }).join("|");
   const saves=metrics();
   const row={game,mode,styled:!!host.querySelector(".gs-on"),height:px(box.height),
    sizes:lines.map(e=>px(parseFloat(getComputedStyle(e).fontSize))),spill};
   feed.surface.choose("tweaks",false);
   if(!host.querySelector(".kit-tweaks")) throw Error("Tweaks did not open");
   results.push({...row,saves,tweaks:metrics()});
  }
  // The surface retains each game's CSS. Keep the next game independent of earlier rules.
  setStyle(false);
 } catch(error) {results.push({game,error:String(error)});}
}
document.body.textContent="MEASURED"+JSON.stringify(results)+"END";
</script>`;

mkdirSync("local/slotcheck", { recursive: true });
const profile = mkdtempSync("local/slotcheck/slots-");
const server = createServer((req, res) => {
  if (req.url === "/measure") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(page);
  } else
    handleDevRequest(req, res, {
      source: true,
      root: process.cwd(),
      dir: "",
      index: join(process.cwd(), "packages/standalone/index.html"),
    });
});
server.listen(8813, "127.0.0.1");
await once(server, "listening");
try {
  const { stdout } = await promisify(execFile)(
    exe,
    [
      "--headless",
      "--no-first-run",
      "--user-data-dir=" + join(process.cwd(), profile),
      "--force-device-scale-factor=" + dpr,
      `--window-size=${Math.ceil(1280 / dpr)},${Math.ceil(960 / dpr)}`,
      "--virtual-time-budget=60000",
      "--dump-dom",
      "http://127.0.0.1:8813/measure",
    ],
    { windowsHide: true, timeout: 180000, maxBuffer: 16 * 1024 * 1024 },
  );
  const rows = JSON.parse(stdout.match(/MEASURED(\[.*?\])END/)?.[1] ?? "[]");
  for (const row of rows) {
    if (row.error) throw Error(row.game + ": " + row.error);
    for (const key of ["saves", "tweaks"]) row[key] = createHash("sha256").update(row[key]).digest("hex");
    console.log(JSON.stringify(row));
  }
  assert.equal(rows.length, games.length * 2);
  for (const row of rows) {
    assert.equal(row.styled, row.mode === "game", row.game);
    assert.ok(row.height >= 85, row.game);
    assert.ok(
      row.sizes.every((size: number) => size >= (row.styled ? 40 : 31)),
      row.game,
    );
    assert.deepEqual(row.spill, [0, 0], row.game);
  }
} finally {
  server.close();
}
