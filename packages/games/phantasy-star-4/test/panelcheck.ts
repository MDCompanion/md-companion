// Run with a Chromium executable: node packages/games/phantasy-star-4/test/panelcheck.ts <browser> [--game=<id>] [--preview]
// Measures the shared Saves and Tweaks pages and the panel row as a game (Phantasy Star IV unless named)
// shows them on the Duo's bottom screen (1280 x 960 device pixels at the app's pixel ratio), in the Game
// and the Standard look: the letters' Sizes in device pixels, the slots' columns and slots a page, and
// every clipped row or name. The look is read from the game itself from power-on, as the style guide
// page reads it.
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, mkdtempSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { once } from "node:events";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { localPath } from "../../shared/localdata.ts";
import { findGames } from "../../library.ts";
import type { StyleGuideData } from "../../shared/panelstyle.ts";
import { captureLook } from "../../../../tools/dev/styleguide.ts";

const exe = process.argv[2];
if (!exe) throw Error("Pass the path of a Chromium browser");
const id = process.argv.find((a) => a.startsWith("--game="))?.slice("--game=".length) ?? "phantasy-star-4";
if (!/^[a-z0-9-]+$/.test(id)) throw Error("--game=<id>");
const found = findGames().find((g) => g.known.game.id === id);
if (!found) throw Error(`No ROM found for ${id} (local/config.json)`);
const module = found.known.game;
const { STYLE_GUIDE } = (await import(`../../${id}/companion/styleguide.ts`)) as { STYLE_GUIDE: StyleGuideData };
const look = captureLook(module, new Uint8Array(readFileSync(found.path)), STYLE_GUIDE.presses, STYLE_GUIDE.sound);

// The game page's Tweaks as it sends them: the game's own, each at its normal value.
const tweaks = (module.houseRules ?? []).map((r) => ({
  id: r.id,
  label: r.label,
  value: "off",
  choices: [
    { value: "off", label: r.normal },
    { value: "on", label: r.changed },
    ...(r.more ?? []).map((m) => ({ value: m.value, label: m.label })),
  ],
  refused: false,
}));
// Typical: every slot saved today, yesterday or earlier this year, the newest a two-digit slot.
// Longest: dates from another year among them. Alone: one save, in slot 11, the current slot. Last
// year: every save from another year, the current slot the newest of them (the longest current bar).
const now = new Date();
const ages = [now.getTime(), now.getTime() - 86400000, new Date(now.getFullYear(), 0, 28, 21, 27).getTime()];
const lastYear = (day: number) => new Date(now.getFullYear() - 1, 10, day, 21, 27).getTime();
const slotSets: Record<string, { current: number; slots: { slot: number; savedAt: number | null; thumb: boolean }[] }> = {
  typical: {
    current: 0,
    slots: Array.from({ length: 12 }, (_, n) => ({ slot: n, savedAt: n === 11 ? ages[0]! : ages[2 - (n % 3)]!, thumb: false })),
  },
  longest: {
    current: 0,
    slots: Array.from({ length: 12 }, (_, n) => ({
      slot: n,
      savedAt: n === 11 ? ages[0]! : n % 2 ? lastYear(28) : ages[n % 3]!,
      thumb: false,
    })),
  },
  alone: { current: 11, slots: Array.from({ length: 12 }, (_, n) => ({ slot: n, savedAt: n === 11 ? ages[0]! : null, thumb: false })) },
  lastyear: { current: 11, slots: Array.from({ length: 12 }, (_, n) => ({ slot: n, savedAt: lastYear(1 + n), thumb: false })) },
};
const DPR = 2.25;

