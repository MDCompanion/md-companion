// Run with a Chromium executable: node packages/games/phantasy-star-4/test/partycheck.ts <browser> [--shot=<name>]
// Lays out the Party panel as the Duo's bottom screen shows it (1280 x 960 device pixels at the app's pixel
// ratio), for Phantasy Star IV and for Phantasy Star II (which shares the cards), in the Game and the
// Standard look, with one, two, three and five members and in battle, and measures each card from the
// layout: every piece of a member sits beside the next (no gap wider than a letter or two), cards are one
// height whatever the party's size, and nothing is clipped. The look is read from each game from power-on;
// the party's figures are made up. With --shot, also writes a picture of two and of five members.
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
import type { GameModule } from "../../../machine/src/game.ts";
import { captureLook } from "../../../../tools/dev/styleguide.ts";

const exe = process.argv[2];
if (!exe) throw Error("Pass the path of a Chromium browser");
const shot = process.argv.find((a) => a.startsWith("--shot="))?.slice("--shot=".length);

const looks: Record<string, unknown> = {};
for (const id of ["phantasy-star-4", "phantasy-star-2"]) {
  const found = findGames().find((g) => g.known.game.id === id);
  if (!found) throw Error(`No ${id} ROM found (local/config.json)`);
  const { STYLE_GUIDE } = (await import(`../../${id}/companion/styleguide.ts`)) as { STYLE_GUIDE: StyleGuideData };
  looks[id] = captureLook(found.known.game as GameModule, new Uint8Array(readFileSync(found.path)), STYLE_GUIDE.presses);
}

// Made-up figures at the widest the cards carry (three-digit points, a long "Next"), one member poisoned
// and one down in the five, so the conditions' marks are seen too.
const member = (name: string, level: number, extra = {}) => ({
  name,
  level,
  hp: 248,
  hpMax: 312,
  tp: 96,
  tpMax: 136,
  next: 15200,
  poisoned: false,
  down: false,
  ...extra,
});
const five = [
  member("Chaz", 34),
  member("Rune", 36, { poisoned: true }),
  member("Hahn", 33),
  member("Rika", 35, { down: true, hp: 0 }),
  member("Gryz", 34),
];
const parties = { 1: five.slice(0, 1), 2: five.slice(0, 2), 3: five.slice(0, 3), 5: five };
const enemies = [
  { name: "Bio Plant", hp: 140, hpMax: 300 },
  { name: "Sand Worm", hp: 0, hpMax: 220 },
];
const DPR = 2.25;

