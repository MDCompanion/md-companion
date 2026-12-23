// Run with a Chromium executable. Check real game observations on the
// standalone panel surface, including the second screen's separate map cache.
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, mkdtempSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { once } from "node:events";
import { decodeState } from "../../../machine/src/state.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { localPath } from "../../shared/localdata.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { opening, stretch } from "../bot/opening.ts";
import { recallArtPicture } from "../../shared/artmap.ts";
import { pagePanels } from "../companion/pagepanels.ts";

const exe = process.argv[2];
if (!exe) throw Error("Pass the path of a Chromium browser");
const rom = new Uint8Array(readFileSync(findGames().find((g) => g.known.game.id === game.id)!.path));

const samples = [];
for (let n = 1; n <= 4; n++) {
  const m = new Genesis(rom);
  const obs = await pagePanels.observe!({
    rom,
    now: () => 0,
    store: {
      async get() {
        return null;
      },
      async keys() {
        return [];
      },
      async set() {},
    },
  });
  const watcher = game.watch!(m, {
    push(kind, fields, data) {
      obs.take(m.frame, m.ram, [{ kind, fields, data: Uint8Array.from(data ?? []), frame: m.frame }]);
    },
  });

  for (const [frames, b] of [...opening(n), ...stretch(n)]) {
    m.setButtons(0, buttonMask(b));
    for (let j = 0; j < frames; j++) {
      m.runFrame();
      watcher.afterFrame();
    }
  }
  await Promise.resolve();
  obs.take(m.frame, m.ram, []);
  const views = obs.views();
  if (!views.gameStyle || !views.stored || views.level !== n) throw Error("Missing level " + n);
  samples.push({ views, bytes: Buffer.from(recallArtPicture(views.key)!).toString("base64") });
}
const stateDir = process.argv[3];
const positions = [];
if (stateDir && !stateDir.startsWith("--")) {
  const m = new Genesis(rom);
  const obs = await pagePanels.observe!({
    rom,
    now: () => 0,
    store: {
      async get() {
        return null;
      },
      async keys() {
        return [];
      },
      async set() {},
    },
  });
  for (const filename of ["level-1.state", "level-1.state", "level-2.state", "level-3.state", "level-4.state", "temple-shop.state"]) {
    m.restore(decodeState(readFileSync(join(stateDir, filename))) as ReturnType<Genesis["snapshot"]>);
    obs.take(m.frame, m.ram, [{ kind: "jump", fields: {}, frame: m.frame, data: new Uint8Array() }]);
    const watcher = game.watch!(m, {
      push(kind, fields, data) {
        obs.take(m.frame, m.ram, [{ kind, fields, data: Uint8Array.from(data ?? []), frame: m.frame }]);
      },
    });
    for (let i = 0; i < 60; i++) {
      m.runFrame();
      watcher.afterFrame();
    }
    obs.take(m.frame, m.ram, []);
    positions.push(obs.views());
  }
  if (
    positions
      .slice(0, 5)
      .map((v) => v.level)
      .join(",") !== "1,1,2,3,4" ||
    !positions[5].shop
  )
    throw Error("Saved positions did not report the expected scenes");
}
const page = `<!doctype html><meta charset=utf-8><div id="host"></div>
<script>window.addEventListener("error",e=>document.body.append("ERROR "+e.message));window.addEventListener("unhandledrejection",e=>document.body.append("ERROR "+e.reason));</script>
<script type="module">
import {pagePanels} from "/packages/games/gods/companion/pagepanels.ts";
import {PanelFeed} from "/packages/standalone/panelfeed.ts";
import {surfaceSize} from "/packages/standalone/panelpage.ts";
const host=document.querySelector("#host");
const samples=${JSON.stringify(samples)};
const positions=${JSON.stringify(positions)};
const result=[];
for(const size of ["1280x960","800x600","600x960"])for(const mode of ["standard","game"]){localStorage.setItem("sfp.gods.panelStyle",mode);
 let data;
 const feed=new PanelFeed(host,()=>pagePanels,surfaceSize(new URLSearchParams({size}),{},1),
 {storeFor:()=>({get:async()=>data})},()=>{});
 for(const {views,bytes} of samples){
  data=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0));
  feed.receive({kind:"views",game:"gods",title:"Gods",frame:views.level,views});
  const body=host.querySelector(".pp-body");
  const fits=()=>body.scrollHeight<=body.clientHeight+1 && body.scrollWidth<=body.clientWidth+1;
  feed.surface.choose("status");
  const status=fits() && body.textContent.includes("Level "+views.level) &&
    body.textContent.includes("Spare lives "+views.lives) && body.querySelector("progress")?.value===views.energy;
  feed.surface.choose("goals");
  const count=()=>body.querySelectorAll(".godsClue").length;
  const worlds=()=>body.querySelectorAll(".godsWorlds button");
  const replay=()=>body.querySelector(".godsGoals > button");
  const hidden=fits() && count()===0 && worlds().length===3 &&
    [...worlds()].every((b,i)=>b.textContent==="World "+views.level+"-"+(i+1));
  worlds()[1].click();
  const single=count()===1 && body.querySelector(".godsClues strong").textContent==="World "+views.level+"-2";
  feed.receive({kind:"views",game:"gods",title:"Gods",frame:views.level+1,views});
  const retained=count()===1;
  worlds()[2].click();
  const switched=count()===1 && body.querySelector(".godsClues strong").textContent==="World "+views.level+"-3";
  replay().click();
  const replayOverflow=[body.scrollWidth-body.clientWidth,body.scrollHeight-body.clientHeight];
  const all=count()===3 && body.textContent.includes("World "+views.level+"-3") &&
    fits() &&
    [...body.querySelectorAll(".godsClues strong")].every((heading,i)=>heading.textContent==="World "+views.level+"-"+(i+1));
  replay().click();
  const closed=count()===0;
  const goals=hidden&&single&&retained&&switched&&all&&closed;
 feed.surface.choose("map");
  await new Promise(resolve=>setTimeout(resolve,30));
  const canvas=body.querySelector("canvas");
  const pixels=canvas?.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;
  let gold=0,white=0;
  if(pixels)for(let i=0;i<pixels.length;i+=4){
    if(pixels[i]===255&&pixels[i+1]===224&&pixels[i+2]===130)gold++;
    if(pixels[i]===255&&pixels[i+1]===255&&pixels[i+2]===255)white++;
  }
  result.push({size,mode,n:views.level,goals,replayOverflow,status:status&&goals,gold,white,overflow:[body.scrollWidth-body.clientWidth,body.scrollHeight-body.clientHeight],map:fits()&&gold>0&&white>0});
 }
 if(positions.length){
  feed.surface.choose("goals");
  let reset=true,previous;
  for(const [i,views] of positions.entries()){
   feed.receive({kind:"views",game:"gods",title:"Gods",frame:100+i,views});
   if(i<5){
    const current=host.querySelector(".godsGoals");
    reset&&=host.querySelectorAll(".godsClue").length===0 && (i!==1||current===previous);
    previous=current;
    const select= i===2 ? host.querySelector(".godsGoals > button") : host.querySelector(".godsWorlds button");
    select.click();
    reset&&=host.querySelectorAll(".godsClue").length===(i===2 ? 3 : 1);
   }else{
    feed.surface.choose("status");
    const t=host.querySelector(".pp-body").textContent;
    reset&&=t.includes("Shop")&&t.includes("Gold "+views.gold)&&
      (views.price===null||(t.includes("Price "+views.price)&&
        t.includes(views.price>views.gold?"Need "+(views.price-views.gold):"Left "+(views.gold-views.price))));
   }
  }
  if(!reset)throw Error("Saved-position Goals or shop check failed "+size+" "+mode);
 }
}
document.body.textContent="MEASURED"+JSON.stringify(result)+"END";
</script>`;
const dir = localPath("gods-panels");
mkdirSync(dir, { recursive: true });
const profile = mkdtempSync(join(dir, "profile-"));
console.log("Disposable profile", profile);
const server = createServer((req, res) => {
  if ((req.url === "/measure" || req.url?.startsWith("/preview")) && req.headers.host === "127.0.0.1:8814") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(
      req.url?.startsWith("/preview")
        ? page
            .replace(
              "const result=[];",
              `const s=samples[0],data=Uint8Array.from(atob(s.bytes),c=>c.charCodeAt(0));const standard=new URLSearchParams(location.search).has("standard"),size=standard?"800x600":"1280x960";host.style.cssText=standard?"width:800px;height:600px;transform:scale(.5);transform-origin:top left":"width:1280px;height:960px;transform:scale(.3125);transform-origin:top left";document.body.style.cssText="margin:0;overflow:hidden";localStorage.setItem("sfp.gods.panelStyle",standard?"standard":"game");const preview=new PanelFeed(host,()=>pagePanels,surfaceSize(new URLSearchParams({size}),{},1),{storeFor:()=>({get:async()=>data})},()=>{});preview.receive({kind:"views",game:"gods",title:"gods",frame:1,views:s.views});preview.surface.choose("goals");if(!standard)document.querySelector(".godsWorlds button").click();`,
            )
            .split("for(const size")[0] + "</script>"
        : page,
    );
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
try {
  const { stdout } = await promisify(execFile)(
    exe,
    [
      "--headless",
      "--no-first-run",
      "--user-data-dir=" + profile,
      "--virtual-time-budget=5000",
      "--dump-dom",
      "http://127.0.0.1:8814/measure",
    ],
    { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 90000 },
  );
  const results = stdout.match(/MEASURED(\[.*?\])END/)?.[1];
  if (!results) throw Error("Browser did not finish the panel checks: " + (stdout.match(/ERROR [^<]+/g)?.at(-1) ?? stdout.slice(-500)));
  console.log("Panel layouts:", JSON.parse(results).length, "saved position sequences:", positions.length ? 6 : 0);

  if (JSON.parse(results).length !== 24 || JSON.parse(results).some((row: { status: boolean; map: boolean }) => !row.status || !row.map))
    throw Error(
      "Second screen check failed: " +
        JSON.stringify(JSON.parse(results).filter((row: { status: boolean; map: boolean }) => !row.status || !row.map)),
    );
  if (process.argv.includes("--preview"))
    for (const standard of [false, true])
      await promisify(execFile)(
        exe,
        [
          "--headless",
          "--no-first-run",
          "--user-data-dir=" + profile,
          "--virtual-time-budget=3000",
          "--window-size=400,300",
          "--screenshot=" + join(dir, standard ? "preview-standard.png" : "preview.png"),
          "http://127.0.0.1:8814/preview" + (standard ? "?standard" : ""),
        ],
        { windowsHide: true, timeout: 60000 },
      );
} finally {
  server.close();
}
