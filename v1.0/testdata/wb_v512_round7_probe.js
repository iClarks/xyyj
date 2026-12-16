/* 第46轮自检探针：数据复算 + 八页巡检 + 照片功能边界（内存级，不写云端） */
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');
const {spawn}=require('child_process');
const FILE='file://'+encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const PORT=9390;
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/wbtest/pr7','about:blank'],{stdio:'ignore'});
  let t=null;for(let i=0;i<15;i++){await new Promise(r=>setTimeout(r,1000));try{t=JSON.parse(await get('http://127.0.0.1:'+PORT+'/json'));break;}catch(e){}}
  if(!t)throw new Error('chrome devtools not up');
  const ws=new WebSocket(t.find(x=>x.type==='page').webSocketDebuggerUrl);
  let id=0;const pend={};const errs=[];
  function send(m,pa){return new Promise(r=>{const i=++id;pend[i]=r;ws.send(JSON.stringify({id:i,method:m,params:pa}));});}
  ws.on('message',m=>{const d=JSON.parse(m);if(d.id&&pend[d.id]){pend[d.id](d.result);delete pend[d.id];}
    if(d.method==='Runtime.exceptionThrown')errs.push(JSON.stringify(d.params.exceptionDetails).slice(0,220));});
  await new Promise(r=>ws.on('open',r));
  await send('Runtime.enable');await send('Page.enable');
  await send('Page.navigate',{url:FILE});
  await new Promise(r=>setTimeout(r,3500));
  const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r.exceptionDetails?'EXC:'+JSON.stringify(r.exceptionDetails).slice(0,180):r.result.value;};

  console.log('===== A. 数据一致性独立复算 =====');
  const calc=await ev(`(function(){var r=damData[0].recs,last=r[r.length-1],cut=r.filter(function(x){return x.stage==='cut'});
    return JSON.stringify({
      chute:(24.3-13.5).toFixed(1),
      pct:(10.8/24.3*100).toFixed(1),
      threat:Math.round(100*114/312),
      sub:last.sub, disp:last.disp, thr:damData[0].threshold,
      subOver:last.sub>=damData[0].threshold, dispOver:last.disp>=damData[0].threshold,
      recs:r.length, dams:damData.length, hazards:hazards.length
    });})()`);
  console.log(calc);

  console.log('\n===== B. 八页巡检（NaN/undefined/异常） =====');
  const tabs=await ev(`[...document.querySelectorAll('.tab')].map(function(t){return t.dataset.v;})`);
  for(const v of tabs){
    await ev(`document.querySelector('.tab[data-v="${v}"]').click()`);
    await new Promise(r=>setTimeout(r,350));
    const ctx=await ev(`(function(){var box=document.getElementById('v-${v}');var t=box?box.innerText:'';
      var bad=[];['NaN','undefined'].forEach(function(w){var i=t.indexOf(w);if(i>=0)bad.push(w+'@'+t.slice(Math.max(0,i-25),i+25).replace(/\\n/g,' '));});
      return bad.join(' | ')||'clean';})()`);
    console.log('  ['+v+'] '+ctx);
  }
  console.log('  JS异常数: '+errs.length+(errs.length?' :: '+errs.slice(0,3).join(' ; '):''));

  console.log('\n===== C. 照片功能边界（内存级，spy 阻止写云端） =====');
  // 安装 spy：阻止 saveDams / cloudSyncImages 真实写入，记录调用次数
  await ev(`(function(){
    window.__spy={saveDams:0,syncImg:0};
    window.__origSaveDams=window.saveDams;
    window.saveDams=function(){window.__spy.saveDams++;};
    window.__origSyncImg=window.cloudSyncImages;
    window.cloudSyncImages=function(){window.__spy.syncImg++;};
    return 'spy-installed';
  })()`);

  // C1: demo/live 切换是否用固定快照覆盖 damData（数据丢失风险）
  const c1=await ev(`(function(){
    window.__spy.saveDams=0;
    daPhoto={url:'data:image/png;base64,AAAA',geom:{waterPct:12,axisTxt:'t',damTxt:'d'},rec:null};
    daDemoSnap=JSON.parse(JSON.stringify(damData));
    var L1=damData[0].recs.length;
    daSetMode('demo');
    // 模拟用户在其它页「录入本期复测」新增一条真实数据
    damData[0].recs.push({d:'12-25',stage:'cut',pile:24.3,sub:88,disp:45,wl:13.5,lake:114,manual:true});
    var L2=damData[0].recs.length;
    // 切回照片模式
    daSetMode('live');
    var hasManual=damData[0].recs.some(function(r){return r.manual;});
    return JSON.stringify({snapshotLen:L1,afterAddLen:L2,manualSurvivesLive:hasManual,saveDamsCalls:window.__spy.saveDams});
  })()`);
  console.log('  C1 demo→录入→live 数据保留: '+c1);

  // C2: 照片记录写入 damData 并触发 saveDams（全局污染风险）
  const c2=await ev(`(function(){
    window.__spy.saveDams=0;
    daDemoSnap=JSON.parse(JSON.stringify(damData));
    daPhoto={url:'data:image/png;base64,AAAA',geom:{waterPct:12,axisTxt:'t',damTxt:'d'},
      rec:{d:'12-26',stage:'cut',pile:24.3,sub:90,disp:46,wl:13.5,lake:114,photo:true}};
    daSetMode('live');
    var hasPhoto=damData[0].recs.some(function(r){return r.photo;});
    return JSON.stringify({photoRecInDamData:hasPhoto,saveDamsCalls:window.__spy.saveDams});
  })()`);
  console.log('  C2 照片记录进入共享damData并写回: '+c2);

  // C3: 云端有photo记录时，新页面 demo 模式是否残留（demo污染风险）
  const c3=await ev(`(function(){
    // 模拟云端pull后damData含photo记录（别人生成的）
    damData[0].recs.push({d:'12-26',stage:'cut',pile:24.3,sub:90,disp:46,wl:13.5,lake:114,photo:true});
    daDemoSnap=null; daPhoto={url:'',geom:null,rec:null};
    daSetMode('demo');
    var photoInDemo=damData[0].recs.some(function(r){return r.photo;});
    return JSON.stringify({photoStaysInDemo:photoInDemo,status:document.getElementById('photoStatus').textContent});
  })()`);
  console.log('  C3 无照片用户demo模式残留photo记录: '+c3);

  // C4: 清除是否过滤所有photo记录（含他人）
  const c4=await ev(`(function(){
    // 造两条photo记录（模拟本人+他人）
    daDemoSnap=null;
    var mine={d:'12-26',stage:'cut',pile:24.3,sub:90,disp:46,wl:13.5,lake:114,photo:true};
    var other={d:'12-27',stage:'cut',pile:24.3,sub:92,disp:48,wl:13.5,lake:114,photo:true};
    var test=[mine,other];
    var filtered=test.filter(function(r){return !r.photo;});
    return JSON.stringify({inputPhotoRecs:test.length,afterClear:filtered.length,source:'photoClear: d.recs.filter(!r.photo)'});
  })()`);
  console.log('  C4 清除过滤全部photo记录: '+c4);

  // C5: 日期重复
  const c5=await ev(`(function(){
    damData=JSON.parse(JSON.stringify(daDemoSnap||damData));
    damData[0].recs=damData[0].recs.filter(function(r){return !r.photo;});
    daPhoto={url:'data:image/png;base64,AAAA',geom:{waterPct:12,axisTxt:'t',damTxt:'d'},
      rec:{d:'10-20',stage:'cut',pile:24.3,sub:75,disp:36,wl:13.5,lake:114,photo:true}};
    daSetMode('live');
    var dup=damData[0].recs.filter(function(r){return r.d==='10-20';}).length;
    return JSON.stringify({date1020Count:dup});
  })()`);
  console.log('  C5 与演示数据同日期时重复条数: '+c5);

  // 还原 spy
  await ev(`(function(){window.saveDams=window.__origSaveDams;window.cloudSyncImages=window.__origSyncImg;return 'restored';})()`);

  console.log('\n===== D. 云同步状态 =====');
  const cloud=await ev(`JSON.stringify({loaded:window.__cloudSDKLoaded===true,ready:(typeof cloudReady!=='undefined')?cloudReady:'undef',badge:document.getElementById('cloudBadge')?document.getElementById('cloudBadge').textContent:'no-el'})`);
  console.log('  '+cloud);

  ws.close();ch.kill();process.exit(0);
}
main().catch(e=>{console.error('ERR',e);process.exit(2);});
