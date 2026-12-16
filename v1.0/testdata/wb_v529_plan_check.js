/* v5.2.12 专项（第68轮）：平面判读地图 + 三维建模精化
   覆盖：UI 存在与初始隐藏 / 平面图分类填色（湖面蓝/堰塞体橙棕/图例文字）/ 主轴虚线 / 三维精化（坝体隆起：坝区H>湖心H；湖盆梯度：湖心H<湖缘H）/ 照片管线回归 */
const fs=require('fs'),http=require('http');
const {spawn}=require('child_process');
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const FILE='/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html';
let P=0,F=0;
function A(name,cond,info){ if(cond){P++;console.log('PASS',name);}else{F++;console.log('FAIL',name,info||'');} }

const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port=9414',
   '--user-data-dir=/tmp/wb_chrome_68','about:blank'],{stdio:'ignore'});

function getTabs(){return new Promise(res=>{const g=()=>{http.get('http://127.0.0.1:9414/json',r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){setTimeout(g,300)}})}).on('error',()=>setTimeout(g,300))};g()})}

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
  A('平面图画布存在',(await ev("!!document.getElementById('photoPlanCv')"))===true);
  /* 云端会把上次会话照片拉回（设计行为），先清本态再验证空态隐藏 */
  await ev("(function(){try{localStorage.removeItem('daPhoto_v1');}catch(e){}daPhoto={url:'',geom:null,rec:null};pmRenderCard();})()");
  A('无照片时地图行隐藏',(await ev("document.getElementById('photoModelRow').style.display"))==='none');
  A('绘图入口 __ciDrawPlan 存在',(await ev("typeof window.__ciDrawPlan==='function'"))===true);

  /* 合成图：上 33% 深蓝湖面 + 下 67% 土色堰塞体（水体占比 <35% 守卫线，双管线判读均有效） */
  await ev(`(function(){
    var c=document.createElement('canvas');c.width=220;c.height=220;
    var x=c.getContext('2d');
    x.fillStyle='rgb(50,90,140)';x.fillRect(0,0,220,72);      // 深蓝湖
    x.fillStyle='rgb(150,110,60)';x.fillRect(0,72,220,148);   // 土色堰塞体
    window.__t_url2=c.toDataURL('image/jpeg',0.9);
  })()`);
  await ev("daLoadPhoto(window.__t_url2)");
  await new Promise(r=>setTimeout(r,1500));
  A('上传后模型行显示',(await ev("document.getElementById('photoModelRow').style.display")==='block')===true);
  A('三维沙盘已绘制（非空白）',(await ev("(function(){var cv=document.getElementById('photoModelCv');var d=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;var n=0;for(var i=0;i<d.length;i+=4){if(d[i]||d[i+1]||d[i+2])n++;}return n>500;})()"))===true);

  /* 平面图内容断言：分类填色像素统计 */
  const px=await ev(`(function(){
    var cv=document.getElementById('photoPlanCv');
    if(!cv.width)return null;
    var d=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;
    var blue=0,amber=0,white=0,dark=0;
    for(var i=0;i<d.length;i+=4){
      var r=d[i],g=d[i+1],b=d[i+2];
      if(b>120&&b>r+30&&g>b-70&&r<110)blue++;
      else if(r>150&&r>b+50&&g>r-70)amber++;
      else if(r>225&&g>228&&b>232)white++;
      else if(r<90&&g<90&&b<90)dark++;
    }
    return {blue:blue,amber:amber,white:white,dark:dark,total:d.length/4};
  })()`);
  A('平面图含湖面蓝色填色',!!(px&&px.blue>200),'blue='+(px&&px.blue));
  A('平面图含堰塞体橙棕填色',!!(px&&px.amber>200),'amber='+(px&&px.amber));
  A('平面图含主轴/标注层（近白像素）',!!(px&&px.white>30),'white='+(px&&px.white));
  A('平面图含图例/标题文字（深色像素）',!!(px&&px.dark>50),'dark='+(px&&px.dark));

  /* 三维精化断言：直接取建模状态 st 检查高程场 */
  const stq=await ev(`new Promise(function(res){
    window.__ciBuildFromURL(window.__t_url2,function(s){
      if(!s||!s.ready||!s.DAM){res(null);return;}
      var wc=0,wm=0,ec=0,em=0,dc=0,dm=0;
      for(var i=0;i<s.H.length;i++){
        if(s.WATER[i]>0.60){wm+=s.H[i];wc++;}
        else if(s.WATER[i]>0.45){em+=s.H[i];ec++;}
        if(s.DAM[i]>0.5&&s.WATER[i]<0.2){dm+=s.H[i];dc++;}
      }
      res({damH:dc?dm/dc:-1,damN:dc,ctrH:wc?wm/wc:-1,ctrN:wc,edgeH:ec?em/ec:-1,edgeN:ec,wf:s.waterFrac});
    });
  })`);
  A('st 含 DAM 掩膜',!!(stq&&stq.damN>50),'damN='+(stq&&stq.damN));
  A('精化①坝体隆起：坝区高程明显高于湖心',(!!(stq&&stq.damN>50&&stq.ctrN>50))&&(stq.damH-stq.ctrH)>=0.05,'damH='+(stq&&stq.damH&&stq.damH.toFixed(3))+' ctrH='+(stq&&stq.ctrH&&stq.ctrH.toFixed(3)));
  A('精化②湖盆梯度：湖心比湖缘更深',(!!(stq&&stq.ctrN>50&&stq.edgeN>20))&&(stq.edgeH-stq.ctrH)>=0.005,'edgeH='+(stq&&stq.edgeH&&stq.edgeH.toFixed(3))+' ctrH='+(stq&&stq.ctrH&&stq.ctrH.toFixed(3)));

  /* 视频帧同一管线：daPhoto 已是 dataURL，平面图与沙盘同步（v528 已覆盖 E2E，这里验证当前画面两个视图都有内容） */
  A('照片判读卡联动正常',(await ev("document.getElementById('prWater').textContent.indexOf('%')>=0"))===true);
  A('全程零 JS 异常',errors.length===0,errors.join(' | '));

  chrome.kill();
  console.log('TOTAL',P+F,P,'pass',F,'fail');
  process.exit(F?1:0);
})().catch(e=>{console.log('FATAL',e.message);try{chrome.kill()}catch(_){};process.exit(2)});
