/* v5.2.12 专项：形变预警处置闭环（一键派单→推进→销号，真实台账联动，内存级 spy 阻止写云端） */
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');
const {spawn}=require('child_process');
const FILE='file://'+encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const PORT=9393;
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/wbtest/loop515','about:blank'],{stdio:'ignore'});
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
  // 测试隔离：禁用所有云写，避免探针数据污染共享云端
  await send('Runtime.evaluate',{expression:"(function(){window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};if(typeof DAM_SEED!=='undefined'&&typeof rerenderCloudData==='function'){damData=JSON.parse(JSON.stringify(DAM_SEED));try{localStorage.setItem(DAM_KEY,JSON.stringify(damData));}catch(e){}rerenderCloudData();}return 1;})()",returnByValue:true});
  const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r.exceptionDetails?'EXC:'+JSON.stringify(r.exceptionDetails).slice(0,180):r.result.value;};
  const checks=[];function A(n,ok,x){checks.push((ok?'PASS ':'FAIL ')+n+(x?' | '+x:''));}

  // spy 阻止云写
  await ev(`(function(){window.save=function(){};return 1;})()`);

  A('版本号 v5.2.18',(await ev("(document.body.innerText.match(/构建版本 v[\\d.]+/)||[''])[0]"))==='构建版本 v5.2.18');
  A('闭环卡存在',(await ev("!!document.getElementById('loopCard')&&!!document.getElementById('loopFlow')"))===true);
  A('未派单时提示可见',(await ev("getComputedStyle(document.getElementById('loopEmpty')).display!=='none'"))===true);
  A('初始无形变预警单',(await ev("!loopFind()"))===true);
  A('初始推进按钮禁用',(await ev("document.getElementById('loopAdvance').disabled===true"))===true);

  // 1) 一键派单：写入真实台账
  const disp=await ev(`(function(){
    var before=hazards.length;
    document.getElementById('loopDispatch').click();
    var d=loopFind();
    return JSON.stringify({added:hazards.length-before,id:d&&d.id,status:d&&d.status,src:d&&d.src,
      level:d&&d.level,loc:d&&d.loc,logLen:d&&d.log&&d.log.length,type:d&&d.type});
  })()`);
  const dp=JSON.parse(disp);
  A('一键派单写入台账',dp.added===1&&!!dp.id,JSON.stringify(dp));
  A('新建单状态=已派单',dp.status==='已派单');
  A('建单带src标记与留痕',dp.src==='形变预警闭环'&&dp.logLen>=1);
  A('建单写入实测沉降/位移',/mm/.test(dp.loc||''),dp.loc);

  // 2) 防重复派单
  const dup=await ev(`(function(){var b=hazards.length;document.getElementById('loopDispatch').click();return JSON.stringify({added:hazards.length-b});})()`);
  A('进行中单不重复派',JSON.parse(dup).added===0,dup);

  // 3) 流程图渲染 5 步
  const steps=await ev("document.querySelectorAll('#loopFlow .loop-step').length");
  A('流程图5步',steps===5,'steps='+steps);
  A('详情面板展开',(await ev("document.getElementById('loopDetail').classList.contains('on')"))===true);
  A('大白话+专业对照',(await ev("var t=document.getElementById('loopDetail').innerText;/大白话|触发原因|责任班组/.test(t)"))===true);

  // 4) 推进到销号（已派单→待复核→复核中→已销号）
  const adv1=await ev(`(function(){document.getElementById('loopAdvance').click();return loopFind().status;})()`);
  A('推进1→待复核',adv1==='待复核',adv1);
  const adv2=await ev(`(function(){document.getElementById('loopAdvance').click();return loopFind().status;})()`);
  A('推进2→复核中',adv2==='复核中',adv2);
  const adv3=await ev(`(function(){document.getElementById('loopAdvance').click();return loopFind().status;})()`);
  A('推进3→已销号',adv3==='已销号',adv3);
  A('销号后推进按钮禁用',(await ev("document.getElementById('loopAdvance').disabled===true"))===true);
  A('全流程留痕≥4条',(await ev("loopFind().log.length>=4"))===true);

  // 5) 详情抽屉联动
  A('详情按钮可用',(await ev("document.getElementById('loopOpen').disabled===false"))===true);

  // 6) 销号后可再派新单
  const re=await ev(`(function(){var b=hazards.length;document.getElementById('loopDispatch').click();var d=loopFind();return JSON.stringify({added:hazards.length-b,status:d&&d.status});})()`);
  A('销号后可再派新单',JSON.parse(re).added===1&&JSON.parse(re).status==='已派单',re);

  // 7) 八页签 + NaN/undefined + 异常
  const tabs=await ev("[...document.querySelectorAll('.tab')].map(t=>t.dataset.v)");
  for(const v of tabs){await ev(`switchView('${v}')`);await new Promise(r=>setTimeout(r,160));}
  const nan=await ev("(function(){var t=document.body.innerText;var i=t.indexOf('构建版本');var head=i>=0?t.slice(0,i):t;return /NaN|undefined/.test(head);})()");
  A('八页无 NaN/undefined',nan===false);
  A('JS 异常为 0',errs.length===0,errs.join(';').slice(0,200));

  console.log(checks.join('\n'));
  const pass=checks.filter(c=>c.startsWith('PASS')).length;
  console.log('TOTAL: '+pass+'/'+checks.length);
  ws.close();ch.kill();process.exit(pass===checks.length?0:1);
}
main().catch(e=>{console.error('ERR',e);process.exit(2);});
