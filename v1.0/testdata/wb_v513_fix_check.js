/* v5.1.3 修复验证：问题1 数据丢失（切模式不再回退覆盖）+ 照片功能回归 */
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');
const {spawn}=require('child_process');
const FILE='file://'+encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const PORT=9395;
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/wbtest/p513','about:blank'],{stdio:'ignore'});
  let t=null;for(let i=0;i<15;i++){await new Promise(r=>setTimeout(r,1000));try{t=JSON.parse(await get('http://127.0.0.1:'+PORT+'/json'));break;}catch(e){}}
  if(!t)throw new Error('chrome devtools not up');
  const ws=new WebSocket(t.find(x=>x.type==='page').webSocketDebuggerUrl);
  let id=0;const pend={};const errs=[];
  function send(m,pa){return new Promise(r=>{const i=++id;pend[i]=r;ws.send(JSON.stringify({id:i,method:m,params:pa}));});}
  ws.on('message',m=>{const d=JSON.parse(m);if(d.id&&pend[d.id]){pend[d.id](d.result);delete pend[d.id];}
    if(d.method==='Runtime.exceptionThrown')errs.push(JSON.stringify(d.params.exceptionDetails).slice(0,220));});
  await new Promise(r=>ws.on('open',r));
  await send('Runtime.enable');await send('Page.enable');
  await send('Page.navigate',{url:FILE});
  await new Promise(r=>setTimeout(r,3500));
  // 测试隔离：禁用所有云写，避免探针数据污染共享云端
  await send('Runtime.evaluate',{expression:"(function(){window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};if(typeof DAM_SEED!=='undefined'&&typeof rerenderCloudData==='function'){damData=JSON.parse(JSON.stringify(DAM_SEED));try{localStorage.setItem(DAM_KEY,JSON.stringify(damData));}catch(e){}rerenderCloudData();}return 1;})()",returnByValue:true});
  const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true});return r.exceptionDetails?'EXC:'+JSON.stringify(r.exceptionDetails).slice(0,180):r.result.value;};
  let pass=0,total=0;
  function A(name,ok,extra){total++;if(ok)pass++;console.log((ok?'PASS ':'FAIL ')+name+(extra?' | '+extra:''));}

  A('版本号 v5.2.18',(await ev("(document.body.innerText.match(/构建版本 v[\\d.]+/)||[''])[0]"))==='构建版本 v5.2.18');

  // spy：阻止 saveDams 写云端，专注内存数据断言
  await ev(`(function(){window.__origSave=window.saveDams;window.saveDams=function(){};return 1;})()`);

  // 修复核心1：上传照片→录入复测→切演示→真实数据不丢
  const r1=JSON.parse(await ev(`(function(){
    daPhoto={url:'data:image/png;base64,AAAA',geom:{waterPct:10,axisTxt:'t',damTxt:'d'},rec:null};
    daDemoSnap=JSON.parse(JSON.stringify(damData));
    var base=damData[0].recs.length;
    // 走真实录入按钮
    document.getElementById('dmStage').value='cut';
    document.getElementById('dmPile').value='24.3';
    document.getElementById('dmSub').value='88';
    document.getElementById('dmDisp').value='45';
    document.getElementById('dmDate').value='2026-12-25';
    document.getElementById('damSave').click();
    var afterSave=damData[0].recs.length;
    document.getElementById('photoModeDemo').click();
    var afterSwitch=damData[0].recs.length;
    return JSON.stringify({base:base,afterSave:afterSave,afterSwitch:afterSwitch,survives:damData[0].recs.some(function(x){return x.d==='12-25';})});
  })()`));
  A('录入后切演示模式数据不丢',r1.afterSave===r1.base+1&&r1.afterSwitch===r1.afterSave&&r1.survives,JSON.stringify(r1));

  // 修复核心2：云端拉取新记录→切模式→新记录不丢
  const r2=JSON.parse(await ev(`(function(){
    daPhoto={url:'data:image/png;base64,AAAA',geom:null,rec:null};
    daDemoSnap=JSON.parse(JSON.stringify(damData));
    var cloudNew=JSON.parse(JSON.stringify(damData));
    cloudNew[0].recs.push({d:'12-28',stage:'cut',pile:24.3,sub:95,disp:50,wl:13.5,lake:114,cloud:true});
    damData=cloudNew;
    var afterPull=damData[0].recs.length;
    document.getElementById('photoModeLive').click();
    var afterSwitch=damData[0].recs.length;
    return JSON.stringify({afterPull:afterPull,afterSwitch:afterSwitch,cloudKept:damData[0].recs.some(function(x){return x.cloud;})});
  })()`));
  A('云端拉取后切模式新记录不丢',r2.afterSwitch===r2.afterPull&&r2.cloudKept,JSON.stringify(r2));

  // 回归：照片记录仍能被正确写入与切模式增删（用真实值精确匹配）
  const r3=JSON.parse(await ev(`(function(){
    damData=JSON.parse(JSON.stringify(daDemoSnap));
    var rec={d:'12-26',stage:'cut',pile:24.3,sub:90,disp:46,wl:13.5,lake:114,photo:true};
    daPhoto={url:'data:image/png;base64,AAAA',geom:{waterPct:10,axisTxt:'t',damTxt:'d'},rec:rec};
    document.getElementById('photoModeLive').click();
    var liveCount=damData[0].recs.filter(function(x){return x.photo&&x.d==='12-26';}).length;
    document.getElementById('photoModeDemo').click();
    var demoCount=damData[0].recs.filter(function(x){return x.photo&&x.d==='12-26';}).length;
    return JSON.stringify({liveCount:liveCount,demoCount:demoCount});
  })()`));
  A('照片记录live写入/demo移除仍正常',r3.liveCount===1&&r3.demoCount===0,JSON.stringify(r3));

  // 回归：他人照片记录不被本机切模式误删
  const r4=JSON.parse(await ev(`(function(){
    damData=JSON.parse(JSON.stringify(daDemoSnap));
    damData[0].recs.push({d:'12-27',stage:'cut',pile:24.3,sub:92,disp:48,wl:13.5,lake:114,photo:true});
    daPhoto={url:'data:image/png;base64,AAAA',geom:null,rec:null};  // 本机无照片记录
    document.getElementById('photoModeDemo').click();
    var otherKept=damData[0].recs.some(function(x){return x.photo&&x.d==='12-27';});
    return JSON.stringify({otherKept:otherKept});
  })()`));
  A('他人照片记录不被误删',r4.otherKept===true,JSON.stringify(r4));

  // 恢复真实 saveDams
  await ev(`(function(){window.saveDams=window.__origSave;return 1;})()`);

  // 八页轮巡无异常
  const tabs=await ev(`[...document.querySelectorAll('.tab')].map(function(t){return t.dataset.v;})`);
  for(const v of tabs){await ev(`document.querySelector('.tab[data-v="${v}"]').click()`);await new Promise(r=>setTimeout(r,250));}
  A('八页签无 NaN/undefined',(await ev("/NaN|undefined/.test(document.body.innerText.replace(/构建版本[\\s\\S]*/,''))"))===false);
  A('JS 异常为 0',errs.length===0,errs.slice(0,2).join(';'));

  console.log('\nTOTAL: '+pass+'/'+total);
  ws.close();ch.kill();process.exit(pass===total?0:1);
}
main().catch(e=>{console.error('ERR',e);process.exit(2);});
