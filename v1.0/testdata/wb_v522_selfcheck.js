// v5.2.12 第54轮全量自检：新功能边界 + 竞态探针 + 三修复回归 + 全局健康
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');const {spawn}=require('child_process');
const FILE='file://'+encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const PORT=9445;
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/wbtest/v522a','--window-size=1440,1200','about:blank'],{stdio:'ignore'});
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
  await ev("(function(){window.confirm=function(){return true;};window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};if(typeof DAM_SEED!=='undefined'){damData=JSON.parse(JSON.stringify(DAM_SEED));try{localStorage.setItem(DAM_KEY,JSON.stringify(damData));}catch(e){}rerenderCloudData();}return 1;})()");
  const cvFill=async sel=>await ev(`(function(){
    var cv=document.querySelector('${sel}');if(!cv||!cv.width)return -1;
    var g=cv.getContext('2d');var d=g.getImageData(0,0,cv.width,cv.height).data;
    var n=0;for(var i=3;i<d.length;i+=4)if(d[i]>0)n++;
    return n/(d.length/4);
  })()`);
  const mkImg=(c,w,h)=>`(function(){var oc=document.createElement('canvas');oc.width=${w};oc.height=${h};var g=oc.getContext('2d');${c};return oc.toDataURL('image/png');})()`;

  console.log('===== A. 版本与全局健康 =====');
  A('版本 v5.2.18',(await ev("(document.body.innerText.match(/构建版本 v[\\d.]+/)||[''])[0]"))==='构建版本 v5.2.18');
  const tabs=await ev(`[...document.querySelectorAll('.tab')].map(function(t){return t.dataset.v;})`);
  for(const v of tabs){await ev(`document.querySelector('.tab[data-v="${v}"]').click()`);await new Promise(r=>setTimeout(r,250));}
  A('八页签轮巡无 NaN/undefined',await ev("/NaN|undefined/.test(document.body.innerText.replace(/构建版本[\\s\\S]*/,''))")===false);
  await ev(`document.querySelector('.tab[data-v="dash"]').click()`);
  await new Promise(r=>setTimeout(r,400));
  A('桥接函数三件套齐全',await ev("typeof window.__ciBuildFromURL==='function'&&typeof window.__ciDrawSandbox==='function'&&typeof window.__ciDashSlotRender==='function'")===true);

  console.log('===== B. 沙盘新功能：缓存与边界 =====');
  await ev(`(function(){daPhoto={url:${mkImg(`g.fillStyle='#8aa5c8';g.fillRect(0,0,640,420);g.fillStyle='#3b6ea8';g.beginPath();g.ellipse(320,280,220,90,0,0,7);g.fill();`,640,420)},geom:{waterPct:35,axisTxt:'斜向',damTxt:'明显'},rec:null};daRenderPhoto();return 1;})()`);
  await new Promise(r=>setTimeout(r,2000));
  A('上传后沙盘行显示且已绘制',await ev("document.getElementById('photoModelRow').style.display==='block'")===true&&await cvFill('#photoModelCv')>0.10);
  // 缓存命中：包装计数器，同 URL 两次 pmRenderCard 应只建一次模
  await ev("(function(){window.__buildCnt=0;var orig=window.__ciBuildFromURL;window.__ciBuildFromURL=function(u,cb){window.__buildCnt++;return orig(u,cb);};pmRenderCard();pmRenderCard();return 1;})()");
  await new Promise(r=>setTimeout(r,600));
  A('同 URL 缓存命中不重复建模',await ev("window.__buildCnt")===0,'cnt='+await ev("window.__buildCnt"));
  // 竞态探针：A/B 两张图连续快速切换，最终 pmSt 应属 B
  const urlA=await ev(mkImg(`g.fillStyle='#5a7ba6';g.fillRect(0,0,300,220);g.fillStyle='#2f5d94';g.beginPath();g.ellipse(150,160,110,45,0,0,7);g.fill();`,300,220));
  const urlB=await ev(mkImg(`g.fillStyle='#7f9a6d';g.fillRect(0,0,300,220);g.fillStyle='#3f74ad';g.beginPath();g.ellipse(150,160,110,45,0,0,7);g.fill();`,300,220));
  await ev(`(function(){daPhoto.url=${JSON.stringify(urlA)};pmBuild(function(){});daPhoto.url=${JSON.stringify(urlB)};pmBuild(function(){});return 1;})()`);
  await new Promise(r=>setTimeout(r,2000));
  const race=await ev(`(function(){if(!pmSt)return 'noSt';return pmSt.url===daPhoto.url?'ok':'stale:url不匹配';})()`);
  A('快速换图竞态：缓存不串图',race==='ok',race);
  // 损坏 URL → cb(null) → 失败文案路径，且无异常
  await ev(`(function(){daPhoto.url='data:image/png;base64,AAAAinvalid';daRenderPhoto();return 1;})()`);
  await new Promise(r=>setTimeout(r,1200));
  A('损坏图片走失败文案无崩溃',await ev("pmSt===null||pmSt===undefined")===true&&errs.length===0,'errs='+errs.length);
  // 1x1 极小图不炸
  await ev(`(function(){daPhoto.url=${mkImg(`g.fillStyle='#4477aa';g.fillRect(0,0,1,1);`,1,1)};daRenderPhoto();return 1;})()`);
  await new Promise(r=>setTimeout(r,1500));
  A('1x1 极小图不崩溃',errs.length===0,'errs='+errs.length);

  console.log('===== C. compare 页槽位联动 =====');
  await ev(`(function(){daPhoto={url:${mkImg(`g.fillStyle='#8aa5c8';g.fillRect(0,0,640,420);g.fillStyle='#3b6ea8';g.beginPath();g.ellipse(320,280,220,90,0,0,7);g.fill();`,640,420)},geom:{waterPct:35,axisTxt:'斜向',damTxt:'明显'},rec:null};daRenderPhoto();return 1;})()`);
  await new Promise(r=>setTimeout(r,2000));
  await ev(`document.querySelector('.tab[data-v="compare"]').click()`);
  await new Promise(r=>setTimeout(r,900));
  A('照片槽已生成状态提示',await ev("document.getElementById('ciDashStatus').textContent.indexOf('已用你上传的照片')>=0")===true);
  A('照片槽沙盘非空白',await cvFill('#ci-cv-dash')>0.10);
  await ev("window.__ciDashSlotRender(1.5);return 1;");
  await new Promise(r=>setTimeout(r,400));
  A('指定角度重绘槽位正常',await cvFill('#ci-cv-dash')>0.10);
  const s1=await cvFill('#cmpPre'),s2=await cvFill('#cmpBase'),s3=await cvFill('#cmpNow');
  A('三阶段画布不回归',s1>0.2&&s2>0.2&&s3>0.2,[s1.toFixed(2),s2.toFixed(2),s3.toFixed(2)].join(','));

  console.log('===== D. 回归：三修复 =====');
  await ev(`document.querySelector('.tab[data-v="dash"]').click()`);
  await new Promise(r=>setTimeout(r,400));
  // ①照片按所选坝写入
  A('照片按所选坝(2小坝)写入',await ev("(function(){var n=damData[2].recs.length;document.getElementById('phDam').value='2';$('phDate').value='12-20';$('phSub').value='5';$('phDisp').value='4';document.getElementById('photoApply').click();var r=damData[2].recs[damData[2].recs.length-1];return damData[2].recs.length===n+1&&r.photo===true&&r.dam===2;})()")===true);
  A('旧坝 photo 记录被清理(单槽)',await ev("!damData[0].recs.some(function(r){return r.photo;})")===true);
  // ②同日撞日覆盖
  A('同日撞日原地覆盖不重复',await ev("(function(){var n=damData[2].recs.length;$('phDate').value='12-20';$('phSub').value='7';$('phDisp').value='6';document.getElementById('photoApply').click();return damData[2].recs.length===n;})()")===true);
  // ③photoClear 收窄
  await ev("(function(){damData[0].recs.push({d:'12-10',stage:'cut',pile:24,sub:9,disp:8,photo:true});return 1;})()");
  await ev("document.getElementById('photoClear').click();");
  await new Promise(r=>setTimeout(r,300));
  A('清除只影响归属坝(小坝)',await ev("!damData[2].recs.some(function(r){return r.photo;})&&damData[0].recs.some(function(r){return r.photo&&r.d==='12-10';})")===true);
  A('清除后沙盘行隐藏',await ev("document.getElementById('photoModelRow').style.display==='none'")===true);

  console.log('===== E. 回归：闭环/校验/持久化 =====');
  A('录入 -1 被拒',await ev("(function(){var n=damData[0].recs.length;$('dmStage').value='cut';$('dmPile').value='24';$('dmSub').value='-1';$('dmDisp').value='10';$('dmDate').value='2026-12-21';$('damSave').click();return damData[0].recs.length===n;})()")===true);
  A('闭环详情无 undefined',await ev("(function(){loopRender();var d=document.getElementById('loopDetail'),e=document.getElementById('loopEmpty');return (e.style.display!=='none')?e.innerText.indexOf('undefined')<0:d.innerText.indexOf('undefined')<0;})()")===true);
  A('沙盘数据不写入 localStorage',await ev("(function(){var s=localStorage.getItem(DA_PHOTO_KEY)||'';return s.indexOf('height')<0&&s.indexOf('pmSt')<0;})()")===true);
  await ev("saveDams()");
  A('localStorage 与内存一致',await ev("JSON.stringify(JSON.parse(localStorage.getItem(DAM_KEY)))===JSON.stringify(damData)")===true);
  A('JS 异常为 0',errs.length===0,errs.slice(0,2).join(';'));

  console.log('\nTOTAL: '+pass+'/'+total+(errs.length?' | JS异常:'+errs.length:''));
  ws.close();ch.kill();process.exit(pass===total?0:1);
}
main().catch(e=>{console.error('ERR',e);process.exit(2);});
