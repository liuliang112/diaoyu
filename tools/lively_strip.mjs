// 灵动度序列：冻结咬钩状态与位置，只推进 g.time（形变/特效都依赖 this.time），
// 每款生物截 4 个相位拼成一行，直观看出身体/尾巴/触手/火焰是否在动。
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { FISH } from "../src/config.js";

const CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT=9345, URL="http://127.0.0.1:5174/?dev=1";
const OUT=process.argv[2]||"output/lively_strip.png";
const chrome=spawn(CHROME,["--headless=new","--disable-gpu","--no-sandbox",
  `--remote-debugging-port=${PORT}`,`--user-data-dir=/tmp/cdp-profile-lively-${Date.now()}`,
  "--window-size=430,900","--hide-scrollbars",URL],{stdio:"ignore"});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getWs(){for(let i=0;i<40;i++){try{const t=await(await fetch(`http://127.0.0.1:${PORT}/json`)).json();const p=t.find(x=>x.type==="page");if(p)return p.webSocketDebuggerUrl;}catch{}await sleep(250);}throw new Error("no cdp");}
const ws=new WebSocket(await getWs());await new Promise(r=>ws.addEventListener("open",r,{once:true}));
let id=0;const pend=new Map();ws.addEventListener("message",e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id)}});
const send=(method,params={})=>new Promise(r=>{const n=++id;pend.set(n,r);ws.send(JSON.stringify({id:n,method,params}))});
const ev=x=>send("Runtime.evaluate",{expression:x,awaitPromise:true,returnByValue:true});
await send("Page.enable");await sleep(3500);

await ev(`(()=>{const g=window.__game;
  const ids=${JSON.stringify(FISH.map(f=>f.id))};g.save.caught={};for(const k of ids)g.save.caught[k]=1;
  g.update=function(){}; // 冻结状态推进
  g.screen="sea";g.view="under";g.phase="tug";
  g.hook={x:215,y:470,angle:0};g.descentCam=g.fishWorldScroll();g.fish=[];
  g.tug={progress:35,stage:"reel",dip:0};g.holding=false;g.popup=null;
  return 1;})()`);

const targets=["sunfins","coralkirin","turtle","duskserpent","midnightwhale","kraken"];
const PHASES=[0.2,1.0,1.8,2.6];
const rows=[];
for(const id of targets){
  const def=FISH.find(f=>f.id===id);
  await ev(`(()=>{const g=window.__game;const def=${JSON.stringify(def)};
    g.hooked=def;g.hookedHeadRight=true;g.phase="tug";
    g.tug={progress:35,stage:"reel",dip:0};g.hook={x:215,y:470,angle:0};g.popup=null;return 1;})()`);
  const row=[];
  for(const ph of PHASES){
    await ev(`(()=>{const g=window.__game;g.time=${ph};return 1})()`);
    await sleep(150);
    const shot=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});
    const p=`output/.lively_${id}_${ph}.png`;
    writeFileSync(p,Buffer.from(shot.result.data,"base64"));
    row.push(p);
  }
  rows.push({id,name:def.name,frames:row});
  console.log("row",def.name,"done");
}

const sharp=(await import("sharp")).default;
const cropW=430, cropH=420, y0=190, cellW=300;
const outH=Math.round(cropH*(cellW/cropW));
const labelH=28, cellH=outH+labelH;
const W=cellW*PHASES.length, H=cellH*rows.length;
const comps=[];
for(let r=0;r<rows.length;r++){
  for(let c=0;c<rows[r].frames.length;c++){
    const tile=await sharp(rows[r].frames[c]).extract({left:0,top:y0,width:cropW,height:cropH}).resize(cellW,outH).png().toBuffer();
    comps.push({input:tile,left:c*cellW,top:r*cellH+labelH});
  }
}
await sharp({create:{width:W,height:H,channels:4,background:"#0b1830"}}).composite(comps).png().toFile(OUT);
console.log("saved",OUT,W+"x"+H);
ws.close();chrome.kill("SIGTERM");process.exit(0);
