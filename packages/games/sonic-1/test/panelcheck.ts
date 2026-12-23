// Run with a Chromium executable, or with "serve" to open the page in any browser and read the
// result from it. Check real game observations on the standalone panel surface, at second-screen
// and desktop sizes.
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, mkdtempSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { once } from "node:events";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { localPath } from "../../shared/localdata.ts";
const exe = process.argv[2];
if (!exe || !process.argv[3]) throw Error("Pass a Chromium executable and the samples.json from bot/sweep.ts");
const samples = JSON.parse(readFileSync(process.argv[3], "utf8"));
const page = `<!doctype html><meta charset=utf-8><div id="host"></div>
<script type="module">
import {pagePanels,statusRows} from "/packages/games/sonic-1/pagepanels.ts";
import {PanelFeed} from "/packages/standalone/panelfeed.ts";
import {surfaceSize} from "/packages/standalone/panelpage.ts";
const host=document.querySelector("#host");
const samples=${JSON.stringify(samples)};
const result=[];
for(const size of ["1280x960","800x600"]){
 const feed=new PanelFeed(host,()=>pagePanels,surfaceSize(new URLSearchParams({size}),{},1),{},()=>{});
 for(const [frame,views] of samples.entries()){
 feed.receive({kind:"views",game:"sonic-1",title:"Sonic",frame,views:{act:views,gameStyle:null}});
 const body=host.querySelector(".pp-body");
 const fits=el=>el.scrollHeight<=el.clientHeight+1 && el.scrollWidth<=el.clientWidth+1;
 feed.surface.choose("status");
 const status=fits(body)&&fits(body.firstElementChild)&&body.textContent.includes(views.name)
 &&statusRows(views).every(([label,value])=>body.textContent.includes(label+value));
 feed.surface.choose("map");
 const canvas=body.querySelector("canvas");
 const pixels=canvas?.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;
 let gold=0,white=0,ground=0;
 if(pixels)for(let i=0;i<pixels.length;i+=4){
 if(pixels[i]===255&&pixels[i+1]===213&&pixels[i+2]===54)gold++;
 if(pixels[i]===255&&pixels[i+1]===255&&pixels[i+2]===255)white++;
 if(pixels[i]===86&&pixels[i+1]===216&&pixels[i+2]===179)ground++;
 }
 const air=views.air===null?!body.textContent.includes("Air"):body.textContent.includes("Air "+views.air+" s");
 result.push({size,frame,name:views.name,status,gold,white,ground,air,map:fits(body)&&air&&gold>0&&white>0&&ground>0});
 }
}
document.body.textContent="MEASURED"+JSON.stringify(result)+"END";
</script>`;
const dir = localPath("sonic-1-panels");
mkdirSync(dir, { recursive: true });
const profile = mkdtempSync(join(dir, "profile-"));
console.log("Disposable profile", profile);
const server = createServer((req, res) => {
  if (req.url === "/measure" && req.headers.host === "127.0.0.1:8815") {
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
server.listen(8815, "127.0.0.1");
await once(server, "listening");
if (exe === "serve") {
  console.log("Open http://127.0.0.1:8815/measure; each row needs status and map true. Stop with Ctrl+C.");
  await new Promise(() => {});
}
try {
  const { stdout } = await promisify(execFile)(
    exe,
    [
      "--headless",
      "--no-first-run",
      "--user-data-dir=" + profile,
      "--virtual-time-budget=5000",
      "--dump-dom",
      "http://127.0.0.1:8815/measure",
    ],
    { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 90000 },
  );
  const results = stdout.match(/MEASURED(\[.*?\])END/)?.[1];
  if (!results) throw Error("Browser did not finish the panel checks");
  const rows = JSON.parse(results);
  const failed = rows.filter((row: { status: boolean; map: boolean }) => !row.status || !row.map);
  console.log(rows.length, "panel pairs,", failed.length, "failed", failed.slice(0, 4));
  if (!samples.length || rows.length !== samples.length * 2 || failed.length) throw Error("Second screen check failed");
} finally {
  server.close();
}
