/* v5.2.12 专项：多期模型对比独立成页——形变分析页撤内嵌模型画布、保留指标速览+跳转；m3 页两期对比不受影响 */
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');
const {spawn}=require('child_process');
const FILE='file://'+encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const PORT=9403;
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/wbtest/p517','about:blank'],{stdio:'ignore'});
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

  // 测试隔离：禁用所有云写
  await send('Runtime.evaluate',{expression:"(function(){window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};if(typeof DAM_SEED!=='undefined'&&typeof rerenderCloudData==='function'){damData=JSON.parse(JSON.stringify(DAM_SEED));try{localStorage.setItem(DAM_KEY,JSON.stringify(damData));}catch(e){}rerenderCloudData();}return 1;})()",returnByValue:true});

  A('版本号 v5.2.18',(await ev("(document.body.innerText.match(/构建版本 v[\\d.]+/)||[''])[0]"))==='构建版本 v5.2.18');

  // ① 形变分析页：模型画布相关元素已撤除
  A('dash 无 terrainMain 画布',(await ev("!document.getElementById('terrainMain')"))===true);
  A('dash 无 tb-main 画布容器',(await ev("!document.getElementById('tb-main')"))===true);
  A('dash 无播放按钮 dashPlayEvo',(await ev("!document.getElementById('dashPlayEvo')"))===true);
  A('dash 无两期缩略图卡',(await ev("!document.querySelector('#v-dash .twin')&&!document.getElementById('twinHint')"))===true);

  // ② 形变分析页：指标速览卡保留且有值
  A('指标速览卡标题存在',(await ev("(function(){var c=document.querySelector('#v-dash .c-model');return c&&c.innerText.indexOf('形变指标速览')>=0;})()"))===true);
  A('切深主判据指标有值',(await ev("(function(){var v=document.getElementById('mChute');return v&&/m/.test(v.textContent)&&v.textContent.length>3;})()"))===true);
  A('面积指标有值',(await ev("(function(){var v=document.getElementById('mArea');return v&&/m²/.test(v.textContent);})()"))===true);
  A('速率分级指标有值',(await ev("(function(){var v=document.getElementById('mRate');return v&&v.textContent.length>3;})()"))===true);

  // ③ 跳转按钮：compare 与 model
  A('多期模型对比跳转按钮存在',(await ev("(function(){var b=document.querySelector('#v-dash [data-go=\"compare\"]');return b&&b.innerText.indexOf('多期模型对比')>=0;})()"))===true);
  const goOk=await ev(`(function(){
    var b=document.querySelector('#v-dash [data-go="compare"]');
    b.click();
    var on=document.querySelector('.view.on');
    return JSON.stringify({view:on?on.id:null});
  })()`);
  A('点击跳转到多期模型对比页',JSON.parse(goOk).view==='v-compare',goOk);

  // ④ 独立的多期模型对比页内容完整
  A('三阶段画布存在',(await ev("!!document.getElementById('cmpPre')&&!!document.getElementById('cmpBase')&&!!document.getElementById('cmpNow')"))===true);
  A('三阶段回放滑杆存在',(await ev("!!document.getElementById('phaseRange')&&!!document.getElementById('playEvo')"))===true);
  A('三阶段页标题',(await ev("(function(){var v=document.getElementById('v-compare');return v.innerText.indexOf('堰塞体灾害演化三阶段对比')>=0;})()"))===true);

  // ⑤ 三维建模页（第51轮已撤「两期模型形态对比」，改验撤除彻底 + 主画布正常）
  await ev(`document.querySelector('.tab[data-v="model"]').click()`);
  await new Promise(r=>setTimeout(r,600));
  A('m3 页画布仍存在',(await ev("!!document.getElementById('m3-terrainMain')"))===true);
  A('m3 页两期缩略图已撤除（第51轮）',(await ev("document.querySelectorAll('#v-model .twin').length===0&&document.getElementById('v-model').innerText.indexOf('两期模型形态对比')<0"))===true);

  // ⑥ 八页签轮巡无异常
  const tabs=await ev(`[...document.querySelectorAll('.tab')].map(function(t){return t.dataset.v;})`);
  for(const v of tabs){await ev(`document.querySelector('.tab[data-v="${v}"]').click()`);await new Promise(r=>setTimeout(r,250));}
  A('八页签无 NaN/undefined',(await ev("/NaN|undefined/.test(document.body.innerText.replace(/构建版本[\\s\\S]*/,''))"))===false);
  A('JS 异常为 0',errs.length===0,errs.slice(0,2).join(';'));

  console.log('\nTOTAL: '+pass+'/'+total);
  ws.close();ch.kill();process.exit(pass===total?0:1);
}
main().catch(e=>{console.error('ERR',e);process.exit(2);});
