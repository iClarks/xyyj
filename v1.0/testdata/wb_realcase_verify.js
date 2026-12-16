/*
 * 真实验证探针：把真实堰塞体实拍照片喂进平台的完整上传判读管线，
 * 抓取系统真实输出（湖面占比 / 湖面走向 / 堰塞体形态），截图留证。
 * 目的：为逐字稿提供一条"我们真的用系统跑过真实影像"的可核查证据。
 */
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');
const fs=require('fs');
const {spawn}=require('child_process');
const FILE='/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html';
const BASE='/Users/xu/WorkBuddy/2026-12-09-14-41-23/testdata/';
const CASES=[
  {name:'白格堰塞湖·航拍·中新网', file:'实拍基准集5_20261214/01_白格滑坡堰塞湖_航拍_中新网.jpg'},
  {name:'Attabad堰塞湖·前景船只干扰', file:'实拍基准集4_20261214/01_Attabad堰塞湖_合格但前景船只强干扰.jpg'},
  {name:'Hunza滑坡湖·俯视卫星', file:'实拍基准集4_20261214/02_Hunza滑坡湖_俯视_2010.jpg'},
  {name:'Hebgen滑坡坝·1959地震', file:'实拍基准集4_20261214/06_Hebgen滑坡坝_1959地震滑坡.jpg'},
];
const PORT=9399;
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--window-size=1440,1000','--user-data-dir=/tmp/wbtest/rv'+Date.now(),'about:blank'],{stdio:'ignore'});
  let targets=null;
  for(let i=0;i<20;i++){await new Promise(r=>setTimeout(r,1000));try{targets=JSON.parse(await get('http://127.0.0.1:'+PORT+'/json'));break;}catch(e){}}
  if(!targets)throw new Error('chrome devtools not up');
  const ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  let id=0;const pend={};
  function send(m,pa){return new Promise(res=>{const i=++id;pend[i]=res;ws.send(JSON.stringify({id:i,method:m,params:pa}));});}
  ws.on('message',m=>{const d=JSON.parse(m);if(d.id&&pend[d.id]){pend[d.id](d.result);delete pend[d.id];}});
  await new Promise(r=>ws.on('open',r));
  await send('Runtime.enable');await send('Page.enable');
  await send('Page.navigate',{url:'file://'+encodeURI(FILE)});
  await new Promise(r=>setTimeout(r,4000));
  const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r.exceptionDetails?'EXC:'+JSON.stringify(r.exceptionDetails).slice(0,200):r.result.value;};

  // 隔离：禁用云写，清零本地照片缓存，避免历史照片回填污染
  await ev("(function(){window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};try{localStorage.removeItem('dam_photo_v1');}catch(e){}return 1;})()");

  const results=[];
  for(const c of CASES){
    const buf=fs.readFileSync(BASE+c.file);
    const dataUrl='data:image/jpeg;base64,'+buf.toString('base64');
    // 注入并直接调用平台自己的 daLoadPhoto 管线
    await ev("window.__inject=" + JSON.stringify(dataUrl));
    await ev("(function(){daLoadPhoto(window.__inject);return 1;})()");
    await new Promise(r=>setTimeout(r,1500));
    const out=await ev(`(function(){
      var g=daPhoto&&daPhoto.geom;
      return JSON.stringify({
        water: g?g.waterPct:null,
        axis: g?g.axisTxt:null,
        dam:  g?g.damTxt:null,
        status: document.getElementById('photoStatus')?document.getElementById('photoStatus').textContent:'',
        prWater: document.getElementById('prWater').textContent,
        prAxis: document.getElementById('prAxis').textContent,
        prDam: document.getElementById('prDam').textContent,
        mode: daMode
      });
    })()`);
    results.push({case:c.name, file:c.file, out:JSON.parse(out)});
    // 切到判读卡视图并滚动到判读结果处截图留证
    await ev("switchView('photo')");
    await new Promise(r=>setTimeout(r,300));
    await ev("(function(){var e=document.getElementById('prWater');if(e&&e.scrollIntoView){e.scrollIntoView({block:'center'});}return 1;})()");
    await new Promise(r=>setTimeout(r,400));
    const shot=await send('Page.captureScreenshot',{format:'png'});
    const shotPath=BASE+'realcase_'+CASES.indexOf(c)+'_'+c.name.split('·')[0]+'.png';
    fs.writeFileSync(shotPath,Buffer.from(shot.data,'base64'));
    results[results.length-1].shot=shotPath;
  }
  console.log(JSON.stringify(results,null,2));
  ws.close();ch.kill();process.exit(0);
}
main().catch(e=>{console.error('ERR',e);process.exit(2);});
