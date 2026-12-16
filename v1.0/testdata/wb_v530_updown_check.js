/* v5.2.12 专项（第70轮）：上下游方向修复
   覆盖：真实壅塞湖视频帧（湖在右上）lakeC 落在湖体、上游端在湖侧 / 合成图湖在下方时上游端随湖走（不再硬编码"图上方=上游"）/ 无水体回退 / 沙盘标注绘制 */
const fs=require('fs'),http=require('http');
const {spawn}=require('child_process');
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const FILE='/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html';
const FRAME='/Users/xu/WorkBuddy/2026-12-09-14-41-23/testdata/实拍基准集6_20261215/01_壅塞湖溃坝视频帧_抖音.jpg';
let P=0,F=0;
function A(name,cond,info){ if(cond){P++;console.log('PASS',name);}else{F++;console.log('FAIL',name,info||'');} }

const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port=9416',
   '--user-data-dir=/tmp/wb_chrome_70','about:blank'],{stdio:'ignore'});

function getTabs(){return new Promise(res=>{const g=()=>{http.get('http://127.0.0.1:9416/json',r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){setTimeout(g,300)}})}).on('error',()=>setTimeout(g,300))};g()})}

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
  A('零 JS 异常（加载期）',errors.length===0,errors.join('|'));

  /* ① 真实视频帧：湖在右上——lakeC 应在湖体（右上象限），上游端 y < 下游端 y（湖在图上侧） */
  const B64=fs.readFileSync(FRAME).toString('base64');
  const st1=await ev(`(function(){return new Promise(function(res){
    window.__ciBuildFromURL('data:image/jpeg;base64,${B64}',function(s){
      if(!s){res(JSON.stringify({err:'no st'}));return;}
      var ax=s.axis[0],ay=s.axis[1],cx=s.center[0],cy=s.center[1];
      res(JSON.stringify({lakeC:s.lakeC,axis:s.axis,center:s.center,
        upEnd:[cx+ax*0.30,cy+ay*0.30],dnEnd:[cx-ax*0.30,cy-ay*0.30]}));
    });
  });})()`);
  const s1=JSON.parse(st1);
  A('视频帧建模成功',!s1.err,s1.err||'');
  if(!s1.err){
    A('视频帧 lakeC 存在（湖体被识别）',!!s1.lakeC,JSON.stringify(s1.lakeC));
    A('lakeC 落在湖体（右上象限 x>0.5,y<0.45）',s1.lakeC&&s1.lakeC[0]>0.5&&s1.lakeC[1]<0.45,JSON.stringify(s1.lakeC));
    A('上游端在湖侧（upEnd y < dnEnd y，湖在图上侧）',s1.upEnd[1]<s1.dnEnd[1],JSON.stringify({up:s1.upEnd,dn:s1.dnEnd}));
    A('标注锚定湖体质心（upEnd/dnEnd 距 lakeC 等距；旧管线 center 混入误判水+急流时此距不等）',Math.abs(Math.hypot(s1.upEnd[0]-s1.lakeC[0],s1.upEnd[1]-s1.lakeC[1])-Math.hypot(s1.dnEnd[0]-s1.lakeC[0],s1.dnEnd[1]-s1.lakeC[1]))<0.02,JSON.stringify({up:s1.upEnd,dn:s1.dnEnd,lake:s1.lakeC}));
  }

  /* ② 合成图：湖在画面下方——上游端必须随湖走（旧的"图上方=上游"会判反） */
  await ev(`(function(){
    var c=document.createElement('canvas');c.width=200;c.height=200;
    var x=c.getContext('2d');
    x.fillStyle='rgb(133,134,123)';x.fillRect(0,0,200,200);   // 灰白坡体
    x.fillStyle='rgb(55,95,145)';                              // 深蓝梯形湖在下方（上窄下宽→质量偏重侧=湖体深处=图下方）
    x.beginPath();x.moveTo(75,60);x.lineTo(125,60);x.lineTo(165,200);x.lineTo(35,200);x.closePath();x.fill();
    window.__t_updown=c.toDataURL('image/jpeg',0.9);
  })()`);
  const st2=await ev(`(function(){return new Promise(function(res){
    window.__ciBuildFromURL(window.__t_updown,function(s){
      if(!s){res(JSON.stringify({err:'no st'}));return;}
      var ax=s.axis[0],ay=s.axis[1],cx=s.center[0],cy=s.center[1];
      res(JSON.stringify({lakeC:s.lakeC,center:s.center,
        upEnd:[cx+ax*0.30,cy+ay*0.30],dnEnd:[cx-ax*0.30,cy-ay*0.30]}));
    });
  });})()`);
  const s2=JSON.parse(st2);
  A('合成图（湖在下）建模成功',!s2.err,s2.err||'');
  if(!s2.err){
    A('湖在下方时 lakeC 在下半（y>0.5）',s2.lakeC&&s2.lakeC[1]>0.5,JSON.stringify(s2.lakeC));
    A('湖在下方时上游端 y > 下游端 y（上游随湖走，不再硬编码图上方）',s2.upEnd[1]>s2.dnEnd[1],JSON.stringify({up:s2.upEnd,dn:s2.dnEnd}));
  }

  /* ③ 无水体回退：纯土色图——默认轴竖直指上，上游端在上 */
  await ev(`(function(){
    var c=document.createElement('canvas');c.width=200;c.height=200;
    var x=c.getContext('2d');
    x.fillStyle='rgb(150,110,60)';x.fillRect(0,0,200,200);
    window.__t_noland=c.toDataURL('image/jpeg',0.9);
  })()`);
  const st3=await ev(`(function(){return new Promise(function(res){
    window.__ciBuildFromURL(window.__t_noland,function(s){
      if(!s){res(JSON.stringify({err:'no st'}));return;}
      res(JSON.stringify({lakeC:s.lakeC,axis:s.axis,center:s.center}));
    });
  });})()`);
  const s3=JSON.parse(st3);
  A('无水体图建模成功',!s3.err,s3.err||'');
  A('无水体时 lakeC 为空',s3.lakeC===null,JSON.stringify(s3.lakeC));
  A('无水体时默认轴竖直指上（ay<0）',s3.axis[0]===0&&s3.axis[1]<0,JSON.stringify(s3.axis));

  /* ④ 沙盘标注端到端：真实帧走 daLoadPhoto，上游标注应绘制成功（tag 函数画布上有内容且零异常） */
  await ev('(function(){try{localStorage.clear();}catch(e){}})()');
  await ev(`daLoadPhoto('data:image/jpeg;base64,${B64}')`);
  await new Promise(r=>setTimeout(r,2500));
  A('真实帧上传零 JS 异常',errors.length===0,errors.join('|'));
  A('沙盘画布有上游色系标注点（蓝#0ea5e9）',(await ev(`(function(){
    var cv=document.getElementById('photoModelCv');
    var d=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;
    var n=0;
    for(var i=0;i<d.length;i+=4){var r=d[i],g=d[i+1],b=d[i+2];
      if(Math.abs(r-14)<26&&Math.abs(g-165)<26&&Math.abs(b-233)<26)n++;}
    return n>3;
  })()`))===true);

  console.log('===== TOTAL: '+(P+F)+' '+P+' pass '+F+' fail =====');
  chrome.kill();process.exit(F?1:0);
})().catch(e=>{console.log('FATAL',e.message);chrome.kill();process.exit(2)});