const page = `<!doctype html><meta charset=utf-8><style>body{margin:0}</style><div id="host"></div>
<script type="module">
import {pagePanels} from "/packages/games/${id}/companion/pagepanels.ts";
import {PanelFeed} from "/packages/standalone/panelfeed.ts";
import {surfaceSize, addKitStyle} from "/packages/standalone/panelpage.ts";
addKitStyle();
const host=document.querySelector("#host");
const look=${JSON.stringify(look)};
const tweaks=${JSON.stringify(tweaks)};
const slotSets=${JSON.stringify(slotSets)};
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const dpr=window.devicePixelRatio;
const px=(el)=>el?Math.round(parseFloat(getComputedStyle(el).fontSize)*dpr):0;
const clipped=(root)=>[...root.querySelectorAll("*")].filter(e=>e.offsetParent&&e.textContent.trim()&&!e.children.length&&e.scrollWidth>e.clientWidth+1).map(e=>e.textContent.trim().slice(0,24));
// A child that ends past its box's bottom or right edge, where the box hides what overflows.
const outside=(root)=>[...root.querySelectorAll("*")].filter(e=>{if(!e.offsetParent)return false;const p=e.parentElement;if(!p||getComputedStyle(p).overflow==="visible")return false;const a=e.getBoundingClientRect(),b=p.getBoundingClientRect();return a.bottom>b.bottom+1||a.right>b.right+1;}).map(e=>(e.className||e.tagName)+":"+e.textContent.trim().slice(0,20));
const result=[];
for(const set of Object.keys(slotSets))for(const mode of ["game","standard"])for(const undo of [false,true])for(const said of [false,true]){
 const {slots,current}=slotSets[set];
 host.replaceChildren();
 localStorage.setItem("sfp.${id}.panelStyle",mode);
 const feed=new PanelFeed(host,()=>pagePanels,surfaceSize(new URLSearchParams("size=1280x960&mm=14.02"),{width:innerWidth,height:innerHeight},dpr),{hasTweaks:()=>true},()=>{});
 feed.receive({kind:"views",session:"s",game:"${id}",title:"${id}",frame:1,views:{gameStyle:look}});
 feed.receive({kind:"game",session:"s",game:"${id}",title:"${id}",panels:true,ready:true,paused:false,slots,tweaks,slot:current,undo:{load:undo,save:undo}});
 if(said)feed.said={text:"Saved to slot 11",ok:true,at:Date.now()};
 for(const id of ["saves","tweaks"]){
  feed.surface.choose(id,false);
  await wait(300);feed.surface.redraw();await wait(300);
  const body=host.querySelector(".pp-body"),nav=host.querySelector(".pp-nav");
  const grid=body.querySelector(".kit-saves .grid");
  const line=body.querySelector(".kit .line");
  result.push({set,mode,undo,said,id,scale:host.querySelector(".pp-surface")?.dataset.gsScale??"",
   title:px(nav.querySelector(".pp-title")),titleText:nav.querySelector(".pp-title").textContent,
   button:px(body.querySelector(".kit .bar button")),
   slotName:px(grid?.querySelector(".slot span b")),slotDate:px(grid?.querySelector(".slot span span")),
   currentName:px(body.querySelector(".slot.current span b")),
   // The current slot's words stay inside its bar (the bar lets them show past its edge).
   currentSpill:(()=>{const bar=body.querySelector(".slot.current"),w=bar?.querySelector("span");if(!w)return 0;const a=w.getBoundingClientRect(),b=bar.getBoundingClientRect();return Math.round(Math.max(0,a.bottom-b.bottom,b.top-a.top)*dpr);})(),
   tweakName:px(body.querySelector(".tweak span")),tweakButton:px(body.querySelector(".tweak button")),
   slots:grid?grid.querySelectorAll("button").length:0,
   cell:grid?Math.round(grid.querySelector("button")?.getBoundingClientRect().height*dpr):0,
   tweakRows:body.querySelectorAll(".tweak").length,columns:grid?grid.style.gridTemplateColumns.match(/[0-9]+/)?.[0]:"",
   body:Math.round(body.clientHeight*dpr),
   line:line&&line.offsetParent?line.textContent:"",
   overflow:[body.scrollWidth-body.clientWidth,body.scrollHeight-body.clientHeight],
   clipped:[...clipped(body),...clipped(nav)],outside:[...outside(body),...outside(nav)]});
 }
}
document.body.textContent="MEASURED"+JSON.stringify(result)+"END";
</script>`;

const preview = (panel: string) =>
  page
    .replace(
      'for(const set of Object.keys(slotSets))for(const mode of ["game","standard"])for(const undo of [false,true])for(const said of [false,true]){',
      "{const set='typical',mode='game',undo=false,said=false;",
    )
    .replace('for(const id of ["saves","tweaks"]){', `for(const id of ["${panel}"]){`)
    .replace("document.body.textContent=", "void ");

const dir = localPath(`${id}-panels`);
mkdirSync(dir, { recursive: true });
const profile = mkdtempSync(join(dir, "profile-"));
console.log("Disposable profile", profile);
const server = createServer((req, res) => {
  const url = req.url ?? "";
  if (req.headers.host === "127.0.0.1:8814" && (url === "/measure" || url.startsWith("/preview-"))) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(url === "/measure" ? page : preview(url.slice("/preview-".length)));
  } else
    handleDevRequest(req, res, {
      source: true,
      root: process.cwd(),
      dir: "",
      index: join(process.cwd(), "packages/standalone/index.html"),
    });
});
server.listen(8814, "127.0.0.1");
await once(server, "listening");
const browser = (args: string[], timeout: number) =>
  promisify(execFile)(
    exe,
    [
      "--headless",
      "--no-first-run",
      "--user-data-dir=" + profile,
      `--force-device-scale-factor=${DPR}`,
      `--window-size=${Math.ceil(1280 / DPR)},${Math.ceil(960 / DPR)}`,
      ...args,
    ],
    { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout },
  );
try {
  const { stdout } = await browser(["--virtual-time-budget=60000", "--dump-dom", "http://127.0.0.1:8814/measure"], 300000);
  const results = stdout.match(/MEASURED(\[.*?\])END/)?.[1];
  if (!results) throw Error("Browser did not finish the panel checks");
  type Row = {
    set: string;
    mode: string;
    id: string;
    undo: boolean;
    said: boolean;
    columns: string;
    clipped: string[];
    outside: string[];
    overflow: number[];
    currentSpill: number;
  };
  const rows = JSON.parse(results) as Row[];
  for (const row of rows) console.log(JSON.stringify(row));
  const bad = rows
    .filter((r) => r.clipped.length || r.outside.length || r.overflow.some((o) => o > 0) || r.currentSpill > 0)
    .map((r) => `${r.set} ${r.mode} ${r.id} undo ${r.undo} said ${r.said}: clipped`);
  if (rows.length !== Object.keys(slotSets).length * 16) bad.push(`${rows.length} cases measured`);
  // The slots keep their columns whether the undo bar or a result shows.
  for (const r of rows)
    if (
      r.id === "saves" &&
      r.columns !== rows.find((o) => o.id === "saves" && o.set === r.set && o.mode === r.mode && !o.undo && !o.said)!.columns
    )
      bad.push(`${r.set} ${r.mode} undo ${r.undo} said ${r.said}: ${r.columns} columns`);
  if (bad.length) throw Error(`Second screen check failed:\n${bad.join("\n")}`);
  if (process.argv.includes("--preview"))
    for (const panel of ["saves", "tweaks"])
      await browser(
        ["--virtual-time-budget=8000", `--screenshot=${join(dir, `${panel}.png`)}`, `http://127.0.0.1:8814/preview-${panel}`],
        60000,
      );
} finally {
  server.close();
}
