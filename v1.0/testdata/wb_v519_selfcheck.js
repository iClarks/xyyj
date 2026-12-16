// v5.2.12 第52轮全量自检：汇总历史关键断言 + 新增边界探针（同日撞日/单期速率/photoClear 影响面/闭环销号后再派）
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');const {spawn}=require('child_process');
const FILE='file://'+encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const PORT=9431;
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/wbtest/v519c','--window-size=1440,1200','about:blank'],{stdio:'ignore'});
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
  // 隔离+种子重置（confirm 自动确认：第52轮起撞日覆盖/清除照片会弹 confirm，无头模式弹窗会阻塞渲染线程）
  await ev("(function(){window.confirm=function(){return true;};window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};if(typeof DAM_SEED!=='undefined'){damData=JSON.parse(JSON.stringify(DAM_SEED));try{localStorage.setItem(DAM_KEY,JSON.stringify(damData));}catch(e){}rerenderCloudData();}return 1;})()");

  console.log('===== A. 版本与整体健康 =====');
  A('版本 v5.2.18',(await ev("(document.body.innerText.match(/构建版本 v[\\d.]+/)||[''])[0]"))==='构建版本 v5.2.18');
  // 八页签轮巡
  const tabs=await ev(`[...document.querySelectorAll('.tab')].map(function(t){return t.dataset.v;})`);
  A('页签数量=8',tabs.length===8,tabs.join(','));
  for(const v of tabs){await ev(`document.querySelector('.tab[data-v="${v}"]').click()`);await new Promise(r=>setTimeout(r,250));}
  A('八页签无 NaN/undefined',await ev("/NaN|undefined/.test(document.body.innerText.replace(/构建版本[\\s\\S]*/,''))")===false);
  A('JS 异常为 0',errs.length===0,errs.slice(0,2).join(';'));

  console.log('===== B. 形变分析页·指标卡与分级 =====');
  await ev(`document.querySelector('.tab[data-v="dash"]').click()`);await new Promise(r=>setTimeout(r,400));
  A('mChute 切深显示',(await ev("document.getElementById('mChute')?document.getElementById('mChute').innerText:'NULL'")).indexOf('m')>0);
  A('mArea 面积显示',(await ev("document.getElementById('mArea')?document.getElementById('mArea').innerText:'NULL'")).indexOf('m')>0);
  A('mRate 速率分级渲染',await ev("(function(){var v=document.getElementById('mRate').innerText;return v.indexOf('mm/d')>=0&&(v.indexOf('级')>=0||v.indexOf('稳定')>=0);})()")===true);
  A('mRate title 含可追溯触发值',await ev("(document.getElementById('mRate').title||'').indexOf('间隔')>=0")===true);
  A('阈值线 30mm 标注',(await ev("document.getElementById('trendThr').textContent"))==='30');
  A('图例超阈红警提示',await ev("document.getElementById('trendThrState').textContent.indexOf('超阈')>=0")===true);
  // 累计超阈徽标（沉降 71>30 → 红警）
  A('速率卡带累计超阈徽标',await ev("document.getElementById('mRate').innerHTML.indexOf('累计超阈')>=0")===true);
  // 单期记录边界：清到只剩 1 期 cut → mRate 应为 '—' 而非 NaN
  const rate1=await ev(`(function(){
    var bak=JSON.stringify(damData[0].recs);
    damData[0].recs=damData[0].recs.filter(function(r){return r.stage==='cut'&&r.sub>0;}).slice(0,1);
    try{syncDashMetrics();}catch(e){return 'ERR:'+e.message;}
    var out=document.getElementById('mRate').textContent;
    damData[0].recs=JSON.parse(bak);syncDashMetrics();
    return out;
  })()`);
  A('仅1期记录速率卡显示—不炸',rate1==='—',rate1);

  console.log('===== C. 预警闭环全流程 =====');
  A('闭环卡存在',await ev("!!document.getElementById('loopFlow')&&!!document.getElementById('loopDispatch')")===true);
  // 派单
  await ev("document.getElementById('loopDispatch').click()");
  await new Promise(r=>setTimeout(r,300));
  const st1=await ev("(function(){var d=typeof loopFind==='function'?loopFind():null;return d?d.status:'NONE';})()");
  A('一键派单建单成功',st1==='已派单',st1);
  A('建单写入 hazards 台账',await ev("hazards[0].src==='形变预警闭环'&&hazards[0].status==='已派单'")===true);
  A('重复派单被拦截',await ev("(function(){var n=hazards.length;document.getElementById('loopDispatch').click();return hazards.length===n;})()")===true);
  A('闭环详情无 undefined',await ev("document.getElementById('loopDetail').innerText.indexOf('undefined')<0")===true);
  A('触发原因显示真实毫米值',await ev("document.getElementById('loopDetail').innerText.indexOf('测点沉降')>=0&&document.getElementById('loopDetail').innerText.indexOf('预警线 30mm')>=0")===true);
  // 推进到销号
  for(let i=0;i<3;i++){await ev("document.getElementById('loopAdvance').click()");await new Promise(r=>setTimeout(r,200));}
  A('推进到已销号',await ev("loopFind().status==='已销号'")===true,await ev("loopFind().status"));
  A('销号后推进按钮禁用',await ev("document.getElementById('loopAdvance').disabled")===true);
  A('销号后按钮变为再派新单',await ev("document.getElementById('loopDispatch').textContent.indexOf('再派')>=0")===true);
  A('销号留痕存在',await ev("(loopFind().log||[]).length>=4")===true);
  // 清理探针数据
  await ev("(function(){hazards=hazards.filter(function(x){return x.src!=='形变预警闭环';});save();renderLedgers();loopRender();return 1;})()");

  console.log('===== D. 输入校验（中危修复回归） =====');
  A('复测录入 -1 被拒',await ev("(function(){var n=damData[0].recs.length;$('dmStage').value='cut';$('dmPile').value='24';$('dmSub').value='-1';$('dmDisp').value='10';$('dmDate').value='2026-12-20';$('damSave').click();return damData[0].recs.length===n;})()")===true);
  A('复测录入 9999 被拒',await ev("(function(){var n=damData[0].recs.length;$('dmSub').value='9999';$('damSave').click();return damData[0].recs.length===n;})()")===true);
  A('复测录入合法值通过',await ev("(function(){var n=damData[0].recs.length;$('dmSub').value='5';$('dmDisp').value='4';$('damSave').click();return damData[0].recs.length===n+1;})()")===true);
  A('phSub/phDisp 带 0~2000 约束',await ev("document.getElementById('phSub').max==='2000'&&document.getElementById('phSub').min==='0'&&document.getElementById('phDisp').max==='2000'")===true);
  A('照片录入空值被拒',await ev("(function(){daPhoto={url:'data:image/png;base64,iVBORw0KGgo=',geom:{},rec:null};$('phDate').value='12-20';$('phSub').value='';$('phDisp').value='';var n=damData[0].recs.length;document.getElementById('photoApply').click();return damData[0].recs.length===n;})()")===true);
  A('照片录入超 2000 被拒',await ev("(function(){var n=damData[0].recs.length;$('phSub').value='3000';$('phDisp').value='10';document.getElementById('photoApply').click();return damData[0].recs.length===n;})()")===true);
  A('照片录入合法值通过且带 photo 标记',await ev("(function(){var n=damData[0].recs.length;$('phDate').value='12-23';$('phSub').value='3';$('phDisp').value='2';document.getElementById('photoApply').click();var ok=damData[0].recs.length===n+1&&damData[0].recs[damData[0].recs.length-1].photo===true;return ok;})()")===true);
  // 还原
  await ev("(function(){if(daDemoSnap){damData=JSON.parse(JSON.stringify(daDemoSnap));daDemoSnap=null;}daPhoto={url:'',geom:null,rec:null};try{localStorage.removeItem(DA_PHOTO_KEY);}catch(e){}saveDams();return 1;})()");

  console.log('===== E. 边界探针（第52轮三修复回归） =====');
  // F1 同日撞日：damSave 对已有日期再录 → 覆盖不重复（confirm 已置 true）
  const dup=await ev(`(function(){
    var d=damData[0],last=d.recs.filter(function(r){return r.stage==='cut'&&r.sub>0;})[0];
    if(!last)return 'NOCUT';
    var before=d.recs.length;
    $('dmStage').value='cut';$('dmPile').value='24';$('dmSub').value='66';$('dmDisp').value='55';$('dmDate').value='2026-'+last.d;
    $('damSave').click();
    var same=d.recs.filter(function(r){return r.d===last.d&&r.stage==='cut';});
    return {sameN:same.length,sub:same.length?same[0].sub:null,delta:d.recs.length-before};
  })()`);
  A('同日再录覆盖不重复',dup!=='NOCUT'&&dup.sameN===1&&dup.sub===66&&dup.delta===0,JSON.stringify(dup));
  // F2 照片按所选坝写入：切到次级坝生成分析 → 写入 damData[1]
  const p2=await ev("(function(){document.getElementById('phDam').value='1';daPhoto={url:'data:image/png;base64,iVBORw0KGgo=',geom:{},rec:null};$('phDate').value='11-01';$('phSub').value='1';$('phDisp').value='1';document.getElementById('photoApply').click();var r=damData[1].recs[damData[1].recs.length-1];var ok=r.d==='11-01'&&r.photo===true&&r.dam===1&&!damData[0].recs.some(function(x){return x.photo;});daPhoto={url:'',geom:null,rec:null};damData[1].recs.pop();saveDams();return ok;})()");
  A('照片按所选坝写入次级坝',p2===true,p2);
  // F3 photoClear 收窄：只清归属坝（代码事实：不再 forEach 全坝清 photo）
  A('photoClear 只清归属坝（代码事实）',await ev("(function(){var src=document.getElementById('photoClear').addEventListener?document.documentElement.innerHTML:'';return src.indexOf('photoRecTarget')>=0&&src.indexOf('其他坝不受影响')>=0;})()")===true,'photoClear 使用 photoRecTarget 定位归属坝');
  // P4 速率为负（沉降回弹）显示口径
  const neg=await ev(`(function(){
    var bak=JSON.stringify(damData[0].recs);
    var cut=damData[0].recs.filter(function(r){return r.stage==='cut'&&r.sub>0;});
    if(cut.length>=2){cut[cut.length-1].sub=cut[cut.length-2].sub-2;}
    try{syncDashMetrics();}catch(e){return 'ERR:'+e.message;}
    var out=document.getElementById('mRate').innerText;
    damData[0].recs=JSON.parse(bak);syncDashMetrics();
    return out;
  })()`);
  A('负速率显示稳定而非报错',neg.indexOf('稳定')>=0||neg.indexOf('mm/d')>=0,neg);

  console.log('===== F. 现场照片页 =====');
  await ev(`document.querySelector('.tab[data-v="photo"]').click()`);await new Promise(r=>setTimeout(r,400));
  A('照片角标存在(空态)',await ev("(function(){var t=document.querySelector('#photoShot .photo-tag');return !!t&&t.innerText.indexOf('非三维模型')>=0;})()")===true);
  A('识别后角标仍在',await ev(`(function(){daPhoto={url:'data:image/png;base64,iVBORw0KGgo=',geom:{waterPct:12,axisTxt:'t',damTxt:'d'},rec:null};daRenderPhoto();var t=document.querySelector('#photoShot .photo-tag');return !!t&&t.innerText.indexOf('非三维模型')>=0;})()`)===true);
  A('浑浊判据已收窄(代码含 sat<0.5 && b>gg*0.62)',await ev("(function(){var s=photoApply.toString()+daSavePhoto.toString();return document.documentElement.innerHTML.indexOf('sat<0.5')>=0&&document.documentElement.innerHTML.indexOf('b>gg*0.62')>=0;})()")===true);
  await ev("daPhoto={url:'',geom:null,rec:null};daRenderPhoto();");

  console.log('===== G. 多期模型对比页 =====');
  await ev(`document.querySelector('.tab[data-v="compare"]').click()`);await new Promise(r=>setTimeout(r,400));
  for(const fn of ['setCmpByDate','initCmpDatePick','drawCompare','subAtDate','pileAtDate','cmpTimeline','playEvo','stopPlay','updateCmpMetrics'])
    A('全局函数 '+fn,await ev("typeof "+fn)==='function');
  await new Promise(r=>setTimeout(r,1300));
  await ev("(typeof stopPlay==='function')&&stopPlay()");await new Promise(r=>setTimeout(r,200));
  await ev("document.getElementById('playEvo').click()");await new Promise(r=>setTimeout(r,900));
  const d1=await ev("document.getElementById('phaseLb').textContent");
  await new Promise(r=>setTimeout(r,900));
  const d2=await ev("document.getElementById('phaseLb').textContent");
  await ev("stopPlay()");
  A('播放按钮推进日期',d1!==d2,d1+' -> '+d2);

  console.log('===== H. 三维建模页 =====');
  await ev(`document.querySelector('.tab[data-v="model"]').click()`);await new Promise(r=>setTimeout(r,500));
  A('两期对比卡已撤',await ev("document.getElementById('v-model').innerText.indexOf('两期模型形态对比')<0")===true);
  A('m3 主画布仍在',await ev("!!document.getElementById('m3-terrainMain')")===true);
  A('三阶段回放仍在',await ev("!!document.getElementById('m3-cmpPre')&&!!document.getElementById('m3-cmpNow')")===true);

  console.log('===== I. 台账页 =====');
  await ev(`document.querySelector('.tab[data-v="ledger"]').click()`);await new Promise(r=>setTimeout(r,400));
  A('台账正常渲染',await ev("document.querySelectorAll('#v-ledger .lg-row, #v-ledger tr, #v-ledger .ledger-item').length>0")===true);
  A('台账无 undefined',await ev("document.getElementById('v-ledger').innerText.indexOf('undefined')<0")===true);
  // 写一条再验证
  await ev("(function(){hazards.unshift({id:'YH-2026-901',slope:'主坝体',type:'坝体形变',loc:'测点沉降 71mm · 水平位移 34mm',level:'高',status:'待复核',date:'2026-12-14',desc:'自检探针'});save();renderLedgers();return 1;})()");
  A('新增台账可见',await ev("document.getElementById('v-ledger').innerText.indexOf('YH-2026-901')>=0")===true);
  await ev("(function(){hazards=hazards.filter(function(x){return x.id!=='YH-2026-901';});save();renderLedgers();return 1;})()");

  console.log('===== J. 持久化与云隔离 =====');
  A('云写函数已被 mock（测试隔离）',await ev("window.cloudPushState.toString().indexOf('[native code]')<0||window.cloudPushState.toString().length<60")===true);
  await ev("saveDams()"); // 同步落盘后再对比（cloudPushState 已 mock，无污染）
  A('localStorage 与内存数据一致',await ev("(function(){var s=JSON.parse(localStorage.getItem(DAM_KEY));return JSON.stringify(s)===JSON.stringify(damData);})()")===true);

  console.log('\nTOTAL: '+pass+'/'+total+(errs.length?' | JS异常:'+errs.length:''));
  ws.close();ch.kill();process.exit(pass===total?0:1);
}
main().catch(e=>{console.error('ERR',e);process.exit(2);});
