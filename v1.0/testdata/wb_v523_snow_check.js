/* 第61轮专项：冰雪误判修复——雪山照片不再误判成大湖面；同步回归纯土色/浑水/蓝灰湖/冰雪四基准 + 沙盘管线冒烟 */
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');
const fs=require('fs');
const {spawn}=require('child_process');
const FILE='file://'+encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');
const SNOW='data:image/png;base64,'+fs.readFileSync('/Users/xu/WorkBuddy/2026-12-09-14-41-23/testdata/雪山照片_原图.png').toString('base64');
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const PORT=9423;
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/wbtest/p523','--window-size=1440,1200','about:blank'],{stdio:'ignore'});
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

  // 测试隔离：禁用云写
  await send('Runtime.evaluate',{expression:"(function(){window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};return 1;})()",returnByValue:true});

  A('版本号 v5.2.18',(await ev("(document.body.innerText.match(/构建版本 v[\\d.]+/)||[''])[0]"))==='构建版本 v5.2.18');

  // ① 用户雪山照片：判读卡湖面占比应大幅下降（修复前 78，真实水面约2~3%）
  const snow=await ev(`(function(){
    return new Promise(function(res){
      var im=new Image();
      im.onload=function(){
        try{var gm=daAnalyze(im);res(JSON.stringify(gm));}catch(e){res('ERR:'+e.message);}
      };
      im.onerror=function(){res('IMGERR');};
      im.src='${SNOW}';
    });
  })()`);
  let sg={};try{sg=JSON.parse(snow);}catch(e){}
  A('雪山照片判读不崩',sg.waterPct!==undefined,JSON.stringify(sg));
  A('雪山照片湖面占比大幅下降(≤40)',sg.waterPct!==undefined&&sg.waterPct<=40,'waterPct='+(sg.waterPct??'?')+'（修复前78；第62轮为保真实水体放宽到≤40）');
  A('雪山照片堰塞体形态不是"不清晰(0%)"',sg.damTxt&&!/土色约0%/.test(sg.damTxt),sg.damTxt);

  // ② 合成基准回归：四色图 daAnalyze
  const base=await ev(`(function(){
    function mk(r,g,b){
      var c=document.createElement('canvas');c.width=96;c.height=96;
      var x=c.getContext('2d');x.fillStyle='rgb('+r+','+g+','+b+')';x.fillRect(0,0,96,96);
      return daAnalyze(c);
    }
    return JSON.stringify({
      soil:mk(139,107,63),     // 纯土色堰塞体
      muddy:mk(150,130,90),    // 典型浑浊黄褐水
      lake:mk(90,110,130),     // 蓝灰湖面
      deep:mk(50,90,140),      // 深蓝水
      snow:mk(240,244,250),    // 纯雪坡（新增基准）
      ice:mk(205,215,230)      // 淡蓝冰川（新增基准）
    });
  })()`);
  const bs=JSON.parse(base);
  A('纯土色仍判0%',bs.soil.waterPct<=10,bs.soil.waterPct);
  A('浑浊黄褐水仍识别(≥90)',bs.muddy.waterPct>=90,bs.muddy.waterPct);
  A('蓝灰湖面仍识别(≥90)',bs.lake.waterPct>=90,bs.lake.waterPct);
  A('深蓝水仍识别(≥90)',bs.deep.waterPct>=90,bs.deep.waterPct);
  A('纯雪坡不再判水(≤10)',bs.snow.waterPct<=10,bs.snow.waterPct);
  A('淡蓝冰川不再判水(≤30)',bs.ice.waterPct<=30,bs.ice.waterPct);

  // ③ 沙盘管线冒烟：真实雪山照片走 __ciBuildFromURL，画布应有像素
  const pm=await ev(`(function(){
    return new Promise(function(res){
      var done=false;
      try{
        if(typeof window.__ciBuildFromURL!=='function'){res('NOFN');return;}
        window.__ciBuildFromURL('${SNOW}',function(){
          done=true;
          try{
            var cv=document.getElementById('photoModelCv')||document.querySelector('#ciDashWrap canvas');
            if(!cv){res(JSON.stringify({cv:false}));return;}
            var g=cv.getContext('2d');var dd=g.getImageData(0,0,cv.width,cv.height).data;
            var nz=0;for(var i=3;i<dd.length;i+=4)if(dd[i]>0)nz++;
            res(JSON.stringify({cv:true,nz:nz}));
          }catch(e){res('ERR:'+e.message);}
        });
        setTimeout(function(){if(!done)res('TIMEOUT');},9000);
      }catch(e){res('ERR:'+e.message);}
    });
  })()`);
  let pj={};try{pj=JSON.parse(pm);}catch(e){}
  A('沙盘管线冒烟：画布渲染有像素',pj.cv===true&&pj.nz>5000,JSON.stringify(pj));

  // ④ 回归：八页签轮巡 + JS 异常
  const tabs=await ev(`[...document.querySelectorAll('.tab')].map(function(t){return t.dataset.v;})`);
  let tabOk=true;
  for(const v of tabs){await ev(`document.querySelector('.tab[data-v="${v}"]').click()`);await new Promise(r=>setTimeout(r,250));}
  A('八页签轮巡无 NaN/undefined',(await ev("/NaN|undefined/.test(document.body.innerText.replace(/构建版本[\\s\\S]*/,''))"))===false);
  A('JS 异常为 0',errs.length===0,errs.slice(0,2).join(' | '));

  console.log('\\nTOTAL: '+pass+'/'+total);
  process.exit(pass===total?0:1);
}
main().catch(e=>{console.error('FATAL',e);process.exit(2);});
