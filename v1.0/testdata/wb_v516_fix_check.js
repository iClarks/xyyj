/* v5.2.12 专项：①两录入口沉降/位移范围校验（0~2000mm，拒绝负数/超大值）②浑浊河水判据收窄（纯土色不再误判满湖） */
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');
const {spawn}=require('child_process');
const FILE='file://'+encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const PORT=9397;
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/wbtest/p516','about:blank'],{stdio:'ignore'});
  let t=null;for(let i=0;i<15;i++){await new Promise(r=>setTimeout(r,1000));try{t=JSON.parse(await get('http://127.0.0.1:'+PORT+'/json'));break;}catch(e){}}
  if(!t)throw new Error('chrome devtools not up');
  const ws=new WebSocket(t.find(x=>x.type==='page').webSocketDebuggerUrl);
  let id=0;const pend={};const errs=[];
  function send(m,pa){return new Promise(res=>{const i=++id;pend[i]=res;ws.send(JSON.stringify({id:i,method:m,params:pa}));});}
  ws.on('message',m=>{const d=JSON.parse(m);if(d.id&&pend[d.id]){pend[d.id](d.result);delete pend[d.id];}
    if(d.method==='Runtime.exceptionThrown')errs.push(JSON.stringify(d.params.exceptionDetails).slice(0,220));});
  await new Promise(r=>ws.on('open',r));
  await send('Runtime.enable');await send('Page.enable');
  await send('Page.navigate',{url:FILE});
  await new Promise(r=>setTimeout(r,3500));
  const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r.exceptionDetails?'EXC:'+JSON.stringify(r.exceptionDetails).slice(0,180):r.result.value;};
  let pass=0,total=0;
  function A(name,ok,extra){total++;if(ok)pass++;console.log((ok?'PASS ':'FAIL ')+name+(extra?' | '+extra:''));}

  // 测试隔离：禁用所有云写，避免探针数据污染共享云端
  await send('Runtime.evaluate',{expression:"(function(){window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};if(typeof DAM_SEED!=='undefined'&&typeof rerenderCloudData==='function'){damData=JSON.parse(JSON.stringify(DAM_SEED));try{localStorage.setItem(DAM_KEY,JSON.stringify(damData));}catch(e){}rerenderCloudData();}return 1;})()",returnByValue:true});

  A('版本号 v5.2.18',(await ev("(document.body.innerText.match(/构建版本 v[\\d.]+/)||[''])[0]"))==='构建版本 v5.2.18');

  // ① 输入属性
  A('phSub 有 min=0 max=2000',(await ev(`(function(){var e=document.getElementById('phSub');return +e.min===0&&+e.max===2000;})()`))===true);
  A('phDisp 有 min=0 max=2000',(await ev(`(function(){var e=document.getElementById('phDisp');return +e.min===0&&+e.max===2000;})()`))===true);
  A('dmSub 有 min=0 max=2000',(await ev(`(function(){var e=document.getElementById('dmSub');return +e.min===0&&+e.max===2000;})()`))===true);
  A('dmDisp 有 min=0 max=2000',(await ev(`(function(){var e=document.getElementById('dmDisp');return +e.min===0&&+e.max===2000;})()`))===true);

  // ② photoApply 拒绝负数
  const r1=JSON.parse(await ev(`(function(){
    daPhoto={url:'data:image/png;base64,AAAA',geom:{waterPct:10,axisTxt:'t',damTxt:'d'},rec:null};
    if(!daDemoSnap)daDemoSnap=JSON.parse(JSON.stringify(damData));
    var base=damData[0].recs.length;
    document.getElementById('phDate').value='10-24';
    document.getElementById('phSub').value='-50';
    document.getElementById('phDisp').value='30';
    document.getElementById('photoApply').click();
    return JSON.stringify({base:base,after:damData[0].recs.length,toast:document.getElementById('toast').textContent});
  })()`));
  A('照片卡负数沉降被拒',r1.after===r1.base&&/范围|复查/.test(r1.toast),JSON.stringify(r1));

  // ③ photoApply 拒绝超大值
  const r2=JSON.parse(await ev(`(function(){
    var base=damData[0].recs.length;
    document.getElementById('phSub').value='99999';
    document.getElementById('phDisp').value='30';
    document.getElementById('photoApply').click();
    return JSON.stringify({base:base,after:damData[0].recs.length,toast:document.getElementById('toast').textContent});
  })()`));
  A('照片卡 99999mm 被拒',r2.after===r2.base&&/范围|复查/.test(r2.toast),JSON.stringify(r2));

  // ④ photoApply 正常值仍可写入
  const r3=JSON.parse(await ev(`(function(){
    var base=damData[0].recs.length;
    document.getElementById('phSub').value='88';
    document.getElementById('phDisp').value='45';
    document.getElementById('photoApply').click();
    var rec=damData[0].recs.filter(function(x){return x.d==='10-24'&&x.photo;}).pop();
    return JSON.stringify({base:base,after:damData[0].recs.length,rec:rec?{sub:rec.sub,disp:rec.disp}:null});
  })()`));
  A('照片卡正常值 88/45 可写入',r3.after===r3.base+1&&r3.rec&&r3.rec.sub===88&&r3.rec.disp===45,JSON.stringify(r3));

  // ⑤ damSave 拒绝负数
  const r4=JSON.parse(await ev(`(function(){
    var base=damData[0].recs.length;
    document.getElementById('dmStage').value='cut';
    document.getElementById('dmPile').value='24.3';
    document.getElementById('dmSub').value='-50';
    document.getElementById('dmDisp').value='30';
    document.getElementById('dmDate').value='2026-12-25';
    document.getElementById('damSave').click();
    return JSON.stringify({base:base,after:damData[0].recs.length,toast:document.getElementById('toast').textContent});
  })()`));
  A('录入卡负数沉降被拒',r4.after===r4.base&&/范围|复查/.test(r4.toast),JSON.stringify(r4));

  // ⑥ damSave 拒绝超大值
  const r5=JSON.parse(await ev(`(function(){
    var base=damData[0].recs.length;
    document.getElementById('dmSub').value='99999';
    document.getElementById('damSave').click();
    return JSON.stringify({base:base,after:damData[0].recs.length,toast:document.getElementById('toast').textContent});
  })()`));
  A('录入卡 99999mm 被拒',r5.after===r5.base&&/范围|复查/.test(r5.toast),JSON.stringify(r5));

  // ⑦ damSave 正常值仍可写入
  const r6=JSON.parse(await ev(`(function(){
    var base=damData[0].recs.length;
    document.getElementById('dmSub').value='90';
    document.getElementById('dmDisp').value='46';
    document.getElementById('damSave').click();
    var rec=damData[0].recs.filter(function(x){return x.d==='12-25';}).pop();
    return JSON.stringify({base:base,after:damData[0].recs.length,rec:rec?{sub:rec.sub,disp:rec.disp}:null});
  })()`));
  A('录入卡正常值 90/46 可写入',r6.after===r6.base+1&&r6.rec&&r6.rec.sub===90&&r6.rec.disp===46,JSON.stringify(r6));

  // ⑧ 纯土色堰塞体不再误判满湖
  const soil=JSON.parse(await ev(`(function(){
    var c=document.createElement('canvas');c.width=96;c.height=96;
    var g=c.getContext('2d');g.fillStyle='rgb(139,107,63)';g.fillRect(0,0,96,96);
    var r=daAnalyze(c);
    return JSON.stringify({waterPct:r.waterPct,axisTxt:r.axisTxt,damTxt:r.damTxt});
  })()`));
  A('纯土色图不再判满湖（waterPct<10）',soil.waterPct<10,JSON.stringify(soil));
  A('纯土色图判为堰塞体土石明显',/堰塞体土石明显/.test(soil.damTxt),soil.damTxt);

  // ⑨ 典型浑浊黄褐水仍可识别
  const mud=JSON.parse(await ev(`(function(){
    var c=document.createElement('canvas');c.width=96;c.height=96;
    var g=c.getContext('2d');g.fillStyle='rgb(150,130,90)';g.fillRect(0,0,96,96);
    var r=daAnalyze(c);
    return JSON.stringify({waterPct:r.waterPct,axisTxt:r.axisTxt});
  })()`));
  A('典型浑水 rgb(150,130,90) 仍识别为湖面',mud.waterPct>50,JSON.stringify(mud));

  // ⑩ 蓝灰湖面不受影响
  const blue=JSON.parse(await ev(`(function(){
    var c=document.createElement('canvas');c.width=96;c.height=96;
    var g=c.getContext('2d');g.fillStyle='rgb(100,125,150)';g.fillRect(0,0,96,96);
    var r=daAnalyze(c);
    return JSON.stringify({waterPct:r.waterPct});
  })()`));
  A('蓝灰湖面仍识别',blue.waterPct>50,JSON.stringify(blue));

  // ⑪ 八页签轮巡无异常
  const tabs=await ev(`[...document.querySelectorAll('.tab')].map(function(t){return t.dataset.v;})`);
  for(const v of tabs){await ev(`document.querySelector('.tab[data-v="${v}"]').click()`);await new Promise(r=>setTimeout(r,250));}
  A('八页签无 NaN/undefined',(await ev("/NaN|undefined/.test(document.body.innerText.replace(/构建版本[\\s\\S]*/,''))"))===false);
  A('JS 异常为 0',errs.length===0,errs.slice(0,2).join(';'));

  console.log('\nTOTAL: '+pass+'/'+total);
  ws.close();ch.kill();process.exit(pass===total?0:1);
}
main().catch(e=>{console.error('ERR',e);process.exit(2);});
