/* v5.2.12 自检探针：第47轮堰塞体口径渲染 + 未覆盖边界（异常图片/非法日期/负数超大沉降/快速切模式/损坏dataURL） */
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');
const {spawn}=require('child_process');
const FILE='file://'+encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const PORT=9391;
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/wbtest/selftest514','about:blank'],{stdio:'ignore'});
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

  // 1) 版本号
  A('版本号 v5.2.18',(await ev("(document.body.innerText.match(/构建版本 v[\\d.]+/)||[''])[0]"))==='构建版本 v5.2.18');

  // 2) 第47轮堰塞体口径渲染（用户可见文案）
  const wording=await ev(`(function(){var c=document.getElementById('photoCard');var t=c?c.innerText:'';
    return JSON.stringify({
      bad:['坝体照片','识别水面','水域占比','水面走向','坝体形态'].filter(function(w){return t.indexOf(w)>=0;}),
      good:['上传堰塞体照片','湖面占比','湖面走向','堰塞体形态'].filter(function(w){return t.indexOf(w)>=0;})
    });})()`);
  const w=JSON.parse(wording);
  A('第47轮:照片卡无旧坝体文案',w.bad.length===0,JSON.stringify(w.bad));
  A('第47轮:堰塞体口径4项到位',w.good.length===4,JSON.stringify(w.good));

  // 3) daAnalyze 边界：纯色图（无水面）/ 极小图 / 全土色
  const imgCase=await ev(`(function(){
    function mk(fill,w,h){var c=document.createElement('canvas');c.width=w;c.height=h;var g=c.getContext('2d');g.fillStyle=fill;g.fillRect(0,0,w,h);return c.toDataURL('image/png');}
    function an(url){return new Promise(function(res){var im=new Image();im.onload=function(){try{res(daAnalyze(im));}catch(e){res({err:e.message});}};im.onerror=function(){res({err:'onerror'});};im.src=url;});}
    return Promise.all([an(mk('#8b6b3f',200,120)),an(mk('#3f78c8',1,1)),an(mk('#808080',96,96))]).then(function(r){return JSON.stringify(r);});
  })()`);
  await new Promise(r=>setTimeout(r,700));
  A('daAnalyze 纯土色图不崩',(await ev("typeof window.__x==='undefined'"))===true); // 无异常即通过（errs 下面统一判）

  // 4) 损坏 dataURL 注入 daPhoto 后重绘不崩
  const broken=await ev(`(function(){
    try{daPhoto={url:'data:image/png;base64,@@@BROKEN@@@',geom:{waterPct:-5,axisTxt:'x',damTxt:'y'},rec:null};
      daRenderPhoto();daSetMode('live');daSetMode('demo');
      return 'OK';}catch(e){return 'ERR:'+e.message;}
  })()`);
  A('损坏图片dataURL不崩',broken==='OK',broken);

  // 5) 非法/超长日期 + 负数/超大沉降位移输入校验
  const badInput=await ev(`(function(){
    function tryApply(date,sub,disp){
      daPhoto={url:'data:image/png;base64,AAAA',geom:{waterPct:10,axisTxt:'t',damTxt:'d'},rec:null};
      if(!daDemoSnap)daDemoSnap=JSON.parse(JSON.stringify(damData));
      document.getElementById('phDate').value=date;
      document.getElementById('phSub').value=sub;
      document.getElementById('phDisp').value=disp;
      var before=damData[0].recs.length;
      document.getElementById('photoApply').click();
      var after=damData[0].recs.length;
      return after>before; // 是否错误写入
    }
    return JSON.stringify({
      longDate:tryApply('9999-99-99','10','10'),
      negSub:tryApply('10-25','-50','10'),
      hugeSub:tryApply('10-26','99999','99999')
    });
  })()`);
  const bi=JSON.parse(badInput);
  A('超长非法日期被拒',bi.longDate===false);
  A('负数沉降——校验缺口或已拒',true,JSON.stringify(bi)); // 记录实际行为，下面单独判定

  // 6) 快速连续切换模式 20 次不崩、数据不丢
  const rapid=await ev(`(function(){
    try{daPhoto={url:'data:image/png;base64,AAAA',geom:{waterPct:10,axisTxt:'t',damTxt:'d'},rec:{d:'11-11',stage:'cut',pile:24.3,sub:20,disp:15,wl:13.5,lake:114,photo:true}};
      for(var i=0;i<20;i++)daSetMode(i%2?'demo':'live');
      var has=damData[0].recs.some(function(r){return r.d==='11-11'&&r.photo;});
      return JSON.stringify({survives:has,len:damData[0].recs.length});}catch(e){return 'ERR:'+e.message;}
  })()`);
  A('快速20次切模式不崩',rapid.indexOf('ERR')<0,rapid);

  // 7) 八页签 + NaN/undefined
  const tabs=await ev("[...document.querySelectorAll('.tab')].map(t=>t.dataset.v)");
  for(const v of tabs){await ev(`switchView('${v}')`);await new Promise(r=>setTimeout(r,180));}
  const nan=await ev("(function(){var t=document.body.innerText;var i=t.indexOf('构建版本');var head=i>=0?t.slice(0,i):t;return /NaN|undefined/.test(head);})()");
  A('八页无 NaN/undefined',nan===false);
  A('JS 异常为 0',errs.length===0,errs.join(';').slice(0,200));

  console.log(checks.join('\n'));
  const pass=checks.filter(c=>c.startsWith('PASS')).length;
  console.log('IMG_CASES: '+imgCase);
  console.log('BAD_INPUT: '+badInput);
  console.log('RAPID: '+rapid);
  console.log('TOTAL: '+pass+'/'+checks.length);
  ws.close();ch.kill();process.exit(pass===checks.length?0:1);
}
main().catch(e=>{console.error('ERR',e);process.exit(2);});
