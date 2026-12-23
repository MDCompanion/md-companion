// Real observer and panel surface on the documented menu and Shure routes.
// Give a Chromium executable, the directory containing the two shop positions and
// optionally --preview. All pictures and browser profiles stay under local storage.
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, mkdtempSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { once } from "node:events";
import { decodeState } from "../../../machine/src/state.ts";
import { Genesis, buttonMask, type MachineState } from "../../../machine/src/genesis.ts";
import type { HookEvent } from "../../../companion-kit/src/memory/source.ts";
import { handleDevRequest } from "../../../standalone/cli/serve.ts";
import { localPath } from "../../shared/localdata.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { artPictureFromEvent } from "../../shared/artmap.ts";
import { observeCompanion, pagePanels } from "../companion/pagepanels.ts";
import { climb } from "./climb.ts";

const [exe, shops] = process.argv.slice(2);
if (!exe || !shops) throw Error("Give a Chromium path and the shop fixture directory");
const rom = new Uint8Array(readFileSync(findGames().find((g) => g.known.game.id === game.id)!.path));
const samples: Record<string, unknown> = {};
const pictures: Record<string, string> = {};
for (const name of ["battle", "shure", "armor", "weapon"]) {
  const m = new Genesis(rom, { sound: true, render: true });
  const shop = name === "armor" || name === "weapon";
  const path = shop ? join(shops, "ps2-" + name + ".state") : localPath("states/phantasy-star-2/ps2_" + name + ".state");
  m.restore(decodeState(new Uint8Array(readFileSync(path))) as MachineState);
  const events: HookEvent[] = [];
  const observer = await observeCompanion({
    rom,
    store: { get: async () => null, set: async () => {}, keys: async () => [] },
    now: () => 0,
  });
  const watch = game.watch!(m, {
    push: (kind, fields, data) => events.push({ kind, fields, data: Uint8Array.from(data ?? []), frame: m.frame }),
  });
  function after() {
    watch.afterFrame();
    for (const e of events) {
      const pic = artPictureFromEvent(e);
      if (pic) pictures[pic.key] = Buffer.from(pic.bytes).toString("base64");
    }
    if (events.length || m.frame % 4 === 0) observer.take(m.frame, m.ram.slice(), events.splice(0));
    if (m.frame % 15 === 0) observer.views();
  }
  function input(...cmds: string[]) {
    for (const b of cmds)
      for (let i = 0; i < (b === "wait" ? 210 : 42); i++) {
        m.setButtons(0, i < 4 && b !== "wait" ? buttonMask(b) : 0);
        m.runFrame();
        after();
      }
  }
  function take(key: string) {
    observer.take(m.frame, m.ram.slice(), []);
    const v = observer.views();
    samples[key] = v;
    console.log(key, v.shop?.id, v.technique?.name, v.journey?.links.length, !!v.gameStyle);
  }
  if (shop) {
    input("wait");
    for (let i = 0; i < 6; i++) {
      take(name + i);
      input("Down");
    }
    input("B");
    take("closed");
  } else if (name === "battle") {
    input("wait", "Down", "C", "C", "C", "Right", "C");
    take("fire");
    input("B");
    take("orders");
  } else {
    input("C", "Down", "Down", "C", "Down", "C");
    take("heal");
    input("B", "B", "B");
    take("walk");
    climb(m, rom, after);
    // Give the art watcher time to finish after the fade and palette cycling.
    input("wait");
    take("landing");
    if (observer.views().goal) throw Error("Unexpected story guidance");
    const guidance = pagePanels.displaySettings!.find((s) => s.label === "Guidance")!;
    guidance.changed?.("next");
    if (!observer.views().goal) throw Error("No guidance on request");
    guidance.changed?.("off");
    observer.take(m.frame, null, [{ kind: "jump", frame: m.frame, fields: {}, data: new Uint8Array() }]);
    if (observer.views().journey || observer.views().goal) throw Error("Stale journey or guidance");
  }
}
const page = `<!doctype html><meta charset=utf-8><style>body{margin:0;background:#131524} #host{height:100vh}</style><div id=host></div>
<script>window.onerror=m=>document.body.append("ERROR "+m);window.onunhandledrejection=e=>document.body.append("ERROR "+e.reason)</script>
<script type="module">
import {pagePanels} from "/packages/games/phantasy-star-2/companion/pagepanels.ts";
import {PanelFeed} from "/packages/standalone/panelfeed.ts";
import {surfaceSize} from "/packages/standalone/panelpage.ts";
import {rememberArtPicture} from "/packages/games/shared/artmap.ts";
const samples=${JSON.stringify(samples)},pics=${JSON.stringify(pictures)};
for(const [key,bytes] of Object.entries(pics))rememberArtPicture(key,Uint8Array.from(atob(bytes),c=>c.charCodeAt(0)));
const shot=new URLSearchParams(location.search).get("shot"),host=document.querySelector("#host"),errors=[];
let count=0;
for(const theme of shot?["game"]:["standard","game"]){
localStorage.setItem("sfp.phantasy-star-2.panelStyle",theme);
for(const size of shot?["1280x960"]:["1280x960","800x600","400x650"]){
const feed=new PanelFeed(host,()=>pagePanels,surfaceSize(new URLSearchParams({size}),{},1),{},()=>{});
let frame=0; if(shot)feed.receive({kind:"views",game:"phantasy-star-2",title:"Phantasy Star II",frame:++frame,views:samples.orders});
for(const key of shot?[shot]:["fire","orders","heal","walk",...Object.keys(samples).filter(k=>/^(armor|weapon)/.test(k)),"closed","landing"]){
const v=samples[key];
feed.receive({kind:"views",game:"phantasy-star-2",title:"Phantasy Star II",frame:++frame,views:v});
await document.fonts.ready;
const body=host.querySelector(".pp-body");
if(key==="landing"){
const b=body.querySelector(".ps2-walk");
if(b){b.click();body.querySelectorAll(".ps2-route button")[2]?.click()}
}
await new Promise(r=>setTimeout(r,35));
const shop=body.querySelector(".ps2-shop"),tech=body.querySelector(".ps2-tech");
const ok=/^(armor|weapon)/.test(key)?shop&&body.textContent.includes(v.shop.name):key==="heal"||key==="fire"?tech&&body.textContent.includes(v.technique.name):key==="landing"?body.textContent.includes("A to 2F")&&body.querySelector(".ps2-route canvas")?.width>300:!tech&&!shop;
const overflow=[body,...body.querySelectorAll(".ps2-tech,.ps2-shop,.shop-head,.shop-member,.ps2-route,nav")].filter(el=>el.scrollWidth>el.clientWidth+2||el.scrollHeight>el.clientHeight+2);
const game=!!host.querySelector("[data-gs-scale]");
if(!ok||overflow.length||game!==(theme==="game"))errors.push({theme,size,key,ok:!!ok,game,overflow:overflow.map(e=>e.className),text:body.textContent.slice(0,92)});
count++;
}
}}
document.body.append("MEASURED"+JSON.stringify({count,errors})+"END");
</script>`;
const dir = localPath("shots/psii-panels");
mkdirSync(dir, { recursive: true });
const server = createServer((req, res) => {
  if (req.url?.startsWith("/measure") && req.headers.host === "127.0.0.1:8816") {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(page);
  } else
    handleDevRequest(req, res, {
      source: true,
      root: process.cwd(),
      dir: "",
      index: join(process.cwd(), "packages/standalone/index.html"),
    });
});
server.listen(8816, "127.0.0.1");
try {
  await once(server, "listening");
  for (const shot of process.argv.includes("--preview") ? ["armor4", "heal", "fire", "landing", ""] : [""]) {
    const profile = mkdtempSync(join(dir, "profile-"));
    const args = [
      "--headless",
      "--no-first-run",
      "--user-data-dir=" + profile,
      "--hide-scrollbars",
      "--virtual-time-budget=9000",
      "--dump-dom",
      "--window-size=1280,960",
    ];
    if (shot) args.push("--screenshot=" + join(dir, shot + ".png"));
    args.push("http://127.0.0.1:8816/measure" + (shot ? "?shot=" + shot : ""));
    const { stdout } = await promisify(execFile)(exe, args, { windowsHide: true, timeout: 50000, maxBuffer: 16 * 1024 * 1024 });
    const result = stdout.match(/MEASURED(\{.*?\})END/)?.[1];
    if (!result) throw Error(stdout.match(/ERROR [^<]+/g)?.at(-1) ?? "Missing results");
    const { count, errors } = JSON.parse(result);
    console.log(shot || "Layouts", count, errors.length, errors.slice(0, 3));
    if (errors.length || (!shot && count !== 108)) process.exitCode = 1;
  }
} finally {
  server.close();
}
