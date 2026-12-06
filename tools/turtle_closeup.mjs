// 海龟划水特写：冻结咬钩状态，只推进动画相位，裁切生物区域放大拼成序列。
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import sharp from "sharp";
import { FISH } from "../src/config.js";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9347;
const URL = "http://127.0.0.1:5174/?dev=1";
const OUT = process.argv[2] || "output/turtle_closeup.png";
const chrome = spawn(CHROME, ["--headless=new","--disable-gpu","--no-sandbox",
  `--remote-debugging-port=${PORT}`,`--user-data-dir=/tmp/cdp-profile-turtle-${Date.now()}`,
  "--window-size=430,900","--hide-scrollbars",URL],{stdio:"ignore"});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getWs(){for(let i=0;i<40;i++){try{const t=await(await fetch(`http://127.0.0.1:${PORT}/json`)).json();const p=t.find(x=>x.type==="page");if(p)return p.webSocketDebuggerUrl;}catch{}await sleep(250);}throw new Error("no cdp");}
const ws=new WebSocket(await getWs());await new Promise(r=>ws.addEventListener("open",r,{once:true}));
let id=0;const pend=new Map();ws.addEventListener("message",e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id)}});
const send=(method,params={})=>new Promise(r=>{const n=++id;pend.set(n,r);ws.send(JSON.stringify({id:n,method,params}))});
const ev=x=>send("Runtime.evaluate",{expression:x,awaitPromise:true,returnByValue:true});
await send("Page.enable");await sleep(3500);

const def=FISH.find(f=>f.id==="turtle");
await ev(`(()=>{const g=window.__game;const ids=${JSON.stringify(FISH.map(f=>f.id))};
  g.save.caught={};for(const k of ids)g.save.caught[k]=1;
  g.update=function(){};g.screen="sea";g.view="under";g.phase="tug";
  g.hook={x:215,y:470,angle:0};g.descentCam=g.fishWorldScroll();g.fish=[];
  g.tug={progress:35,stage:"reel",dip:0};g.holding=false;g.popup=null;
  g.hooked=${JSON.stringify(def)};g.hookedHeadRight=true;
  return 1;})()`);
const PHASES=[0.0,0.7,1.4,2.1,2.8,3.5];
const frames=[];
for(const ph of PHASES){
  await ev(`(()=>{const g=window.__game;g.time=${ph};g.phase="tug";g.tug={progress:35,stage:"reel",dip:0};g.popup=null;return 1})()`);
  await sleep(160);
  const shot=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});
  const p=`output/.turtle_close_${ph}.png`;
  writeFileSync(p,Buffer.from(shot.result.data,"base64"));
  frames.push(p);
}
// 裁切生物区域（画面中 215,470 附近）放大
const cropW=190,cropH=150,cx=215,cy=472;
const tiles=[];
for(const p of frames){
  const tile=await sharp(p).extract({left:cx-cropW/2,top:cy-cropH/2,width:cropW,height:cropH})
    .resize(500,395,{fit:"fill"}).png().toBuffer();
  tiles.push({input:tile,left:tiles.length*500,top:0});
}
await sharp({create:{width:500*tiles.length,height:395,channels:4,background:"#0b1830"}})
  .composite(tiles).png().toFile(OUT);
console.log("saved",OUT);
ws.close();chrome.kill("SIGTERM");process.exit(0);