const page = `<!doctype html><meta charset=utf-8><style>body{margin:0;display:flex}#host,#host2{flex:none}</style><div id="host"></div><div id="host2"></div>
<script type="module">
import {pagePanels as ps4} from "/packages/games/phantasy-star-4/companion/pagepanels.ts";
import {pagePanels as ps2} from "/packages/games/phantasy-star-2/companion/pagepanels.ts";
import {PanelFeed} from "/packages/standalone/panelfeed.ts";
import {surfaceSize} from "/packages/standalone/panelpage.ts";
const looks=${JSON.stringify(looks)};
const parties=${JSON.stringify(parties)};
const enemies=${JSON.stringify(enemies)};
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const dpr=window.devicePixelRatio;
const R=(e)=>e&&e.offsetParent?e.getBoundingClientRect():null;
const show=async(host,game,mode,n,battle,width=1280)=>{
 host.replaceChildren();
 localStorage.setItem("sfp."+game+".panelStyle",mode);
 const feed=window.lastFeed=new PanelFeed(host,()=>game==="phantasy-star-4"?ps4:ps2,surfaceSize(new URLSearchParams("size="+width+"x"+960+"&mm=14.02"),{width:innerWidth,height:innerHeight},dpr),{},()=>{});
 const views={party:parties[n],gameStyle:looks[game],...(battle?{enemies}:{})};
 feed.receive({kind:"views",session:"s",game,title:game,frame:1,views});
 feed.surface.choose("party",false);
 await wait(300);feed.surface.redraw();await wait(300);
 return host.querySelector(".pp-body");
};
const measure=(body)=>{
 const px=(v)=>Math.round(v*dpr);
 // Across, the letters' extent; down, the line's box (a Range's height is the font's, taller than its line).
 const ink=(e)=>{if(!e||!e.offsetParent)return null;const r=document.createRange();r.selectNodeContents(e);const b=r.getBoundingClientRect(),l=e.getBoundingClientRect();return b.width?{left:b.left,right:b.right,top:l.top,bottom:l.bottom}:null;};
 return [...body.querySelectorAll(".ps4-party .card:not(.foe)")].map(card=>{
  const c=R(card);
  const parts={name:ink(card.querySelector(".who b")),level:ink(card.querySelector(".who small")),hp:R(card.querySelector(".bar.hp")),tp:R(card.querySelector(".bar.tp")),next:ink(card.querySelector(".next"))};
  const got=Object.entries(parts).filter(([,r])=>r);
  // The names' column is one for the whole party, so its lines reach the bars: measured below.
  const textRight=Math.max(...got.filter(([k])=>!/^(hp|tp)$/.test(k)).map(([,r])=>r.right));
  const box=(k,r)=>/^(hp|tp)$/.test(k)||!parts.hp||r.left>parts.hp.left?r:{left:r.left,top:r.top,bottom:r.bottom,right:Math.max(r.right,parts.hp.left)};
  const apart=(a,b)=>Math.hypot(Math.max(0,Math.max(a.left,b.left)-Math.min(a.right,b.right)),Math.max(0,Math.max(a.top,b.top)-Math.min(a.bottom,b.bottom)));
  // The widest step needed to walk from any piece to every other through pieces closer than it: one block when small.
  let reach=0;const seen=new Set([got[0][0]]);
  while(seen.size<got.length){let best=Infinity,pick="";for(const [k,r] of got)if(!seen.has(k))for(const [j,o] of got)if(seen.has(j)){const d=apart(box(k,r),box(j,o));if(d<best){best=d;pick=k;}}reach=Math.max(reach,best);seen.add(pick);}
  const cut=[...card.querySelectorAll("*")].filter(e=>e.offsetParent&&e.textContent.trim()&&getComputedStyle(e).overflow!=="visible"&&e.scrollWidth>e.clientWidth+1&&!e.classList.contains("bar")).map(e=>e.textContent.trim());
  const inside=got.filter(([,r])=>!(r.top>=c.top-1&&r.bottom<=c.bottom+1&&r.left>=c.left-1&&r.right<=c.right+1)).map(([k,r])=>k+":"+px(r.bottom-c.bottom));
  return {h:px(c.height),reach:px(reach),cut,inside,level:card.querySelector(".who small")?.textContent??"",hpLeft:px(parts.hp.left-c.left),textRight:px(textRight-c.left),empty:px(c.bottom-Math.max(...got.map(([,r])=>r.bottom)))};
 });
};
const result=[];
// The full bottom screen, and a 600-pixel column (wide enough to keep the cards' wide layout, narrow
// enough for Phantasy Star II's own narrow-column rules).
for(const game of ["phantasy-star-4","phantasy-star-2"])for(const mode of ["game","standard"])for(const [width,battle] of [[1280,false],[1280,true],[600,false]])for(const n of [1,2,3,5]){
 const body=await show(document.querySelector("#host"),game,mode,n,battle,width);
 result.push({game:game.slice(-1),mode,width,battle,n,cards:measure(body),overflow:[body.scrollWidth-body.clientWidth,body.scrollHeight-body.clientHeight]});
}
// A member cured of poison: the names' column narrows again to the widest line left, as wide as a
// fresh page with no condition.
{const host=document.querySelector("#host"),body=await show(host,"phantasy-star-4","game",2,false);
 const before=measure(body)[0].hpLeft;
 lastFeed.receive({kind:"views",session:"s",game:"phantasy-star-4",title:"phantasy-star-4",frame:2,views:{party:parties[2].map(m=>({...m,poisoned:false})),gameStyle:looks["phantasy-star-4"]}});
 await wait(300);
 const after=measure(body)[0].hpLeft;
 const fresh=measure(await show(host,"phantasy-star-4","game",1,false))[0].hpLeft;
 result.push({game:"cured",before,after,fresh});}
document.body.textContent="MEASURED"+JSON.stringify(result)+"END";
</script>`;

