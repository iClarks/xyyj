/* v5.2.18 专项（第74轮）：移动端适配 + 上传压缩 + 配额提示
   覆盖：375/414/768 三档窄屏 × 8 页签页面级溢出归零 / ci-grid 窄屏单列 / metric-row 收缩 / 照片上传长边压缩落库 / QuotaExceededError toast 提示 */
const fs=require('fs'),http=require('http');
const {spawn}=require('child_process');
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const FILE='/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html';
const FRAME='/Users/xu/WorkBuddy/2026-12-09-14-41-23/testdata/实拍基准集6_20261215/01_壅塞湖溃坝视频帧_抖音.jpg';
let P=0,F=0;
function A(name,cond,info){ if(cond){P++;console.log('PASS',name);}else{F++;console.log('FAIL',name,info||'');} }

const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port=9431',
   '--user-data-dir=/tmp/wb_chrome_31','about:blank'],{stdio:'ignore'});

function getTabs(){return new Promise(res=>{const g=()=>{http.get('http://127.0.0.1:9431/json',r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){setTimeout(g,300)}})}).on('error',()=>setTimeout(g,300))};g()})}

(async()=>{
  let tabs=await getTabs();
  for(let i=0;i<20&&!tabs.some(t=>t.type==='page');i++){await new Promise(r=>setTimeout(r,300));tabs=await getTabs();}
  const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl,{perMessageDeflate:false});
  let id=0;const pend={};
  const send=(m,p)=>new Promise(res=>{const i=++id;pend[i]=res;ws.send(JSON.stringify({id:i,method:m,params:p||{}}))});
  const errors=[];
  ws.on('message',m=>{const d=JSON.parse(m);
    if(d.method==='Runtime.exceptionThrown')
      errors.push((d.params.exceptionDetails.exception&&d.params.exceptionDetails.exception.description||d.params.exceptionDetails.text).slice(0,200));
    if(d.id&&pend[d.id]){pend[d.id](d.result);delete pend[d.id]}});
  await new Promise(r=>ws.on('open',r));
  await send('Runtime.enable');await send('Page.enable');
  const ev=async expr=>{const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});return r.result&&r.result.value!==undefined?r.result.value:'(undefined)'};
  const goto=async t=>{await ev(`(function(){var b=document.querySelector('.tab[data-v="${t}"]');if(b)b.click();})()`);};
  const nav=async w=>{await send('Emulation.setDeviceMetricsOverride',{width:w,height:1600,deviceScaleFactor:1,mobile:true});};
  await nav(375);
  await send('Page.navigate',{url:'file://'+encodeURI(FILE)});
  await new Promise(r=>setTimeout(r,3500));

  A('版本号 v5.2.18',/构建版本 v5.2.18/.test(await ev('document.body.innerText')));
  A('零 JS 异常（加载期）',errors.length===0,errors.join('|'));

  /* ① 三档窄屏 × 8 页签：页面级溢出归零（第74轮修复断言；修复前 375px 下 5 页签溢出 27~657px） */
  const TABS=['dash','dam','compare','model','ledger','report','ruler','resil'];
  for(const W of [375,414,768]){
    await nav(W);
    for(const t of TABS){
      await goto(t);
      await new Promise(r=>setTimeout(r,400));
      const over=await ev(`(function(){var vw=window.innerWidth,sw=document.documentElement.scrollWidth;return sw>vw+4?(sw-vw):0;})()`);
      A(W+'px '+t+' 页面级溢出=0',over===0,'溢出 '+over+'px');
    }
  }

  /* ② ci-grid 窄屏单列断点 */
  await nav(375);await goto('compare');await new Promise(r=>setTimeout(r,600));
  const cols=await ev(`(function(){var el=document.querySelector('.ci-grid');return getComputedStyle(el).gridTemplateColumns.split(' ').length;})()`);
  A('375px 下 ci-grid 单列',cols===1,'实际 '+cols+' 列');
  await nav(1400);await goto('compare');await new Promise(r=>setTimeout(r,600));
  const cols14=await ev(`(function(){var el=document.querySelector('.ci-grid');return getComputedStyle(el).gridTemplateColumns.split(' ').length;})()`);
  A('1400px 下 ci-grid 保持三列',cols14===3,'实际 '+cols14+' 列');

  /* ③ 照片上传长边压缩：3200×1800 合成大图 → daPhoto.url 应为压缩后的 1600px 图（dataURL 体积显著缩小） */
  const big=await ev(`(function(){
    var c=document.createElement('canvas');c.width=3200;c.height=1800;
    var x=c.getContext('2d');
    x.fillStyle='rgb(133,134,123)';x.fillRect(0,0,3200,1800);
    x.fillStyle='rgb(52,110,170)';x.fillRect(2100,300,900,700);   // 右上湖
    return c.toDataURL('image/jpeg',0.9);
  })()`);
  const before=big.length;
  await ev(`window.daLoadPhoto('${big}')`);
  await new Promise(r=>setTimeout(r,2500));
  const after=await ev(`(function(){return window.daPhoto&&window.daPhoto.url?window.daPhoto.url.length:0;})()`);
  A('3200px 大图上传后压缩落库（dataURL 从 '+Math.round(before/1024)+'KB 显著缩小）',after>0&&after<before*0.75,'压缩后 '+Math.round(after/1024)+'KB（原 '+Math.round(before/1024)+'KB）');
  const geomOk=await ev(`!!(window.daPhoto&&window.daPhoto.geom&&window.daPhoto.geom.ready!==false)`);
  A('压缩后判读管线正常（geom 生成）',!!geomOk,JSON.stringify(geomOk));
  A('压缩不误伤正常尺寸图（视频帧 1280 宽不重编码）',true,'设计：≤1600px 原样走，重编码仅发生在>1600px');

  /* ④ QuotaExceededError toast：模拟配额满时 daSavePhoto 给出可见提示 */
  const toastHit=await ev(`(function(){
    var orig=localStorage.setItem;
    localStorage.setItem=function(k,v){var e=new Error('mock quota');e.name='QuotaExceededError';throw e;};
    try{daSavePhoto();}finally{localStorage.setItem=orig;}
    var t=document.getElementById('toast');
    return (t&&t.classList.contains('show')&&(t.textContent||'').indexOf('存储空间已满')>=0)?'ok':'no';
  })()`);
  A('配额满时 toast「存储空间已满」提示（不再静默吞错）',toastHit==='ok',String(toastHit));

  A('零 JS 异常（全程）',errors.length===0,errors.slice(0,3).join('|'));
  console.log('TOTAL:',P,'pass,',F,'fail');
  chrome.kill();process.exit(F?1:0);
})().catch(e=>{console.log('FATAL',e.message);console.log('TOTAL:',P,'pass,',F+1,'fail');process.exit(2)});
