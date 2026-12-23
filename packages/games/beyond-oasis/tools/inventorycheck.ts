// Draw the live item, weapon and earned-spirit decisions from real machine observations.
// Usage: node packages/games/beyond-oasis/tools/inventorycheck.ts <Chromium> [output directory]
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { decodeState } from "../../../machine/src/state.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { localPath, ROOT } from "../../shared/localdata.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { openCompanion } from "../companion.ts";
import { game } from "../module.ts";
import { machineFor, play } from "./positions.ts";
import type { OasisViews } from "../panels.ts";

const [exe, output] = process.argv.slice(2);
const found = findGames().find((g) => g.known.game.id === "beyond-oasis");
if (!exe || !found) throw new Error("Supply Chromium and configure the cartridge");
const rom = cartridgeImage(new Uint8Array(readFileSync(found.path)));
function example(position: string, buttons: string[]): OasisViews {
  const m = machineFor(rom);
  m.restore(decodeState(new Uint8Array(readFileSync(localPath(`states/beyond-oasis/${position}.state`)))) as MachineState);
  const logic = openCompanion({ rom, kept: {}, keep() {} });
  const watch = game.watch!(m, {
    push(kind, fields, data) {
      logic.event?.({ frame: m.frame, kind, fields, data: Uint8Array.from(data ?? []) });
    },
  });
  watch.afterFrame();
  logic.observe(m.ram, m.frame);
  for (const button of buttons) {
    if (button === "reopen") {
      for (let n = 0; n < 20 && logic.observe(m.ram, m.frame).inventory?.menu !== "items"; n++) {
        play(m, [
          [3, "Z"],
          [18, ""],
        ]);
        watch.afterFrame();
      }
      continue;
    }
    if (button === "wait") {
      play(m, [[200, ""]]);
      watch.afterFrame();
      continue;
    }
    play(m, [
      [3, button],
      [18, ""],
    ]);
    watch.afterFrame();
  }
  return logic.observe(m.ram, m.frame);
}
const item = example("fight", ["Z", "Down"]);
const both = example("fight", ["Z", "B", "wait", "reopen", "Up", "Right", "Right"]);
if (!both.inventory?.dyttoHealAvailable || both.inventory.selected !== 14) throw Error("Missing combined recovery selection");
const weapon = example("spirit", ["Y", "Right", "Right"]);
const spirits = example("spirit", []);
if (item.inventory?.menu !== "items" || weapon.inventory?.menu !== "weapons" || !spirits.status?.spirit || !item.gameStyle)
  throw new Error("Missing real inventory, spirit, or theme view");

const html = `<!doctype html><meta charset=utf-8>
<style>*{box-sizing:border-box}body{margin:0;background:#080c13}section{transform-origin:0 0}</style>
<body><script type="module">
import { PanelSurface, surfaceSize } from "/packages/standalone/panelpage.ts"
import { pagePanels } from "/packages/games/beyond-oasis/companion/pagepanels.ts"
const samples=[["items",${JSON.stringify(item)}],["items",${JSON.stringify(weapon)}],["spirits",${JSON.stringify(spirits)}],["items",${JSON.stringify(both)}]]
const q=new URLSearchParams(location.search), shot=q.has("shot"), checks=[],bad=[]
for(const mode of shot?[q.get("theme")]:["standard","game"]) for(const width of shot?[Number(q.get("width"))]:[1280,600]) {
 localStorage.setItem("sfp.beyond-oasis.panelStyle",mode)
 const options={...pagePanels,panels:[...pagePanels.panels,{id:"saves",title:"Saves"},{id:"tweaks",title:"Tweaks"}]}
 for(const [index,[id,views]] of samples.entries()){
  if(shot&&Number(q.get("shot"))!==index)continue
  const host=document.createElement("section"); document.body.append(host)
  const size={...surfaceSize(new URLSearchParams(),{width:1280,height:960},1),width}
  const surface=new PanelSurface(host,()=>options,size)
  const draw=()=>surface.update({kind:"views",game:"beyond-oasis",title:"Beyond Oasis",frame:1,views})
  draw();surface.choose(id);await document.fonts.ready;await new Promise(done=>setTimeout(done,100));draw()
  const box=host.querySelector(".oasis"), scale=host.firstChild.dataset.gsScale
  if(!box||!box.classList.contains(id))bad.push([mode,width,index,"wrong panel"])
  if(mode==="game"&&!scale)bad.push([mode,width,index,"theme not applied"])
  const overflow=[box,...box.querySelectorAll("div,span,section")].filter(el=>el.scrollWidth>el.clientWidth+2&&el.clientWidth>0)
  if(overflow.length)bad.push([mode,width,index,"horizontal",overflow.map(e=>[e.className,e.scrollWidth-e.clientWidth])])
  const excess=box.scrollHeight-box.clientHeight
  if(width===1280&&excess>3)bad.push([mode,width,index,"vertical",excess])
  checks.push([mode,width,index,scale,excess])
  if(!shot)host.remove()
 }
}
if(!shot)document.body.textContent="RESULT"+JSON.stringify({checks,bad})+"END"
</script>`;
const profile = mkdtempSync(join(ROOT, "local", "inventory-preview-"));
const server = createServer((req, res) => {
  if (req.headers.host !== "127.0.0.1:8814") return res.writeHead(403).end();
  if (req.url?.startsWith("/measure")) return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
  handleDevRequest(req, res, { source: true, root: ROOT, dir: "", index: join(ROOT, "packages/standalone/index.html") });
});
server.listen(8814, "127.0.0.1");
await once(server, "listening");
const run = async (args: string[], query = "") =>
  promisify(execFile)(
    exe,
    [
      "--headless",
      "--no-first-run",
      "--disable-background-networking",
      "--user-data-dir=" + profile,
      "--virtual-time-budget=6000",
      ...args,
      "http://127.0.0.1:8814/measure" + query,
    ],
    { windowsHide: true, timeout: 90000 },
  );
try {
  const { stdout } = await run(["--dump-dom"]);
  const result = stdout.match(/RESULT(\{.*?\})END/)?.[1];
  if (!result) throw new Error("Panel layout check did not finish");
  console.log(result);
  if (JSON.parse(result).bad.length) process.exitCode = 1;
  if (output) {
    mkdirSync(output, { recursive: true });
    for (const theme of ["standard", "game"]) {
      for (const [width, indices] of [
        [1280, [0, 1, 2, 3]],
        [600, [0]],
      ] as const) {
        for (const index of indices) {
          const name = `${["items", "weapons", "spirits", "combined"][index]}-${theme}-${width}.png`;
          await run(
            ["--window-size=" + (width === 1280 ? "1280,960" : "600,960"), "--hide-scrollbars", "--screenshot=" + resolve(output, name)],
            `?shot=${index}&theme=${theme}&width=${width}`,
          );
        }
      }
    }
  }
} finally {
  server.close();
  server.closeAllConnections();
}