// Two and five members side by side in the Game look, at the Duo's size.
const picture = page.replace(
  /const result=\[\];[\s\S]*END";/,
  `await show(document.querySelector("#host"),"phantasy-star-4","game",2,false);await show(document.querySelector("#host2"),"phantasy-star-4","game",5,false);`,
);

const dir = localPath("phantasy-star-4-panels");
mkdirSync(dir, { recursive: true });
const profile = mkdtempSync(join(dir, "profile-"));
console.log("Disposable profile", profile);
const server = createServer((req, res) => {
  if (req.headers.host === "127.0.0.1:8814" && (req.url === "/measure" || req.url === "/picture")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(req.url === "/measure" ? page : picture);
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
const browser = (args: string[], width: number, timeout: number) =>
  promisify(execFile)(
    exe,
    [
      "--headless",
      "--no-first-run",
      "--user-data-dir=" + profile,
      `--force-device-scale-factor=${DPR}`,
      `--window-size=${width},${Math.ceil(960 / DPR)}`,
      ...args,
    ],
    { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout },
  );
try {
  const { stdout } = await browser(
    ["--virtual-time-budget=60000", "--dump-dom", "http://127.0.0.1:8814/measure"],
    Math.ceil(1280 / DPR),
    180000,
  );
  const results = stdout.match(/MEASURED(\[.*?\])END/)?.[1];
  if (!results) throw Error("Browser did not finish the party checks");
  type Card = { h: number; reach: number; hpLeft: number; textRight: number; cut: string[]; inside: string[] };
  const all = JSON.parse(results) as { game: string; before?: number; after?: number; fresh?: number }[];
  const cured = all.find((r) => r.game === "cured")!;
  console.log("cured", JSON.stringify(cured));
  const rows = all.filter((r) => r.game !== "cured") as unknown as {
    game: string;
    mode: string;
    width: number;
    battle: boolean;
    n: number;
    cards: Card[];
    overflow: number[];
  }[];
  for (const row of rows) console.log(JSON.stringify(row));
  const bad: string[] = [];
  for (const row of rows) {
    const at = `${row.game} ${row.mode} ${row.width} ${row.battle ? "battle" : "map"} ${row.n}`;
    if (row.cards.length !== row.n) bad.push(`${at}: ${row.cards.length} cards`);
    if (row.overflow.some((o) => o > 0)) bad.push(`${at}: the panel overflows`);
    for (const c of row.cards) if (c.cut.length || c.inside.length) bad.push(`${at}: clipped ${[...c.cut, ...c.inside].join(",")}`);
    if (!row.battle) {
      // Outside battle: one block, every piece within 40 device pixels (a Size 4 letter cell and a bit) of the rest,
      // and every member's bars starting at one place.
      for (const c of row.cards) if (c.reach > 40) bad.push(`${at}: a piece ${c.reach} px from the rest`);
      if (new Set(row.cards.map((c) => c.hpLeft)).size > 1) bad.push(`${at}: the bars start at ${row.cards.map((c) => c.hpLeft)}`);
      const widest = Math.max(...row.cards.map((c) => c.textRight));
      if (row.cards[0]!.hpLeft - widest > 40) bad.push(`${at}: the bars ${row.cards[0]!.hpLeft - widest} px from the widest line`);
      // One height whatever the party's size: the same as with five members.
      const fiveH = rows.find((r) => r.game === row.game && r.mode === row.mode && r.width === row.width && !r.battle && r.n === 5)!
        .cards[0]!.h;
      if (row.cards.some((c) => Math.abs(c.h - fiveH) > 1)) bad.push(`${at}: cards ${row.cards[0]!.h} px tall, ${fiveH} with five`);
    }
  }
  if (!(cured.after! < cured.before! && Math.abs(cured.after! - cured.fresh!) <= 1))
    bad.push(`cured: bars at ${cured.after} px, ${cured.fresh} fresh, ${cured.before} poisoned`);
  console.log(bad.length ? `FAILED\n${bad.join("\n")}` : "Party check passed");
  if (shot)
    await browser(
      ["--virtual-time-budget=8000", `--screenshot=${join(dir, `${shot}.png`)}`, "http://127.0.0.1:8814/picture"],
      Math.ceil(2560 / DPR),
      60000,
    );
  if (bad.length) process.exitCode = 1;
} finally {
  server.close();
}
