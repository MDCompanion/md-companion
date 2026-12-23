// Usage: node packages/games/crusader-of-centy/tools/partnerscheck.ts <Chromium> [output directory]
// Real console style. Synthetic party observations for comparing known and unseen pairs.
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { ROOT } from "../../shared/localdata.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { captureLook } from "../../../../tools/dev/styleguide.ts";
import { STYLE_GUIDE } from "../companion/styleguide.ts";
import { game } from "../module.ts";
import { openCompanion } from "../animals.ts";
const [exe, output] = process.argv.slice(2);
const found = findGames().find((g) => g.known.game.id === game.id);
if (!exe || !found) throw Error("Supply Chromium and configure the cartridge");
const rom = cartridgeImage(new Uint8Array(readFileSync(found.path)));
const gameStyle = captureLook(game, rom, STYLE_GUIDE.presses);
const logic = openCompanion({ rom, kept: {}, keep() {} });
function sample(a: number, b: number, cursor = 0) {
  const r = new Uint8Array(65536),
    v = new DataView(r.buffer);
  v.setUint16(0xfe60, 8);
  v.setUint16(0xac00, cursor ? 0 : 1);
  v.setUint16(0xfe76, 1);
  v.setUint32(
    0xfe6e,
    [6, 7, 8, 10].filter((id) => id !== a && id !== b).reduce((n, id) => n | (1 << id), 7),
  );
  v.setUint16(0xfe72, a);
  v.setUint16(0xfe74, b);
  v.setUint16(0xb648, cursor);
  logic.observe(r);
  return { ...logic.observe(r), gameStyle };
}
const first = sample(6, 0);
sample(7, 8);
sample(8, 10);
sample(7, 10);
logic.event!({ kind: "panel_refresh", fields: { animals: "1" }, frame: 0, data: new Uint8Array(0) });
const compare = sample(7, 10, 8),
  unknown = sample(7, 10, 6);
if (compare.choices.length !== 2 || unknown.choices.length) throw Error("Comparison mismatch");

const html = `<!doctype html><meta charset=utf-8>
<style>*{box-sizing:border-box}body{margin:0;background:#080c13}section{transform-origin:0 0}</style>
<body><script>window.onerror=m=>document.body.textContent="Error "+m;window.onunhandledrejection=e=>document.body.textContent="Rejected "+e.reason;</script><script type="module">
import { PanelSurface, surfaceSize } from "/packages/standalone/panelpage.ts"
import { pagePanels } from "/packages/games/crusader-of-centy/companion/pagepanels.ts"
const samples=[["partners",${JSON.stringify(compare)}],["partners",${JSON.stringify(first)}],["partners",${JSON.stringify(unknown)}]]
const q=new URLSearchParams(location.search), shot=q.has("shot"), checks=[],bad=[]
for(const mode of shot?[q.get("theme")]:["standard","game"]) for(const width of shot?[Number(q.get("width"))]:[1280,600]) {
 localStorage.setItem("sfp.crusader-of-centy.panelStyle",mode)
 const options={...pagePanels,panels:[...pagePanels.panels,{id:"saves",title:"Saves"}]}
 for(const [index,[id,views]] of samples.entries()){
  if(shot&&Number(q.get("shot"))!==index)continue
  const host=document.createElement("section"); document.body.append(host)
  const size={...surfaceSize(new URLSearchParams(),{width:1280,height:960},1),width}
  const surface=new PanelSurface(host,()=>options,size)
  const draw=()=>surface.update({kind:"views",game:"crusader-of-centy",title:"Crusader of Centy",frame:1,views})
  draw();surface.choose(id);await document.fonts.ready;await new Promise(done=>setTimeout(done,100));draw()
  const box=host.querySelector(".centy"), scale=host.firstChild.dataset.gsScale
  if(!box||!box.classList.contains("centy"))bad.push([mode,width,index,"wrong panel"])
  if(mode==="game"&&!scale)bad.push([mode,width,index,"theme not applied"])
  const overflow=[box,...box.querySelectorAll("div,span,section")].filter(el=>el.scrollWidth>el.clientWidth+2&&el.clientWidth>0)
  if(overflow.length)bad.push([mode,width,index,"horizontal",overflow.map(e=>[e.className,e.scrollWidth-e.clientWidth])])
  const excess=box.scrollHeight-box.clientHeight
  if(width===1280&&excess>3)bad.push([mode,width,index,"vertical",excess])
  checks.push([mode,width,index,scale,excess,[...new Set([...box.querySelectorAll("*")].map(e=>getComputedStyle(e).fontSize))],[...host.querySelectorAll("button")].map(e=>[e.offsetWidth,e.offsetHeight])])
  if(!shot)host.remove()
 }
}
if(!shot)document.body.textContent="RESULT"+JSON.stringify({checks,bad})+"END"
</script>`;
const profile = mkdtempSync(join(ROOT, "local", "partner-preview-"));
const server = createServer((req, res) => {
  if (req.headers.host !== "127.0.0.1:8815") return res.writeHead(403).end();
  if (req.url?.startsWith("/measure")) return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
  handleDevRequest(req, res, { source: true, root: ROOT, dir: "", index: join(ROOT, "packages/standalone/index.html") });
});
server.listen(8815, "127.0.0.1");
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
      "http://127.0.0.1:8815/measure" + query,
    ],
    { windowsHide: true, timeout: 90000 },
  );
try {
  const { stdout } = await run(["--dump-dom"]);
  const result = stdout.match(/RESULT(\{.*?\})END/)?.[1];
  if (!result) console.log(stdout.slice(0, 560));
  if (!result) throw new Error("Panel layout check did not finish");
  console.log(result);
  if (JSON.parse(result).bad.length) process.exitCode = 1;
  if (output) {
    mkdirSync(output, { recursive: true });
    for (const theme of ["standard", "game"]) {
      for (const [width, indices] of [
        [1280, [0, 1, 2]],
        [600, [0]],
      ] as const) {
        for (const index of indices) {
          const name = `${["compare", "first", "unknown"][index]}-${theme}-${width}.png`;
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
