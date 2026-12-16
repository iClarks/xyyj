// v5.1.8 第51轮专项：照片区/分析区分区 + 两期模型形态对比撤除 + 全局函数链完整性
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');const {spawn}=require('child_process');
const FILE='file://'+encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const PORT=9430;
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/wbtest/v518c','--window-size=1440,1200','about:blank'],{stdio:'ignore'});
  let t=null;for(let i=0;i<30;i++){await new Promise(r=>setTimeout(r,1000));try{t=JSON.parse(await get('http://127.0.0.1:'+PORT+'/json'));break;}catch(e){}}
  const ws=new WebSocket(t.find(x=>x.type==='page').webSocketDebuggerUrl);
  let id=0;const pend={};const errs=[];
  function send(m,pa){return new Promise(res=>{const i=++id;pend[i]=res;ws.send(JSON.stringify({id:i,method:m,params:pa}));});}
  ws.on('message',m=>{const d=JSON.parse(m);if(d.id&&pend[d.id]){pend[d.id](d.result);delete pend[d.id];}
    if(d.method==='Runtime.exceptionThrown')errs.push((d.params.exceptionDetails.exception&&d.params.exceptionDetails.exception.description||d.params.exceptionDetails.text).slice(0,120));});
  await new Promise(r=>ws.on('open',r));await send('Runtime.enable');await send('Page.enable');
  await send('Page.navigate',{url:FILE});await new Promise(r=>setTimeout(r,4000));
  const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r.result.value;};
  let pass=0,total=0;const A=(n,ok,x)=>{total++;if(ok)pass++;console.log((ok?'PASS ':'FAIL ')+n+(x&&!ok?' | '+x:''));};
  // 隔离+种子重置
  await ev("(function(){window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};if(typeof DAM_SEED!=='undefined'){damData=JSON.parse(JSON.stringify(DAM_SEED));try{localStorage.setItem(DAM_KEY,JSON.stringify(damData));}catch(e){}rerenderCloudData();}return 1;})()");

  console.log('===== A. 版本 =====');
  A('版本 v5.2.18',(await ev("(document.body.innerText.match(/构建版本 v[\\d.]+/)||[''])[0]"))==='构建版本 v5.2.18');

  console.log('===== B. 形变分析页分区 =====');
  A('照片区分区标题存在',(await ev("document.querySelectorAll('#v-dash .zone-lb').length===2&&(document.querySelectorAll('#v-dash .zone-lb')[0].innerText.indexOf('现场照片区')>=0)"))===true);
  A('分析区分区标题存在',(await ev("document.querySelectorAll('#v-dash .zone-lb')[1].innerText.indexOf('监测分析区')>=0"))===true);
  A('分区标题在照片卡之前',(await ev("(function(){var z=document.querySelectorAll('#v-dash .zone-lb')[0],c=document.getElementById('photoCard');return z.nextElementSibling===c;})()"))===true);
  A('照片角标存在(空态)',(await ev("(function(){var t=document.querySelector('#photoShot .photo-tag');return !!t&&t.innerText.indexOf('实拍照片')>=0&&t.innerText.indexOf('非三维模型')>=0;})()"))===true);
  // 上传后角标仍在（模拟 daRenderPhoto 重绘）
  const tagAfter=await ev(`(function(){
    daPhoto={url:'data:image/png;base64,iVBORw0KGgo=',geom:{waterPct:12,axisTxt:'t',damTxt:'d'},rec:null};
    daRenderPhoto();
    var t=document.querySelector('#photoShot .photo-tag');
    return !!t&&t.innerText.indexOf('非三维模型')>=0;
  })()`);
  A('照片重绘后角标仍在',tagAfter===true);
  await ev("daPhoto={url:'',geom:null,rec:null};daRenderPhoto();");

  console.log('===== C. 三维建模页两期对比撤除 =====');
  await ev(`document.querySelector('.tab[data-v="model"]').click()`);
  await new Promise(r=>setTimeout(r,500));
  A('两期模型形态对比卡已撤（页脚历史说明除外）',(await ev("document.getElementById('v-model').innerText.indexOf('两期模型形态对比')<0"))===true);
  A('.twin 元素清零',(await ev("document.querySelectorAll('.twin').length===0"))===true);
  A('m3 主画布仍在',(await ev("!!document.getElementById('m3-terrainMain')"))===true);
  A('三阶段回放仍在',(await ev("!!document.getElementById('m3-cmpPre')&&!!document.getElementById('m3-cmpBase')&&!!document.getElementById('m3-cmpNow')"))===true);

  console.log('===== D. 全局函数链（多期模型对比页依赖） =====');
  for(const fn of ['setCmpByDate','initCmpDatePick','drawCompare','subAtDate','pileAtDate','cmpTimeline','playEvo','stopPlay','updateCmpMetrics'])
    A('全局函数 '+fn,(await ev("typeof "+fn))==='function');
  // 播放按钮真实可用：切到 compare 页点播放，日期角标应随时间推进
  await ev(`document.querySelector('.tab[data-v="compare"]').click()`);
  await new Promise(r=>setTimeout(r,400));
  // 注意：切入 compare 页签 700ms 后系统自动触发一次演化播放（window.__playEvo），
  // 需先等自动播放启动后再手动停一次、再手动启动，避免与自动播放时序打架
  await new Promise(r=>setTimeout(r,1300));
  await ev("(typeof stopPlay==='function')&&stopPlay()");
  await new Promise(r=>setTimeout(r,200));
  const playOk=await ev(`(function(){
    var b=document.getElementById('playEvo');if(!b)return 'NOBTN';
    b.click();
    return 'clicked';
  })()`);
  await new Promise(r=>setTimeout(r,900));
  const d1=await ev("document.getElementById('phaseLb').textContent");
  await new Promise(r=>setTimeout(r,900));
  const d2=await ev("document.getElementById('phaseLb').textContent");
  await ev("(typeof stopPlay==='function')&&stopPlay()");
  A('compare 页播放按钮推进日期',playOk==='clicked'&&d1!==d2,d1+' -> '+d2);

  console.log('===== E. 八页签轮巡 =====');
  const tabs=await ev(`[...document.querySelectorAll('.tab')].map(function(t){return t.dataset.v;})`);
  for(const v of tabs){await ev(`document.querySelector('.tab[data-v="${v}"]').click()`);await new Promise(r=>setTimeout(r,250));}
  A('八页签无 NaN/undefined',(await ev("/NaN|undefined/.test(document.body.innerText.replace(/构建版本[\\s\\S]*/,''))"))===false);
  A('JS 异常为 0',errs.length===0,errs.slice(0,2).join(';'));

  console.log('\nTOTAL: '+pass+'/'+total);
  ws.close();ch.kill();process.exit(pass===total?0:1);
}
main().catch(e=>{console.error('ERR',e);process.exit(2);});
