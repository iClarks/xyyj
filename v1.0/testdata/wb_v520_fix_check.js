// v5.2.12 第52轮专项：①照片按所选坝写入 ②同日撞日覆盖 ③photoClear 收窄 + 回归
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');const {spawn}=require('child_process');
const FILE='file://'+encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const PORT=9433;
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/wbtest/v519f','--window-size=1440,1200','about:blank'],{stdio:'ignore'});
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
  // 覆盖 confirm 自动确认
  await ev("window.confirm=function(){return true;};window.__saveConfirm=window.confirm;");
  // 隔离+种子重置
  await ev("(function(){window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};if(typeof DAM_SEED!=='undefined'){damData=JSON.parse(JSON.stringify(DAM_SEED));try{localStorage.setItem(DAM_KEY,JSON.stringify(damData));}catch(e){}rerenderCloudData();}return 1;})()");

  console.log('===== A. 版本与下拉 =====');
  A('版本 v5.2.18',(await ev("(document.body.innerText.match(/构建版本 v[\\d.]+/)||[''])[0]"))==='构建版本 v5.2.18');
  A('phDam 下拉存在且 3 个选项',await ev("document.querySelectorAll('#phDam option').length===3")===true);
  A('下拉文案含三座坝名',await ev("(function(){var t=[...document.querySelectorAll('#phDam option')].map(o=>o.textContent).join('|');return t.indexOf('主坝')>=0&&t.indexOf('次级坝')>=0&&t.indexOf('小坝')>=0;})()")===true);

  console.log('===== B. 修复②：照片按所选坝写入 =====');
  await ev(`document.querySelector('.tab[data-v="dash"]').click()`);await new Promise(r=>setTimeout(r,400));
  // 选次级坝（idx=1），上传照片并生成分析
  await ev(`(function(){
    document.getElementById('phDam').value='1';
    daPhoto={url:'data:image/png;base64,iVBORw0KGgo=',geom:{waterPct:12,axisTxt:'t',damTxt:'d'},rec:null};
    daRenderPhoto();
    document.getElementById('phDate').value='12-20';
    document.getElementById('phSub').value='7';
    document.getElementById('phDisp').value='6';
    document.getElementById('photoApply').click();
    return 1;
  })()`);
  await new Promise(r=>setTimeout(r,300));
  A('记录写入次级坝（非主坝）',await ev("(function(){var r=damData[1].recs[damData[1].recs.length-1];return r.d==='12-20'&&r.photo===true&&r.sub===7;})()")===true);
  A('主坝无新 photo 记录',await ev("!damData[0].recs.some(function(r){return r.photo;})")===true);
  A('记录带归属字段 dam=1',await ev("damData[1].recs[damData[1].recs.length-1].dam===1")===true);
  A('状态栏显示归属坝名',await ev("document.getElementById('photoStatus').textContent.indexOf('次级坝')>=0")===true);
  // 切回主坝再写一条 → 旧次级坝 photo 记录应被清理（单照片槽）
  await ev(`(function(){
    document.getElementById('phDam').value='0';
    document.getElementById('phDate').value='12-21';
    document.getElementById('phSub').value='5';
    document.getElementById('phDisp').value='4';
    document.getElementById('photoApply').click();
    return 1;
  })()`);
  await new Promise(r=>setTimeout(r,300));
  A('换坝写入后旧坝 photo 记录被清',await ev("!damData[1].recs.some(function(r){return r.photo;})")===true);
  A('主坝有新 photo 记录且 dam=0',await ev("(function(){var r=damData[0].recs[damData[0].recs.length-1];return r.d==='12-21'&&r.photo===true&&r.dam===0;})()")===true);
  A('全平台仅一条 photo 记录',await ev("(function(){var n=0;damData.forEach(function(d){n+=d.recs.filter(function(r){return r.photo;}).length;});return n===1;})()")===true);
  A('云端回填后下拉跟随归属坝',await ev("(function(){window.__cloudApplyPhoto({url:'data:image/png;base64,iVBORw0KGgo=',geom:{},rec:{d:'12-22',stage:'cut',sub:3,disp:2,photo:true,dam:2}});return document.getElementById('phDam').value==='2';})()")===true);
  A('回填记录写入小坝(dam=2)',await ev("(function(){daSetMode('live');var r=damData[2].recs[damData[2].recs.length-1];return r.photo===true&&r.d==='12-22'&&damData[0].recs.every(function(x){return !x.photo;});})()")===true);

  console.log('===== C. 修复③：photoClear 只清归属坝 =====');
  // 当前照片归属小坝(2)，给主坝塞一条旧 photo 记录模拟他人数据；先捕获确认文案（此时归属=小坝）
  await ev("(function(){damData[0].recs.push({d:'12-10',stage:'cut',pile:24,sub:9,disp:8,photo:true});return 1;})()");
  const clearTxt=await ev("(function(){var txt='';window.confirm=function(m){txt=m;return true;};document.getElementById('photoClear').click();window.confirm=function(){return true;};return txt;})()");
  await new Promise(r=>setTimeout(r,300));
  A('确认弹窗文案限定坝名',clearTxt.indexOf('小坝')>=0&&clearTxt.indexOf('其他坝不受影响')>=0,clearTxt);
  A('归属坝(小坝) photo 记录已清',await ev("!damData[2].recs.some(function(r){return r.photo;})")===true);
  A('其他坝(主坝) photo 记录保留',await ev("damData[0].recs.some(function(r){return r.photo&&r.d==='12-10';})")===true);
  A('无照片时确认弹窗兜底主坝',await ev("(function(){var txt='';window.confirm=function(m){txt=m;return false;};document.getElementById('photoClear').click();window.confirm=function(){return true;};return txt.indexOf('主坝')>=0;})()")===true);
  // 清理探针
  await ev("(function(){damData[0].recs=damData[0].recs.filter(function(r){return !r.photo;});saveDams();return 1;})()");

  console.log('===== D. 修复①：同日撞日覆盖 =====');
  // dam 页：对已有日期再录一期 → confirm 后覆盖（不重复）
  const dupRes=await ev(`(function(){
    var d=damData[0],last=d.recs.filter(function(r){return r.stage==='cut'&&r.sub>0;})[0];
    if(!last)return 'NOCUT';
    var before=d.recs.length;
    document.querySelector('.tab[data-v="dam"]').click();
    $('dmStage').value='cut';$('dmPile').value='24';$('dmSub').value='66';$('dmDisp').value='55';$('dmDate').value='2026-'+last.d;
    $('damSave').click();
    var same=d.recs.filter(function(r){return r.d===last.d&&r.stage==='cut';});
    return {before:before,after:d.recs.length,sameN:same.length,sub:same.length?same[0].sub:null,d:d.recs.length};
  })()`);
  A('同日再录不产生重复记录',dupRes.sameN===1,'dup='+JSON.stringify(dupRes));
  A('同日记录值为新值（覆盖生效）',dupRes.sub===66,dupRes.sub);
  A('记录总数不变',dupRes.before===dupRes.after,dupRes.before+'->'+dupRes.after);
  // 取消 confirm 则不动
  const cancelRes=await ev(`(function(){
    var d=damData[0];var last=d.recs.filter(function(r){return r.stage==='cut'&&r.sub>0;})[0];
    var n=d.recs.length;
    window.confirm=function(){return false;};
    $('dmSub').value='77';$('damSave').click();
    window.confirm=function(){return true;};
    var same=d.recs.filter(function(r){return r.d===last.d&&r.stage==='cut';})[0];
    return {n:d.recs.length,kept:same.sub===66};
  })()`);
  A('取消确认则不覆盖',cancelRes.n===dupRes.before&&cancelRes.kept===true,JSON.stringify(cancelRes));
  // 不同日期照常追加
  const addRes=await ev(`(function(){
    var d=damData[0];var n=d.recs.length;
    $('dmSub').value='8';$('dmDisp').value='7';$('dmDate').value='2026-12-25';
    $('damSave').click();
    return d.recs.length===n+1&&d.recs.some(function(r){return r.d==='12-25';});
  })()`);
  A('不同日期正常追加',addRes===true);

  console.log('===== E. 回归：校验/闭环/页签 =====');
  await ev(`document.querySelector('.tab[data-v="dash"]').click()`);await new Promise(r=>setTimeout(r,400));
  A('复测录入 -1 仍被拒',await ev("(function(){var n=damData[0].recs.length;$('dmStage').value='cut';$('dmPile').value='24';$('dmSub').value='-1';$('dmDisp').value='10';$('dmDate').value='2026-12-28';$('damSave').click();return damData[0].recs.length===n;})()")===true);
  A('闭环详情无 undefined',await ev("(function(){document.querySelector('.tab[data-v=\"dash\"]').click();loopRender();return document.getElementById('loopDetail').innerText.indexOf('undefined')<0||document.getElementById('loopEmpty').style.display==='block';})()")===true);
  // 八页签轮巡
  const tabs=await ev(`[...document.querySelectorAll('.tab')].map(function(t){return t.dataset.v;})`);
  for(const v of tabs){await ev(`document.querySelector('.tab[data-v="${v}"]').click()`);await new Promise(r=>setTimeout(r,250));}
  A('八页签无 NaN/undefined',await ev("/NaN|undefined/.test(document.body.innerText.replace(/构建版本[\\s\\S]*/,''))")===false);
  A('JS 异常为 0',errs.length===0,errs.slice(0,2).join(';'));
  // 照片页角标仍在
  await ev(`document.querySelector('.tab[data-v="dash"]').click()`);await new Promise(r=>setTimeout(r,300));
  A('照片角标仍在',await ev("(function(){var t=document.querySelector('#photoShot .photo-tag');return !!t&&t.innerText.indexOf('非三维模型')>=0;})()")===true);
  // 持久化一致
  await ev("saveDams()");
  A('localStorage 与内存一致',await ev("(function(){return JSON.stringify(JSON.parse(localStorage.getItem(DAM_KEY)))===JSON.stringify(damData);})()")===true);

  console.log('\nTOTAL: '+pass+'/'+total+(errs.length?' | JS异常:'+errs.length:''));
  ws.close();ch.kill();process.exit(pass===total?0:1);
}
main().catch(e=>{console.error('ERR',e);process.exit(2);});
