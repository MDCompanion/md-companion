// Run with the project's Electron from the checkout root after factory.ts --out
// to a scratch directory. Supply that directory as the first argument.
// A private page with the player's own Fill sizing, frame renderer and presenter.
const {app,BrowserWindow}=require("electron");
const {resolve,sep}=require("node:path");
const {mkdirSync,readFileSync,writeFileSync}=require("node:fs");
const {stripTypeScriptTypes}=require("node:module");
const dir=resolve(process.argv[2]);
const profile=resolve(dir,"page");
mkdirSync(profile,{recursive:true});
app.setPath("userData",profile);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("force-device-scale-factor","1");
async function picture(){
 const {Genesis}=await import("/packages/machine/src/genesis.ts");
 const {decodeState}=await import("/packages/machine/src/state.ts");
 const {game}=await import("/packages/games/x-men-2/module.ts");
 const {drawWide,wideRenderer}=await import("/packages/wideview/render.ts");
 const {playerDisplay}=await import("/packages/player/display.ts");
 const bytes=async name=>new Uint8Array(await (await fetch(name)).arrayBuffer());
 const machine=new Genesis(await bytes("/rom"),{render:drawWide,sound:true});
 machine.restore(decodeState(await bytes("/state")));
 const wideView=game.wideView(machine);
 const canvas=document.querySelector("canvas");
 const display=playerDisplay({game,state:{machine,wideView},canvas,stage:document.body,
 settings:{view:"fill",zoom:"2",shape:"square"},ctx:canvas.getContext("2d"),
 part:()=>document.createElement("canvas"),query:new URLSearchParams("present=2d"),
 report:new Map(),log:()=>{},placeTouch:()=>{},menuOpen:()=>false,renderMenu:()=>{}});
 display.wantView();
 for(let i=0;i<80;i++){wideView.beforeFrame();machine.runFrame()}
 display.syncCanvas();
 display.showFrame();
 const r=wideRenderer(machine);
 if(!r.mapDrawn||canvas.width<=320||wideView.spriteSet[0]!==2||wideView.spriteSet[1]!==2)throw Error("wide picture or bars missing");
 return [canvas.width,canvas.height,wideView.scene,wideView.spriteEntry[4]+r.left,wideView.spriteEntry[5]+r.top];
}
async function check(){
 const {findGames}=await import("../../library.ts");
 const {localPath}=await import("../../shared/localdata.ts");
 const rom=readFileSync(findGames().find(g=>g.known.game.id==="x-men-2"&&g.identity.support==="supported").path);
 const win=new BrowserWindow({width:1280,height:720,show:false,useContentSize:true,webPreferences:{partition:"factory",backgroundThrottling:false}});
 const origin="https://display.invalid";
 let state;
 win.webContents.session.protocol.handle("https",req=>{
 const url=new URL(req.url);
 if(url.origin!==origin)return new Response("",{status:403});
 const path=url.pathname;
 if(path==="/")return new Response('<!doctype html><body style="margin:0;height:100vh"><canvas style="display:block"></canvas></body>',{headers:{"content-type":"text/html"}});
 if(path==="/rom"||path==="/state")return new Response(path==="/rom"?rom:state);
 const file=resolve("."+path);
 if(!file.startsWith(resolve("packages")+sep)||!file.endsWith(".ts"))return new Response("",{status:404});
 return new Response(stripTypeScriptTypes(readFileSync(file,"utf8")),{headers:{"content-type":"text/javascript"}});
 });
 for(const name of ["siberia-wall-top","factory-outside-2","factory-core"]){
 state=readFileSync(name.startsWith("siberia")?localPath("states/x-men-2/"+name+".state"):resolve(dir,name+".state"));
 await win.loadURL(origin+"/");
 console.log(name,await win.webContents.executeJavaScript("("+picture.toString()+")()"));
 await new Promise(done=>setTimeout(done,150));
 writeFileSync(resolve(dir,name+".png"),(await win.webContents.capturePage()).resize({width:400}).toPNG());
 }
 win.close();
}
setTimeout(()=>app.exit(2),90000);
app.whenReady().then(check).then(()=>app.exit(0)).catch(error=>{console.error(error);app.exit(1)});
