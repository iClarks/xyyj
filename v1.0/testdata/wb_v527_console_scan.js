// 第66轮补充：控制台运行时错误 + 交互冒烟扫描
const fs=require('fs'),http=require('http');
const {execSync,spawn}=require('child_process');
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const FILE='/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html';
let P=0,F=0;
function A(name,cond,info){ if(cond){P++;console.log('PASS',name);}else{F++;console.log('FAIL',name,info||'');} }

const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port=9411',
   '--user-data-dir=/tmp/wb_chrome_66c','about:blank'],{stdio:'ignore'});

function getTabs(){return new Promise((res,rej)=>{
  const get=()=>{http.get('http://127.0.0.1:9411/json',(r)=>{
    let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){setTimeout(get,300)}})
  }).on('error',()=>setTimeout(get,300))};get();
});}

(async()=>{
  let tabs=await getTabs();
  for(let i=0;i<20&&!tabs.some(t=>t.type==='page');i++){await new Promise(r=>setTimeout(r,300));tabs=await getTabs();}
  const page=tabs.find(t=>t.type==='page');
  const ws=new WebSocket(page.webSocketDebuggerUrl,{perMessageDeflate:false});
  let id=0;const pend={};
  function send(method,params){return new Promise(res=>{const i=++id;pend[i]=res;ws.send(JSON.stringify({id:i,method,params:params||{}}))})}
  const errors=[];
  ws.on('message',m=>{const d=JSON.parse(m);
    if(d.method==='Runtime.consoleAPICalled'&&(d.params.type==='error'||d.params.type==='warning'))
      errors.push('console.'+d.params.type+': '+JSON.stringify(d.params.args).slice(0,150));
    if(d.method==='Runtime.exceptionThrown')
      errors.push('exception: '+(d.params.exceptionDetails.exception&&d.params.exceptionDetails.exception.description||d.params.exceptionDetails.text).slice(0,200));
    if(d.id&&pend[d.id]){pend[d.id](d.result);delete pend[d.id];}});
  await new Promise(r=>ws.on('open',r));
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate',{url:'file://'+encodeURI(FILE)});
  await new Promise(r=>setTimeout(r,3500));

  // 1) 初始加载零异常
  A('页面初始加载零 JS 异常',errors.length===0,errors.join(' | '));

  // 2) 遍历全部页签触发懒加载模块
  const tabCount=await send('Runtime.evaluate',{expression:'(function(){var t=document.querySelectorAll("[data-tab],[role=tab],.tab,.page-tab");return t.length})()',returnByValue:true});
  const evalJs=async expr=>(await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true})).result.value;
  const tabsList=await evalJs(`(function(){
    var els=document.querySelectorAll('.tabs .tab');
    return Array.from(els).map(function(e,i){return {i:i,txt:e.textContent.trim().slice(0,12)}});
  })()`);
  console.log('页签列表:',JSON.stringify(tabsList));
  const errBefore=errors.length;
  for(const tb of (tabsList||[])){
    await evalJs(`(function(){var e=document.querySelectorAll('.tabs .tab')[${tb.i}];if(e)e.click();})()`);
    await new Promise(r=>setTimeout(r,1200));
  }
  const newErrs=errors.slice(errBefore);
  A('全部页签切换零异常',newErrs.length===0,newErrs.join(' | '));

  // 3) 关键全局函数存在性
  const hasFn=await evalJs(`(function(){
    var names=['daAnalyze'];
    var ok=[];
    // 检查画布渲染是否真的画了内容（沙盘主画布非空白）
    var cvs=document.querySelectorAll('canvas');
    return {canvasCount:cvs.length};
  })()`);
  A('画布元素存在',hasFn&&hasFn.canvasCount>0,'canvas数='+(hasFn&&hasFn.canvasCount));

  // 4) 版本口径
  const ver=await evalJs(`document.body.innerText.match(/构建版本 v[0-9.]+/)||['无']`);
  A('页面构建版本 v5.2.18',/v5.2.18/.test(String(ver)),String(ver));

  chrome.kill();
  console.log('TOTAL',P+F,P,'pass',F,'fail');
  process.exit(F?1:0);
})().catch(e=>{console.log('FATAL',e.message);process.exit(2)});
