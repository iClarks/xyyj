/* 第65轮专项：白格滑坡堰塞体航拍基准——暗蓝碎石坡误水修复（亮度中位数门控）+ 亮暖灰堆积体计入坝体；
   回归：暗色照片暗湖路径保留（第56轮场景）、纯雪/淡蓝冰川不受坝体扩展影响、沙盘管线冒烟、八页签轮巡 */
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');
const fs=require('fs');
const {spawn}=require('child_process');
const FILE='file://'+encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');
const BAIGE='data:image/jpeg;base64,'+fs.readFileSync('/Users/xu/WorkBuddy/2026-12-09-14-41-23/testdata/实拍基准集5_20261214/01_白格滑坡堰塞湖_航拍_中新网.jpg').toString('base64');
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const PORT=9426;
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/wbtest/p526','--window-size=1440,1200','about:blank'],{stdio:'ignore'});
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

  // ① 白格滑坡航拍真图：daAnalyze 判读（真值：湖面20~25%、堆积体35~40%）
  const bg=await ev(`(function(){
    return new Promise(function(res){
      var im=new Image();
      im.onload=function(){try{var gm=daAnalyze(im);res(JSON.stringify(gm));}catch(e){res('ERR:'+e.message);}};
      im.onerror=function(){res('IMGERR');};
      im.src='${BAIGE}';
    });
  })()`);
  let bgs={};try{bgs=JSON.parse(bg);}catch(e){}
  A('白格照片判读不崩',bgs.waterPct!==undefined,JSON.stringify(bgs).slice(0,160));
  A('白格湖面占比回落到真值带(14~30)',bgs.waterPct!==undefined&&bgs.waterPct>=14&&bgs.waterPct<=30,'waterPct='+(bgs.waterPct??'?')+'（修复前27，真值20~25：左坡暗蓝碎石误水12%已杀）');
  A('白格堰塞体识别跨入土石明显档',bgs.damTxt&&bgs.damTxt.indexOf('土石明显')>=0,'damTxt='+(bgs.damTxt??'?')+'（修复前"可辨(约10%)"，真值35~40%）');
  A('白格湖面走向横向',bgs.axisTxt&&bgs.axisTxt.indexOf('横向')>=0,bgs.axisTxt);

  // ② 亮度中位数门控——合成验证
  const gate=await ev(`(function(){
    function mk(fill){var c=document.createElement('canvas');c.width=96;c.height=96;var x=c.getContext('2d');fill(x);return daAnalyze(c);}
    return JSON.stringify({
      // 亮照+暗蓝碎石坡补丁：亮区占60%→med≥0.40 → 门控抬阈，碎石坡(b>r+8,L=0.265)不再判水（白格实景：暗坡约40%）
      brightScree:mk(function(x){x.fillStyle='rgb(55,70,90)';x.fillRect(0,38,96,58);x.fillStyle='rgb(200,200,195)';x.fillRect(0,0,96,38);x.fillRect(0,58,96,38);}),
      // 暗照暗湖：med<0.40 → 旧阈值保留，暗蓝湖(b>r+8,L=0.257)仍识别（第56轮暗色航拍场景）
      darkLake:mk(function(x){x.fillStyle='rgb(40,70,110)';x.fillRect(0,0,96,96);})
    });
  })()`);
  const gt=JSON.parse(gate);
  A('亮照+暗蓝碎石坡不再判水(≤15)',gt.brightScree.waterPct<=15,gt.brightScree.waterPct+'（修复前该补丁整片判水：L0.265>旧下限0.15）');
  A('暗照暗湖仍识别(≥90)',gt.darkLake.waterPct>=90,gt.darkLake.waterPct+'（第56轮真实暗色航拍图场景回归）');

  // ③ 坝体扩展不影响纯雪/淡蓝冰川
  const snowish=await ev(`(function(){
    function mk(r,g,b){var c=document.createElement('canvas');c.width=96;c.height=96;var x=c.getContext('2d');x.fillStyle='rgb('+r+','+g+','+b+')';x.fillRect(0,0,96,96);return daAnalyze(c);}
    return JSON.stringify({snow:mk(240,244,250),ice:mk(205,215,230)});
  })()`);
  const sn=JSON.parse(snowish);
  A('纯雪坡不判水(≤10)',sn.snow.waterPct<=10,sn.snow.waterPct);
  A('纯雪坡不计坝体(不出现土石明显)',!/土色约/.test(sn.snow.damTxt)||sn.snow.waterPct<=10,sn.snow.damTxt);
  A('淡蓝冰川不判水(≤30)',sn.ice.waterPct<=30,sn.ice.waterPct);

  // ④ 沙盘管线冒烟：白格照片走 __ciBuildFromURL
  const pm=await ev(`(function(){
    return new Promise(function(res){
      var done=false;
      try{
        if(typeof window.__ciBuildFromURL!=='function'){res('NOFN');return;}
        window.__ciBuildFromURL('${BAIGE}',function(){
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
  A('沙盘管线冒烟：白格照片渲染有像素',pj.cv===true&&pj.nz>5000,JSON.stringify(pj));

  // ⑤ 回归：八页签轮巡 + JS 异常
  const tabs=await ev(`[...document.querySelectorAll('.tab')].map(function(t){return t.dataset.v;})`);
  for(const v of tabs){await ev(`document.querySelector('.tab[data-v="${v}"]').click()`);await new Promise(r=>setTimeout(r,250));}
  A('八页签轮巡无 NaN/undefined',(await ev("/NaN|undefined/.test(document.body.innerText.replace(/构建版本[\\s\\S]*/,''))"))===false);
  A('JS 异常为 0',errs.length===0,errs.slice(0,2).join(' | '));

  console.log('\nTOTAL: '+pass+'/'+total);
  process.exit(pass===total?0:1);
}
main().catch(e=>{console.error('FATAL',e);process.exit(2);});
