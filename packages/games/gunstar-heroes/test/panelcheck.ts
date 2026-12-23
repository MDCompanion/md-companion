// Pass a Chromium executable to check the two-pad readings on the standalone panel surface.
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, mkdtempSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { once } from "node:events";
import { Genesis } from "../../../machine/src/genesis.ts";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { localPath } from "../../shared/localdata.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { select, enter, advancePair } from "../bot/opening.ts";
import { pagePanels } from "../companion/pagepanels.ts";

const exe = process.argv[2];
if (!exe) throw Error("Pass the path of a Chromium browser");
const rom = new Uint8Array(readFileSync(findGames().find((g) => g.known.game.id === game.id)!.path));

const samples = [];
const base = new Genesis(rom);
select(base, "both");
const menu = base.snapshot();
for (let n = 1; n <= 4; n++) {
  const m = new Genesis(rom);
  m.restore(menu);
  enter(m, n);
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

  for (let i = 0; i < (n === 3 ? 810 : 1600); i++) {
    advancePair(m, n, i);
    watcher.afterFrame();
    if (n === 3 && i === 799) {
      obs.take(m.frame, m.ram, []);
      samples.push(obs.views());
    }
  }
  obs.take(m.frame, m.ram, []);
  samples.push(obs.views());
}
const page = `<!doctype html><meta charset=utf-8><div id="host"></div>
<script type="module">
import {pagePanels} from "/packages/games/gunstar-heroes/companion/pagepanels.ts";
import {PanelFeed} from "/packages/standalone/panelfeed.ts";
import {surfaceSize} from "/packages/standalone/panelpage.ts";
const host=document.querySelector("#host");
const samples=${JSON.stringify(samples)};
const result=[];
for(const size of ["1280x960","800x600","600x960"])for(const mode of ["standard","game"]){localStorage.setItem("sfp.gunstar-heroes.panelStyle",mode);
 const feed=new PanelFeed(host,()=>pagePanels,surfaceSize(new URLSearchParams({size}),{},1),{},()=>{});
 for(const views of samples){
  const {player,map}=views;
  feed.receive({kind:"views",game:"gunstar-heroes",title:"Gunstar Heroes",frame:player.stage,views});
  const body=host.querySelector(".pp-body");
  const fits=()=>body.scrollHeight<=body.clientHeight+1 && body.scrollWidth<=body.clientWidth+1;
  feed.surface.choose("status");
  const figures=[...body.querySelectorAll("b")].map(b=>b.textContent).join(",");
  const status=fits() && body.textContent.includes("Stage "+player.stage) &&
    body.textContent.includes("Player 2 vitality") &&
    figures===(player.firstOut ? String(player.second) : [player.vitality,player.second].join(","));
  feed.surface.choose("goals");
 const goals=fits()&&body.textContent.includes("Golden Silver");
 feed.surface.choose("map");
  const canvas=body.querySelector("canvas");
  const panel=map.on?!!canvas&&canvas.width>0&&body.textContent.includes("P1"):
   !canvas&&body.textContent.includes(player.stage===2?"loops":"columns");
  const ok=panel&&fits();let board=true;if(player.stage===4){feed.receive({kind:"views",game:"gunstar-heroes",title:"Gunstar Heroes",frame:5,views:{...views,square:13}});feed.surface.choose("map");board=fits()&&body.querySelectorAll(".board>div").length===19&&body.querySelector("[aria-current=step]")?.textContent==="No gun";}
  result.push({size,mode,board,n:player.stage,figures,goals,basic:status,style:!!views.gameStyle,status:status&&goals&&!!views.gameStyle,map:ok&&board,overflow:[body.scrollWidth-body.clientWidth,body.scrollHeight-body.clientHeight]});
 }
}
document.body.textContent="MEASURED"+JSON.stringify(result)+"END";
</script>`;
const dir = localPath("gunstar-heroes-panels");
mkdirSync(dir, { recursive: true });
const profile = mkdtempSync(join(dir, "profile-"));
console.log("Disposable profile", profile);
const server = createServer((req, res) => {
  if ((req.url === "/measure" || req.url === "/preview") && req.headers.host === "127.0.0.1:8814") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(
      req.url === "/preview"
        ? page
            .replace(
              "const result=[];",
              `const s=samples[0];host.style.cssText="width:1280px;height:960px;transform:scale(.3125);transform-origin:top left";document.body.style.cssText="margin:0;overflow:hidden";localStorage.setItem("sfp.gunstar-heroes.panelStyle","game");const preview=new PanelFeed(host,()=>pagePanels,surfaceSize(new URLSearchParams({size:"1280x960"}),{},1),{},()=>{});preview.receive({kind:"views",game:"gunstar-heroes",title:"gunstar-heroes",frame:1,views:s});preview.surface.choose("status");`,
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
  if (!results) throw Error("Browser did not finish the panel checks");
  console.log(results);

  if (JSON.parse(results).length !== 30 || JSON.parse(results).some((row: { status: boolean; map: boolean }) => !row.status || !row.map))
    throw Error("Second screen check failed");
  if (process.argv.includes("--preview"))
    await promisify(execFile)(
      exe,
      [
        "--headless",
        "--no-first-run",
        "--user-data-dir=" + profile,
        "--virtual-time-budget=3000",
        "--window-size=400,300",
        "--screenshot=" + join(dir, "preview.png"),
        "http://127.0.0.1:8814/preview",
      ],
      { windowsHide: true, timeout: 60000 },
    );
} finally {
  server.close();
}
