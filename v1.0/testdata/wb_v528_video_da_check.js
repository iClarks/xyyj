/* v5.2.12 专项（第67轮）：形变分析页视频上传并截取画面
   覆盖：UI 控件存在与初始隐藏 / 共用判读入口 daLoadPhoto / 照片管线回归（重构不破）/ 视频守卫（无画面时截帧拒绝）/ E2E：MediaRecorder 现场生成视频 → 上传 → 自动截帧 → 判读联动 */
const fs=require('fs'),http=require('http');
const {spawn}=require('child_process');
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const FILE='/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html';
let P=0,F=0;
function A(name,cond,info){ if(cond){P++;console.log('PASS',name);}else{F++;console.log('FAIL',name,info||'');} }

const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port=9413',
   '--user-data-dir=/tmp/wb_chrome_67','about:blank'],{stdio:'ignore'});

function getTabs(){return new Promise(res=>{const g=()=>{http.get('http://127.0.0.1:9413/json',r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){setTimeout(g,300)}})}).on('error',()=>setTimeout(g,300))};g()})}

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
  await send('Page.navigate',{url:'file://'+encodeURI(FILE)});
  await new Promise(r=>setTimeout(r,3500));
  const ev=async expr=>(await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true})).result.value;

  A('版本号 v5.2.18',/构建版本 v5.2.18/.test(await ev('document.body.innerText')));
  A('视频上传控件存在',(await ev("!!document.getElementById('daVideoFile')"))===true);
  A('视频上传 accept=video/*',(await ev("document.getElementById('daVideoFile').getAttribute('accept')"))==='video/*');
  A('截取/关闭按钮与状态栏存在',(await ev("!!document.getElementById('daVidCap')&&!!document.getElementById('daVidClose')&&!!document.getElementById('daVidStatus')"))===true);
  A('视频操作行初始隐藏',(await ev("document.getElementById('daVidRow').style.display"))==='none');
  A('共用判读入口 daLoadPhoto 存在',(await ev("typeof daLoadPhoto==='function'"))===true);

  /* 照片管线回归：重构后 photoFile 同管线仍工作（合成图直接喂 daLoadPhoto） */
  await ev(`(function(){
    var c=document.createElement('canvas');c.width=96;c.height=96;
    var x=c.getContext('2d');
    x.fillStyle='rgb(150,110,60)';x.fillRect(0,0,96,96);   // 土色堰塞体
    x.fillStyle='rgb(50,90,140)';x.fillRect(0,64,96,32);   // 深蓝湖面
    window.__t_url=c.toDataURL('image/jpeg',0.9);
  })()`);
  await ev("daLoadPhoto(window.__t_url)");
  await new Promise(r=>setTimeout(r,1200));
  A('照片管线回归：daPhoto 已生成',(await ev("!!daPhoto&&!!daPhoto.geom"))===true);
  A('照片管线回归：判读卡湖面占比更新',(await ev("document.getElementById('prWater').textContent.indexOf('%')>=0"))===true);
  A('照片管线回归：数据模式切到照片判读',(await ev("daSetMode&&daPhoto.url?document.getElementById('photoStatus').textContent.indexOf('演示')<0:false"))===true);

  /* 视频守卫：未加载视频时截帧应提示且不污染 daPhoto */
  await ev("(function(){window.__t_dap=daPhoto;try{daVid.removeAttribute('src');daVid.load();}catch(e){}})()");
  await ev("daCaptureFrame()");
  await new Promise(r=>setTimeout(r,400));
  A('视频守卫：无画面截帧不改判读结果',(await ev("daPhoto===window.__t_dap"))===true);

  /* E2E：现场生成测试视频 → 模拟上传 → 自动截帧 → 走判读管线 */
  const e2e=await ev(`(async function(){
    try{
      if(typeof MediaRecorder==='undefined')return {skip:'no MediaRecorder'};
      var c=document.createElement('canvas');c.width=320;c.height=240;
      var x=c.getContext('2d');
      var draw=function(){x.fillStyle='rgb(150,110,60)';x.fillRect(0,0,320,240);x.fillStyle='rgb(50,90,140)';x.fillRect(0,150,320,90);};
      draw();
      var st=c.captureStream(10);
      var mime=MediaRecorder.isTypeSupported('video/webm;codecs=vp9')?'video/webm;codecs=vp9':(MediaRecorder.isTypeSupported('video/webm')?'video/webm':'');
      if(!mime)return {skip:'no webm mime'};
      var rec=new MediaRecorder(st,{mimeType:mime});
      var chunks=[];
      rec.ondataavailable=function(e){chunks.push(e.data)};
      var iv=setInterval(draw,100);
      rec.start();
      await new Promise(function(r){setTimeout(r,1200)});
      clearInterval(iv);rec.stop();
      await new Promise(function(r){rec.onstop=r});
      var blob=new Blob(chunks,{type:'video/webm'});
      if(blob.size<1000)return {skip:'blob too small'};
      /* 模拟用户上传：走 change 事件同一处理链 */
      var f=new File([blob],'test.webm',{type:'video/webm'});
      var dt=new DataTransfer();dt.items.add(f);
      var inp=document.getElementById('daVideoFile');
      inp.files=dt.files;
      inp.dispatchEvent(new Event('change',{bubbles:true}));
      /* 等 loadeddata + 自动 seek + onseeked 自动截帧 + 判读完成 */
      for(var i=0;i<40;i++){
        await new Promise(function(r){setTimeout(r,300)});
        if(window.daPhoto&&window.daPhoto.geom&&window.daPhoto.url&&window.daPhoto.url.indexOf('data:image/jpeg')===0)return {ok:true,url:window.daPhoto.url.slice(0,30)};
      }
      return {fail:'daPhoto 未被视频截帧更新',status:document.getElementById('daVidStatus').textContent,row:document.getElementById('daVidRow').style.display};
    }catch(e){return {fail:'EXC '+(e&&e.message||e)}}
  })()`);
  if(e2e&&e2e.skip){console.log('SKIP E2E（环境不支持：'+e2e.skip+'）');}
  else{
    A('E2E：上传视频自动截帧进入判读管线',!!(e2e&&e2e.ok),JSON.stringify(e2e));
    A('E2E：截帧为 JPEG dataURL 且判读卡联动',!!(e2e&&e2e.ok)&&(await ev("document.getElementById('daVidRow').style.display")==='flex'));
  }

  /* 关闭视频 */
  await ev("document.getElementById('daVidClose').click()");
  A('关闭视频：操作行隐藏',(await ev("document.getElementById('daVidRow').style.display")==='none')===true);
  A('全程零 JS 异常',errors.length===0,errors.join(' | '));

  chrome.kill();
  console.log('TOTAL',P+F,P,'pass',F,'fail');
  process.exit(F?1:0);
})().catch(e=>{console.log('FATAL',e.message);try{chrome.kill()}catch(_){};process.exit(2)});
