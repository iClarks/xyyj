const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');
const {spawn}=require('child_process');
const FILE='/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html';
const PORT=9380;
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--window-size=1440,1000','--user-data-dir=/tmp/wbtest/pv512','about:blank'],{stdio:'ignore'});
  let targets=null;
  for(let i=0;i<15;i++){await new Promise(r=>setTimeout(r,1000));try{targets=JSON.parse(await get('http://127.0.0.1:'+PORT+'/json'));break;}catch(e){}}
  if(!targets)throw new Error('chrome devtools not up');
  const ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  let id=0;const pend={};const errs=[];
  function send(m,pa){return new Promise(res=>{const i=++id;pend[i]=res;ws.send(JSON.stringify({id:i,method:m,params:pa}));});}
  ws.on('message',m=>{const d=JSON.parse(m);if(d.id&&pend[d.id]){pend[d.id](d.result);delete pend[d.id];}
    if(d.method==='Runtime.exceptionThrown')errs.push(JSON.stringify(d.params.exceptionDetails).slice(0,250));});
  await new Promise(r=>ws.on('open',r));
  await send('Runtime.enable');await send('Page.enable');
  await send('Page.navigate',{url:'file://'+encodeURI(FILE)});
  await new Promise(r=>setTimeout(r,3500));
  // 测试隔离：禁用所有云写，避免探针数据污染共享云端
  await send('Runtime.evaluate',{expression:"(function(){window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};if(typeof DAM_SEED!=='undefined'&&typeof rerenderCloudData==='function'){damData=JSON.parse(JSON.stringify(DAM_SEED));try{localStorage.setItem(DAM_KEY,JSON.stringify(damData));}catch(e){}rerenderCloudData();}return 1;})()",returnByValue:true});
  const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r.exceptionDetails?'EXC:'+JSON.stringify(r.exceptionDetails).slice(0,180):r.result.value;};
  const checks=[];function A(n,ok,x){checks.push((ok?'PASS ':'FAIL ')+n+(x?' | '+x:''));}

  A('版本号 v5.2.18',(await ev("document.body.innerText.indexOf('构建版本 v5.2.18')>=0"))===true);
  A('照片卡存在',(await ev("!!document.getElementById('photoCard')"))===true);
  A('上传控件存在',(await ev("!!document.getElementById('photoFile')"))===true);
  A('双模式按钮存在',(await ev("!!document.getElementById('photoModeDemo')&&!!document.getElementById('photoModeLive')"))===true);
  A('默认演示模式',(await ev("document.getElementById('photoModeDemo').classList.contains('on')"))===true);
  A('影像几何识别函数就绪',(await ev("typeof daAnalyze==='function'"))===true);
  A('云同步photo通道',(await ev("typeof window.__cloudApplyPhoto==='function'"))===true);

  // 模拟上传一张坝体照片：canvas 生成含蓝水面+土色坝体的 dataURL，直接喂给 daPhoto 流程
  const uploadRes=await ev(`(function(){
    try{
      if(!daDemoSnap)daDemoSnap=JSON.parse(JSON.stringify(damData));
      var c=document.createElement('canvas');c.width=200;c.height=120;
      var g=c.getContext('2d');
      g.fillStyle='#c8a96a';g.fillRect(0,0,200,120);            // 土色基底
      g.fillStyle='#3f78c8';g.fillRect(0,0,90,70);              // 上游蓝色水面
      g.fillStyle='#7a6a4a';g.fillRect(100,20,40,90);           // 坝体
      var url=c.toDataURL('image/png');
      var im=new Image();
      im.onload=function(){
        var gm=daAnalyze(im);
        window.__t_gm=gm;window.__t_url=url;
      };
      im.src=url;
      return 'SET';
    }catch(e){return 'ERR:'+e.message;}
  })()`);
  await new Promise(r=>setTimeout(r,800));
  const gm=await ev("JSON.stringify(window.__t_gm||{})");
  A('影像识别输出几何初判',(await ev("!!window.__t_gm&&typeof window.__t_gm.waterPct==='number'"))===true,gm);
  A('水域占比合理(0-100)',(await ev("window.__t_gm&&window.__t_gm.waterPct>=0&&window.__t_gm.waterPct<=100"))===true);

  // 注入照片并切到照片模式，填入实测变形，生成分析
  const gen=await ev(`(function(){
    daPhoto={url:window.__t_url,geom:window.__t_gm,rec:null};
    daSetMode('live');
    document.getElementById('phDate').value='10-24';
    document.getElementById('phSub').value='22';
    document.getElementById('phDisp').value='18';
    document.getElementById('photoApply').click();
    var recs=damData[0].recs;
    var last=recs[recs.length-1];
    return JSON.stringify({len:recs.length,d:last.d,sub:last.sub,disp:last.disp,photo:!!last.photo,mode:daMode});
  })()`);
  A('生成分析写入复测记录',(await ev("damData[0].recs.some(function(r){return r.photo&&r.d==='10-24'&&r.sub===22&&r.disp===18;})"))===true,gen);
  A('照片模式已激活',(await ev("daMode==='live'&&document.getElementById('photoModeLive').classList.contains('on')"))===true);
  A('状态提示更新',(await ev("document.getElementById('photoStatus').textContent.indexOf('照片判读')>=0"))===true);
  A('趋势图已重绘(canvas有像素)',(await ev("(function(){var c=document.getElementById('trendChart');var d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;var n=0;for(var i=3;i<d.length;i+=4)if(d[i]>0)n++;return n>1000;})()"))===true);

  // 切回演示模式
  const back=await ev(`(function(){document.getElementById('photoModeDemo').click();return JSON.stringify({mode:daMode,hasPhoto:damData[0].recs.some(function(r){return !!r.photo;})});})()`);
  A('切回演示模式移除照片记录',(await ev("daMode==='demo'&&!damData[0].recs.some(function(r){return !!r.photo;})"))===true,back);
  A('照片本体仍保留可切回',(await ev("!!daPhoto.url&&document.getElementById('photoModeLive')!==null"))===true);

  // 八页签轮巡
  const tabs=await ev("[...document.querySelectorAll('.tab')].map(t=>t.dataset.v)");
  for(const v of tabs){await ev(`switchView('${v}')`);await new Promise(r=>setTimeout(r,220));}
  A('八页签轮巡',(await ev("document.querySelectorAll('.tab').length"))===8);
  const nanChk=await ev("(function(){var t=document.body.innerText;var i=t.indexOf('构建版本');var head=i>=0?t.slice(0,i):t;return /NaN|undefined/.test(head);})()");
  A('无 NaN/undefined 渲染',nanChk===false);
  A('JS 异常为 0',errs.length===0,errs.join(';').slice(0,200));

  console.log(checks.join('\n'));
  const pass=checks.filter(c=>c.startsWith('PASS')).length;
  console.log('TOTAL: '+pass+'/'+checks.length);
  ws.close();ch.kill();process.exit(pass===checks.length?0:1);
}
main().catch(e=>{console.error('ERR',e);process.exit(2);});
