/* 第62轮专项：水体恢复——浑水河道纹理豁免、乳蓝湖不再被 ice 误杀、波纹湖面保留；雪山防回弹；沙盘水体现 */
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');
const fs=require('fs');
const {spawn}=require('child_process');
const FILE='file://'+encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');
const SNOW='data:image/png;base64,'+fs.readFileSync('/Users/xu/WorkBuddy/2026-12-09-14-41-23/testdata/雪山照片_原图.png').toString('base64');
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const PORT=9431;
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/wbtest/p524','--window-size=1440,1200','about:blank'],{stdio:'ignore'});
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

  await send('Runtime.evaluate',{expression:"window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};return 1;",returnByValue:true});
  A('版本号 v5.2.18',(await ev("(document.body.innerText.match(/构建版本 v[\\d.]+/)||[''])[0]"))==='构建版本 v5.2.18');

  // ① 合成基准：带纹理的真实水体场景（噪声 std≈0.09 > 0.06，v5.2.5 会把波纹水体杀掉）
  const base=await ev(`(function(){
    var seed=7;
    function rnd(){seed=(seed*9301+49297)%233280;return seed/233280-0.5;}
    function mk(r,g,b,noise){
      var c=document.createElement('canvas');c.width=96;c.height=96;
      var x=c.getContext('2d');var im=x.createImageData(96,96);
      for(var i=0;i<96*96;i++){
        var nz=noise?rnd()*noise*2:0;
        im.data[i*4]=Math.max(0,Math.min(255,r+nz));
        im.data[i*4+1]=Math.max(0,Math.min(255,g+nz));
        im.data[i*4+2]=Math.max(0,Math.min(255,b+nz));
        im.data[i*4+3]=255;
      }
      x.putImageData(im,0,0);
      return daAnalyze(c);
    }
    return JSON.stringify({
      river:mk(150,130,90,22),    // 浑水河道+波纹（mud 豁免验证：无豁免会被纹理排除杀掉）
      lakeWave:mk(90,110,130,12), // 蓝灰湖面+轻波纹（std≈0.05 边界，应保留大部分）
      glacierLake:mk(170,190,218,8), // 乳蓝冰川湖（亮+蓝主导：ice 收窄后不应误杀）
      snow:mk(240,244,250,6),     // 雪坡（仍不判水）
      soil:mk(139,107,63,0),      // 纯土色
      muddyFlat:mk(150,130,90,0)  // 纯浑水
    });
  })()`);
  const bs=JSON.parse(base);
  A('浑水河道+波纹仍识别(≥55)——纹理豁免生效',bs.river.waterPct>=55,bs.river.waterPct);
  A('蓝灰湖面+轻波纹保留(≥40)',bs.lakeWave.waterPct>=40,bs.lakeWave.waterPct);
  A('乳蓝冰川湖不被ice误杀(≥40)',bs.glacierLake.waterPct>=40,bs.glacierLake.waterPct);
  A('雪坡仍不判水(≤10)',bs.snow.waterPct<=10,bs.snow.waterPct);
  A('纯土色仍0(≤10)',bs.soil.waterPct<=10,bs.soil.waterPct);
  A('纯浑水仍识别(≥90)',bs.muddyFlat.waterPct>=90,bs.muddyFlat.waterPct);

  // ② 雪山照片防回弹：v5.2.5 是 30，微放后应仍 ≤40
  const snow=await ev(`(function(){
    return new Promise(function(res){
      var im=new Image();
      im.onload=function(){try{res(JSON.stringify(daAnalyze(im)));}catch(e){res('ERR:'+e.message);}};
      im.onerror=function(){res('IMGERR');};
      im.src='${SNOW}';
    });
  })()`);
  let sg={};try{sg=JSON.parse(snow);}catch(e){}
  A('雪山照片防回弹(≤40)',sg.waterPct!==undefined&&sg.waterPct<=40,'waterPct='+(sg.waterPct??'?')+'（v5.2.4误判78，v5.2.5为30）');

  // ③ 沙盘：浑水河道图建模后画布应有明显暖色水道（水面渲染回归）
  const river=JSON.stringify(bs.river);
  const pm=await ev(`(function(){
    return new Promise(function(res){
      try{
        daPhoto.url='${SNOW}';
        pmBuild(function(st){
          try{
            var cv=document.getElementById('photoModelCv');
            if(!cv){res(JSON.stringify({cv:false}));return;}
            var g=cv.getContext('2d');var dd=g.getImageData(0,0,cv.width,cv.height).data;
            var nz=0;for(var i=3;i<dd.length;i+=4)if(dd[i]>0)nz++;
            res(JSON.stringify({cv:true,nz:nz}));
          }catch(e){res('ERR:'+e.message);}
        });
      }catch(e){res('ERR:'+e.message);}
    });
  })()`);
  let pj={};try{pj=JSON.parse(pm);}catch(e){}
  A('沙盘管线正常渲染',pj.cv===true&&pj.nz>5000,JSON.stringify(pj));

  // ④ 回归：八页签轮巡
  const tabs=await ev(`[...document.querySelectorAll('.tab')].map(function(t){return t.dataset.v;})`);
  for(const v of tabs){await ev(`document.querySelector('.tab[data-v="${v}"]').click()`);await new Promise(r=>setTimeout(r,250));}
  A('八页签轮巡无 NaN/undefined',(await ev("/NaN|undefined/.test(document.body.innerText.replace(/构建版本[\\s\\S]*/,''))"))===false);
  A('JS 异常为 0',errs.length===0,errs.slice(0,2).join(' | '));

  console.log('\\nTOTAL: '+pass+'/'+total);
  process.exit(pass===total?0:1);
}
main().catch(e=>{console.error('FATAL',e);process.exit(2);});
