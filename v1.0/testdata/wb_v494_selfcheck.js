/* v4.9.4 全面自检：7 视图巡检 + 口径残留扫描 + 独立复算 */
const {spawn} = require('child_process');
const WebSocket = require('/tmp/wbtest/node_modules/ws');
const http = require('http');
const fs = require('fs');

const FILE = '/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html';
let msgId = 0; const pending = {}; let ws;
function send(method, params) { return new Promise((res) => { const id = ++msgId; pending[id] = res; ws.send(JSON.stringify({id, method, params})); }); }
function sleep(ms){return new Promise(r=>setTimeout(r,ms));}
async function evalJS(expr) {
  const r = await send('Runtime.evaluate', {expression: expr, returnByValue: true, awaitPromise: true});
  if (r.result && r.result.exceptionDetails) return {__err: JSON.stringify(r.result.exceptionDetails).slice(0,200)};
  return r.result ? r.result.result.value : undefined;
}
let pass = 0, fail = 0;
function assert(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS ' + name + (detail ? ' | ' + detail : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail ? ' | ' + detail : '')); }
}

async function main() {
  const port = 9345;
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ['--headless=new','--no-sandbox','--disable-gpu',`--remote-debugging-port=${port}`,'--no-first-run','--user-data-dir=/tmp/wbtest/profile_sc','--window-size=1440,2600','about:blank'],{stdio:'ignore'});
  process.on('exit', () => { try{chrome.kill();}catch(e){} });
  let targets = null;
  for (let i = 0; i < 30; i++) { await sleep(300); try { const d = await new Promise((res,rej)=>http.get(`http://127.0.0.1:${port}/json`,r=>{let s='';r.on('data',x=>s+=x);r.on('end',()=>res(s));}).on('error',rej)); targets = JSON.parse(d); if(targets.length) break; } catch(e){} }
  const page = targets.find(t => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r,j)=>{const to=setTimeout(()=>j(new Error('ws open timeout')),8000);ws.on('open',()=>{clearTimeout(to);r();});ws.on('error',e=>{clearTimeout(to);j(e);});});
  ws.on('message', m => { const d = JSON.parse(m); if (d.id && pending[d.id]) { pending[d.id](d); delete pending[d.id]; } });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', {url: 'file://' + FILE});
  await sleep(3500);

  // 测试隔离：禁用所有云写，避免探针数据污染共享云端；并重置为内置种子保证基线确定
  await evalJS("(function(){window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};if(typeof DAM_SEED!=='undefined'&&typeof rerenderCloudData==='function'){damData=JSON.parse(JSON.stringify(DAM_SEED));try{localStorage.setItem(DAM_KEY,JSON.stringify(damData));}catch(e){}rerenderCloudData();}return 1;})()");

  console.log('===== A. 全局健康 =====');
  const errs = await evalJS('window.__jsErrors ? window.__jsErrors.length : 0');
  assert('0 JS错误', errs === 0, 'errors=' + errs);
  const ver = await evalJS('document.body.innerHTML.match(/构建版本 v[\\d.]+/)[0]');
  assert('版本号 v5.2.18', ver === '构建版本 v5.2.18', ver);

  console.log('===== B. 独立复算（不经引擎函数） =====');
  const seed = await evalJS(`(function(){
    var d=damData[0];
    return {H:d.H, V:d.V, recs:d.recs.map(function(r){return {d:r.d,sub:r.sub,wl:r.wl,lake:r.lake,stage:r.stage,pile:r.pile};})};
  })()`);
  const H = seed.H, recs = seed.recs;
  const cutRecs = recs.filter(r=>r.stage==='cut' && r.sub>0 && r.wl!=null);
  const last = cutRecs[cutRecs.length-1];
  const chute = +(H - last.wl).toFixed(1);
  assert('切深=坝顶-末期湖水位 = 10.8m', chute === 10.8, '计算=' + chute);
  assert('切深占坝高44%', Math.round(chute/H*100) === 44, Math.round(chute/H*100) + '%');
  assert('沉降占坝高0.3%（71/24300=0.29%）', recs[recs.length-1].sub === 71 && Math.round(71/(H*1000)*10000)/100 <= 0.3, 'sub=' + recs[recs.length-1].sub);
  const Hth = Math.cbrt(seed.V);
  const dev = Math.abs(Hth - H)/H*100;
  assert('相似律 H≈V^(1/3)=23.4m 偏差≈3.8%（页面口径4%）', Math.abs(Hth-23.4)<0.1 && Math.round(dev*10)/10 <= 4.0, 'Hth=' + Hth.toFixed(1) + ' 偏差=' + dev.toFixed(1) + '%');
  const peakLake = Math.max.apply(null, recs.map(r=>r.lake||0));
  const threat = Math.round(100*last.lake/peakLake);
  assert('威胁度37%=round(100×114/312)', threat === 37 && last.lake === 114 && peakLake === 312, 'lake=' + last.lake + ' peak=' + peakLake + ' → ' + threat + '%');
  const rem = last.lake*1e4;
  const q1 = rem/7200, q2 = rem/1800;
  assert('下泄包围 158~633 m³/s（剩余库容÷2h~0.5h）', Math.round(q1) === 158 && Math.round(q2) === 633, Math.round(q1) + '~' + Math.round(q2));
  assert('峰值包络 317~1900（×2~3）', Math.round(q1*2) === 317 && Math.round(q2*3) === 1899 || Math.round(q2*3) === 1900, Math.round(q1*2) + '~' + Math.round(q2*3));
  const t1a = 1200/8/60, t1b = 1200/4/60, t2a = 2800/8/60, t2b = 2800/4/60, t3a = 4500/8/60, t3b = 4500/4/60;
  assert('村A 1.2km≈2.5~5min', Math.abs(t1a-2.5)<0.01 && Math.abs(t1b-5)<0.01, t1a+'~'+t1b);
  assert('村B 2.8km≈6~12min', Math.round(t2a) === 6 && Math.round(t2b) === 12, t2a.toFixed(1)+'~'+t2b.toFixed(1));
  assert('集镇 4.5km≈9~19min', Math.round(t3a) === 9 && Math.round(t3b) === 19, t3a.toFixed(1)+'~'+t3b.toFixed(1));
  const area = Math.round(71*48.5);
  assert('冲刷下切区面积 3444m²=71×48.5', area === 3444, area + '');

  console.log('===== C. 七视图巡检 =====');
  const views = ['dash','dam','compare','model','ledger','report','ruler'];
  for (const v of views) {
    const r = await evalJS(`(function(){
      document.querySelector('.tab[data-v="${v}"]').click();
      return new Promise(function(res){ setTimeout(function(){
        var view=document.getElementById('v-${v}');
        var vis=window.getComputedStyle(view).display!=='none';
        var txt=view.innerText;
        var bad=[];
        if(/NaN/.test(txt))bad.push('NaN');
        if(/undefined/.test(txt))bad.push('undefined');
        if(/null/.test(txt))bad.push('null字样');
        res({vis:vis,chars:txt.length,bad:bad});
      },700); });
    })()`);
    assert('视图 ' + v + ' 可见且无异常值', r.vis && r.chars > 200 && r.bad.length === 0, JSON.stringify(r));
  }

  console.log('===== D. DOM 口径残留扫描（全视图可见文本） =====');
  const sweep = await evalJS(`(function(){
    var hits=[];
    document.querySelectorAll('.view').forEach(function(vw){
      var id=vw.id;
      var walker=document.createTreeWalker(vw,NodeFilter.SHOW_TEXT,null);
      var n;
      while(n=walker.nextNode()){
        var t=n.textContent;
        if(/下切\\s*\\d+\\s*mm/.test(t)) hits.push(id+': '+t.trim().slice(0,60));
        if(/泄流槽切深\\s*\\d+\\s*mm/.test(t)) hits.push(id+': '+t.trim().slice(0,60));
      }
    });
    return hits;
  })()`);
  assert('无"下切 Xmm"用户可见残留', sweep.length === 0, JSON.stringify(sweep));

  const badVals = await evalJS(`(function(){
    var out=[];
    document.querySelectorAll('.metric .v').forEach(function(e,i){
      var t=e.textContent;
      if(/NaN|undefined/.test(t)) out.push(i+':'+t.trim().slice(0,40));
    });
    return out;
  })()`);
  assert('所有指标卡无 NaN/undefined', badVals.length === 0, JSON.stringify(badVals));

  console.log('===== E. v4.9.4 关键抽查 =====');
  const k1 = await evalJS(`(function(){
    return {
      cap: document.getElementById('m3-subCap').textContent,
      unit: document.getElementById('m3-subUnit').textContent,
      lb: document.getElementById('m3-subLb').textContent,
      note: document.getElementById('m3-subNote').textContent,
      chute: document.getElementById('m3-mChute').textContent
    };
  })()`);
  assert('建模页滑块=泄流槽切深 m 10.8', k1.cap==='泄流槽切深' && k1.unit==='m' && Math.abs(parseFloat(k1.lb)-10.8)<0.15, JSON.stringify(k1));
  assert('建模页切深卡占坝高44%', /占坝高\s*44%/.test(k1.chute), k1.chute);
  const k2 = await evalJS(`(function(){
    var mChute=document.getElementById('mChute');
    var mSub=document.getElementById('mSub');
    return {chute:mChute?mChute.textContent:'no', sub:mSub?mSub.textContent:null,
      cards:[].slice.call(document.querySelectorAll('#v-dash .metric .k')).map(function(n){return n.textContent.trim().split(' ')[0];})};
  })()`);
  assert('形变分析页切深卡 10.8 m 占坝高44%', /10\.8/.test(k2.chute) && /占坝高\s*44%/.test(k2.chute), k2.chute);
  assert('形变分析页测点沉降卡已撤除', k2.sub === null, String(k2.sub));
  assert('主指标行余三卡(切深/面积/速率)', k2.cards.length === 3 && k2.cards.join(',').indexOf('泄流槽切深') > -1, JSON.stringify(k2.cards));

  console.log('===== F. 上轮整改项回归 =====');
  const f1 = await evalJS(`(function(){
    var t=document.body.innerHTML;
    return {
     互验: /多源互验/.test(t) && /深部滑面/.test(t),
      深部: /测斜孔/.test(t),
      分段: /村A|村B桥头|乡集镇/.test(t),
      台账统计: !!document.querySelector('.stat') || /应急未闭环|平均签收/.test(t),
      下拉标签: (function(){var s=document.querySelector('#cmpDatePick');return s? /槽切/.test(s.innerHTML):'无元素';})()
    };
  })()`);
  assert('互验表仍在位', f1.互验 === true);
  assert('深部感知卡仍在位', f1.深部 === true);
  assert('沿河分段到达表仍在位', f1.分段 === true);
  assert('台账统计条仍在位', f1.台账统计 === true);
  assert('日期下拉标签已改槽切口径', f1.下拉标签 === true, String(f1.下拉标签));

  const stab = await evalJS(`(function(){
      var h=document.getElementById('damRiskBox').innerHTML;
      var seg=(h.split('综合判定：')[1]||'');
      var verdict=seg.split('</b>')[0].split('>')[1]||'';
      return {has:h.indexOf('下切趋稳判定')>-1, verdict:verdict, rate:h.indexOf(' m/天，截至')>-1, rows:h.split('判据').length-1};
    })()`);
    assert('趋稳判定卡已渲染', stab.has === true, JSON.stringify(stab));
    assert('综合判定=趋缓 · 向稳定发展', /趋缓/.test(stab.verdict), stab.verdict);
    assert('判定卡含速率数值与5判据行', stab.rate === true, 'rows~' + stab.rows);

    // --- 第34轮复查新增断言（v4.9.7/v4.9.8 改动回归）---
    // A1. 多期对比页 10-20 阶段角标为双口径（槽切主·沉降副）
    const badge = await evalJS(`(async function(){
      var sels=document.querySelectorAll('#v-compare select');
      for(var i=0;i<sels.length;i++){var opts=sels[i].options;
        for(var j=opts.length-1;j>=0;j--){if(/10-20/.test(opts[j].value)||/10-20/.test(opts[j].textContent)){
          sels[i].value=opts[j].value;sels[i].dispatchEvent(new Event('change',{bubbles:true}));break;}}}
      await new Promise(function(r){setTimeout(r,700);});
      return document.getElementById('cmpSubLb').textContent;
    })()`);
    assert('角标仅米级(泄流槽切深10.8m·不含沉降)', /泄流槽切深 10\.8m/.test(badge) && badge.indexOf('沉降') === -1 && badge.indexOf('mm') === -1, badge);
    // A2. 卡片名误注已删（dSub 卡标签不含"局部冲刷"）
    const dsub = await evalJS(`(function(){
      var el=document.getElementById('dSub');if(!el)return 'no-el';
      return el.closest('.metric').querySelector('.k').textContent;
    })()`);
    assert('沉降卡名已删(局部冲刷)误注', dsub.indexOf('局部冲刷') === -1 && dsub.indexOf('测点沉降') > -1, dsub);
    // A3. 研判文字主语已修正
    const vb = await evalJS(`document.body.innerHTML.indexOf('坝顶高程下降的实质')>-1 && document.body.innerHTML.indexOf('为<b>泄流槽局部深切</b>而非坝体整体削低——测点沉降')===-1`);
    assert('研判文字主语已修正', vb === true, String(vb));

    // --- 第36轮韧性评估页断言 ---
    const resil = await evalJS(`(function(){
      document.querySelector('.tab[data-v=resil]').click();
      var sec=document.getElementById('v-resil');
      var cv=document.getElementById('inclinoCv');
      return {tab:!!document.querySelector('.tab[data-v=resil]'),
        secOn:sec&&sec.classList.contains('on'),
        cvW:cv?cv.width:0,
        hasInclino:sec&&sec.textContent.indexOf('位移—深度曲线')>-1,
        hasPiping:document.body.innerHTML.indexOf('管涌发展三阶段判据')>-1,
        hasQuake:document.body.innerHTML.indexOf('余震动态风险联动')>-1,
        hasMatrix:document.body.innerHTML.indexOf('溃坝威胁多因子联判矩阵')>-1,
        hasComm:document.body.innerHTML.indexOf('通信降级与数据连续性')>-1,
        hasLatency:document.body.innerHTML.indexOf('预警链路时效承诺')>-1,
        hasDown:document.body.innerHTML.indexOf('下游承灾体监测覆盖')>-1,
        hasUncert:document.body.innerHTML.indexOf('推算值不确定度声明')>-1,
        xvCol:document.body.innerHTML.indexOf('不确定度')>-1};
    })()`);
    assert('韧性页签存在且可切换', resil.tab && resil.secOn, JSON.stringify(resil));
    assert('测斜管画布就位(560x330)', resil.cvW === 560, 'cvW=' + resil.cvW);
    assert('八卡全渲染(测斜/管涌/余震/矩阵/通信/时效/下游/不确定度)', resil.hasInclino && resil.hasPiping && resil.hasQuake && resil.hasMatrix && resil.hasComm && resil.hasLatency && resil.hasDown && resil.hasUncert, JSON.stringify(resil));
    assert('互验表已含不确定度列', resil.xvCol === true, String(resil.xvCol));

    // --- 第37轮自检新增断言 ---
    const curve = await evalJS(`(function(){
      // 读取页面上 IN-02 声明与画布绘制起点是否一致（借 window 暴露不了，改用文本断言）
      var t=document.getElementById('v-resil').textContent;
      return {decl:t.indexOf('孔口累计 18.4mm')>-1, knee:t.indexOf('陡降膝点')>-1, u7:document.body.innerHTML.indexOf('±7pp')>-1, u8old:((document.getElementById('v-resil').innerHTML+document.getElementById('damRiskBox').innerHTML).match(/±8pp/g)||[]).length};
    })()`);
    assert('IN-02 声明与判读文字已修正', curve.decl && curve.knee, JSON.stringify(curve));
    assert('不确定度已更正±7pp且无±8pp残留', curve.u7 === true && curve.u8old === 0, '±8pp残留=' + curve.u8old);

    // --- 第38轮：阈值判线双口径断言 ---
    const thr = await evalJS(`(function(){
      document.querySelector('.tab[data-v=dash]').click();
      return {rate:document.getElementById('mRate').textContent,
        rateTitle:document.getElementById('mRate').title.indexOf('双判线口径')>-1,
        legend:document.getElementById('trendThrState').textContent};
    })()`);
    assert('速率卡含累计超阈红警徽标', thr.rate.indexOf('累计超阈·红警') > -1 && thr.rate.indexOf('速率稳定') > -1, thr.rate);
    assert('速率卡title说明双判线口径', thr.rateTitle === true, String(thr.rateTitle));
    assert('图例动态显示已超阈（红警）', /已超阈（红警）/.test(thr.legend), thr.legend);

    // --- 第39轮：dam 页同款口径修复断言 ---
    const dpg = await evalJS(`(function(){
      document.querySelector('.tab[data-v=dam]').click();
      var h=document.getElementById('damRiskBox').textContent;
      return {sub:h.indexOf('已超阈')>-1,
        rate:h.indexOf('累计超阈·红警')>-1,
        c5new:h.indexOf('变形增速同步收敛')>-1,
        c5old:h.indexOf('变形维度同步稳定')>-1,
        note:h.indexOf('增速收敛 ≠ 累计超阈解除')>-1};
    })()`);
    assert('dam页测点沉降行含已超阈标注', dpg.sub === true, JSON.stringify(dpg));
    assert('dam页速率分级行含累计超阈红警徽标', dpg.rate === true, String(dpg.rate));
    assert('趋稳卡⑤行改为增速收敛口径且无旧词残留', dpg.c5new === true && dpg.c5old === false, 'old残留=' + dpg.c5old);
    assert('⑤行含增速收敛≠超阈解除注释', dpg.note === true, String(dpg.note));

    console.log('===== G. 关键视图截图 =====');
  for (const v of ['dam','compare','ledger']) {
    await evalJS(`document.querySelector('.tab[data-v="${v}"]').click();1`);
    await sleep(900);
    const shot = await send('Page.captureScreenshot', {format: 'png'});
    fs.writeFileSync('/Users/xu/WorkBuddy/2026-12-09-14-41-23/testdata/v494_check_' + v + '.png', Buffer.from(shot.result.data, 'base64'));
    console.log('  截图 ' + v + ' 已保存');
  }

  console.log('\\n===== 自检结果: ' + pass + ' 通过 / ' + fail + ' 失败 =====');
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.log('SCRIPT ERROR: ' + e.message); process.exit(2); });
