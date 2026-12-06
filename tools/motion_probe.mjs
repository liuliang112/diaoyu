import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { FISH } from "../src/config.js";
const CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT=9341, URL="http://127.0.0.1:5174/?dev=1";
const TAG=process.argv[2]||"before";
const chrome=spawn(CHROME,["--headless=new","--disable-gpu","--no-sandbox",`--remote-debugging-port=${PORT}`,`--user-data-dir=/tmp/cdp-profile-motion-${Date.now()}`,"--window-size=430,900","--hide-scrollbars",URL],{stdio:"ignore"});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getWs(){for(let i=0;i<40;i++){try{const t=await(await fetch(`http://127.0.0.1:${PORT}/json`)).json();const p=t.find(x=>x.type==="page");if(p)return p.webSocketDebuggerUrl;}catch{}await sleep(250);}throw new Error("no cdp");}
const ws=new WebSocket(await getWs());await new Promise(r=>ws.addEventListener("open",r,{once:true}));
let id=0;const pend=new Map();ws.addEventListener("message",e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id)}});
const send=(method,params={})=>new Promise(r=>{const n=++id;pend.set(n,r);ws.send(JSON.stringify({id:n,method,params}))});
const ev=x=>send("Runtime.evaluate",{expression:x,awaitPromise:true,returnByValue:true});
await send("Page.enable");await sleep(3500);
// 全解锁，进入水族馆，覆盖 update 冻结时间推进，手动设 time
await ev(`(()=>{const g=window.__game;const ids=${JSON.stringify(FISH.map(f=>f.id))};g.save.caught={};for(const k of ids)g.save.caught[k]=1;g.screen="farm";g.farmPage=0;g.__origUpdate=g.update;g.update=function(dt){this.time=this.__probeT??this.time};return JSON.stringify({ok:1,screen:g.screen})})()`);
for(const [name,t,page] of [["shallow_a",2.40,0],["shallow_b",2.75,0],["kraken_a",2.40,2],["kraken_b",2.75,2]]){
  await ev(`(()=>{const g=window.__game;g.farmPage=${page};g.__probeT=${t};g.time=${t};g.farmAutoPageT=0;return 1})()`);
  await sleep(320);
  const shot=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});
  writeFileSync(`output/.motion_${TAG}_${name}.png`,Buffer.from(shot.result.data,"base64"));
  console.log(TAG,name,t);
}
ws.close();chrome.kill("SIGTERM");process.exit(0);
