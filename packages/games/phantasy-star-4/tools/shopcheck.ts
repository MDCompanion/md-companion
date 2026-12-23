// Headless Duo layout check. Pass a Chromium executable and optionally a PNG path
// for a single paired preview. Serve only the panel views and the source modules.
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { promisify } from "node:util";
import { buttonMask, Genesis, type MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { localPath } from "../../shared/localdata.ts";
import { PS4PanelObserver, watch } from "../artmap.ts";
import { loadRom, ROOT } from "./sweep.ts";

const [exe, preview] = process.argv.slice(2);
const rom = loadRom();
if (!rom || !exe) throw Error("Supply a Chromium path and configure the US cartridge");
const examples = [];
for (const name of ["krup-weapon", "krup-item"]) {
  const machine = new Genesis(rom, { sound: true });
  machine.restore(decodeState(new Uint8Array(readFileSync(localPath("states/phantasy-star-4/" + name + ".state")))) as MachineState);
  const observer = await PS4PanelObserver.open(rom, null);
  let refresh = -1;
  const watcher = watch(machine, {
    holding: false,
    push(kind, fields, data) {
      if (kind === "panel_refresh") refresh = machine.frame;
      observer.take(machine.frame, null, [{ kind, fields, frame: machine.frame, data: Uint8Array.from(data ?? []) }]);
    },
  });
  for (let i = 0; i < 95; i++) {
    machine.runFrame();
    watcher.afterFrame();
  }
  observer.take(machine.frame, machine.ram, []);
  const { shop, gameStyle } = observer.views();
  if (!shop || !gameStyle || !shop.colours) throw Error("Missing shop, palette or window font");
  examples.push({ shop, gameStyle });
  const row = machine.ram[0xeca0];
  machine.setButtons(0, buttonMask("Down"));
  for (let i = 0; i < 10 && machine.ram[0xeca0] === row; i++) {
    machine.runFrame();
    watcher.afterFrame();
  }
  observer.take(machine.frame, machine.ram, []);
  const moved = observer.views().shop;
  if (machine.ram[0xeca0] === row || refresh !== machine.frame || !moved || moved.id === shop.id)
    throw Error("Shop did not refresh on the cursor frame");
  console.log(name, "row", row, "to", machine.ram[0xeca0], "refresh on frame", refresh);
}
const html = `<!doctype html><meta charset=utf-8>
<style>*{box-sizing:border-box}body{margin:0;background:#080c13;display:flex;transform-origin:0 0}section{flex:none}</style>
<body><script type=module>
import { PanelSurface,surfaceSize } from "/packages/standalone/panelpage.ts"
import { pagePanels } from "/packages/games/phantasy-star-4/companion/pagepanels.ts"
const [weapon,item]=${JSON.stringify(examples)}
const preview=location.hash, checks=[], bad=[]
if(preview)document.body.style.transform="scale(0.3125)"
for(const mode of preview?["game"]:["standard","game"])for(const width of preview?[1280]:[1280,600]){
 localStorage.setItem("sfp.phantasy-star-4.panelStyle",mode)
 const options={...pagePanels,panels:[...pagePanels.panels,{id:"saves",title:"Saves"},{id:"tweaks",title:"Tweaks"}]}
 for(const views of [weapon,item]){
 const el=document.createElement("section")
 document.body.append(el)
 const surface=new PanelSurface(el,()=>options,{...surfaceSize(new URLSearchParams(),{width:1280,height:960},1),width})
 const rows=weapon.shop.members
 const samples=preview||views===item?[views]:[views,...[1,2,3,4,5].map(n=>({...weapon,shop:{...weapon.shop,members:Array.from({length:n},(_,i)=>rows[i%4])}}))]
 if(!preview&&views===weapon){
   const changes=["STR","MNT","AGI","ATK","DEF","MDF"].map(stat=>({stat,now:123,after:101,difference:-22}))
   samples.push({...weapon,shop:{...weapon.shop,members:Array.from({length:5},()=>({...rows[2],changes}))}})
 }
 for(const v of samples){
 const draw=()=>surface.update({kind:"views",game:"phantasy-star-4",title:"Game",frame:1,views:v})
 draw()
 await new Promise(done=>setTimeout(done,60))
 await document.fonts.ready
 draw()
 const box=el.querySelector(".ps4-shop")
 const overflow=[box,...box.querySelectorAll("div"),el.querySelector(".pp-tabs")].filter(e=>e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1)
 if(width===1280&&overflow.length)bad.push([mode,v.shop.members.length,overflow.map(e=>[e.className,e.scrollWidth-e.clientWidth,e.scrollHeight-e.clientHeight])])
 const scale=el.firstChild.dataset.gsScale
 if(mode==="game"&&!scale)bad.push("Missing game font")
 checks.push([mode,width,scale,overflow.length])
 }
 if(!preview)el.remove()
 }
}
if(!preview)document.body.textContent="RESULT"+JSON.stringify({count:checks.length,scales:[...new Set(checks.map(c=>c[2]))],bad:bad.slice(0,3)})+"END"
</script>`;
const dir = join(ROOT, "local");
mkdirSync(dir, { recursive: true });
const profile = mkdtempSync(join(dir, "shop-preview-"));
const server = createServer((req, res) => {
  if (req.headers.host !== "127.0.0.1:8813") return res.writeHead(403).end();
  if (req.url === "/measure") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
  handleDevRequest(req, res, { source: true, root: ROOT, dir: "", index: join(ROOT, "packages/standalone/index.html") });
});
server.listen(8813, "127.0.0.1");
await once(server, "listening");
try {
  const { stdout } = await promisify(execFile)(
    exe,
    [
      "--headless",
      "--no-first-run",
      "--disable-background-networking",
      "--user-data-dir=" + profile,
      "--virtual-time-budget=6000",
      ...(preview ? ["--window-size=800,300", "--hide-scrollbars", "--screenshot=" + preview] : ["--dump-dom"]),
      "http://127.0.0.1:8813/measure" + (preview ? "#preview" : ""),
    ],
    { windowsHide: true, timeout: 90000 },
  );
  if (!preview) {
    const result = stdout.match(/RESULT(\{.*?\})END/)?.[1];
    if (!result) throw Error("Panel check did not finish");
    console.log(result);
    if (JSON.parse(result).bad.length) process.exitCode = 1;
  }
} finally {
  server.close();
  server.closeAllConnections();
}
