/* v4.9.4 验证：下切口径统一（米级切深为主读数） */
const {execSync, spawn} = require('child_process');
const WebSocket = require('/tmp/wbtest/node_modules/ws');
const http = require('http');
const fs = require('fs');

const FILE = '/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html';
let msgId = 0;
const pending = {};
let ws;

function send(method, params) {
  return new Promise((res, rej) => {
    const id = ++msgId;
    pending[id] = {res, rej};
    ws.send(JSON.stringify({id, method, params}));
  });
}
function sleep(ms){return new Promise(r=>setTimeout(r,ms));}

async function evalJS(expr) {
  const r = await send('Runtime.evaluate', {expression: expr, returnByValue: true, awaitPromise: true});
  if (r.result && r.result.exceptionDetails) throw new Error('JS异常: ' + JSON.stringify(r.result.exceptionDetails).slice(0,300));
  return r.result ? r.result.result.value : undefined;
}

async function main() {
  // 启动 headless Chrome
  const port = 9337;
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ['--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${port}`, '--no-first-run', '--user-data-dir=/tmp/wbtest/profile',
     '--window-size=1440,2600', 'about:blank'], {stdio: 'ignore'});
  process.on('exit', () => { try{chrome.kill();}catch(e){} });

  // 等 debug 端口
  let targets = null;
  for (let i = 0; i < 30; i++) {
    await sleep(300);
    try {
      const data = await new Promise((res, rej) => {
        http.get(`http://127.0.0.1:${port}/json`, r => { let s=''; r.on('data',d=>s+=d); r.on('end',()=>res(s)); }).on('error', rej);
      });
      targets = JSON.parse(data);
      if (targets.length) break;
    } catch(e) {}
  }
  if (!targets) { console.log('FAIL: Chrome 启动失败'); process.exit(1); }
  const page = targets.find(t => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.on('open', r));
  ws.on('message', m => {
    const d = JSON.parse(m);
    if (d.id && pending[d.id]) { pending[d.id].res(d); delete pending[d.id]; }
  });
  await send('Page.enable');
  await send('Runtime.enable');

  // 打开本地文件
  await send('Page.navigate', {url: 'file://' + FILE});
  await sleep(3500);

  let pass = 0, fail = 0;
  function assert(name, cond, detail) {
    if (cond) { pass++; console.log('  PASS ' + name + (detail ? ' | ' + detail : '')); }
    else { fail++; console.log('  FAIL ' + name + (detail ? ' | ' + detail : '')); }
  }

  const errors = await evalJS('window.__jsErrors ? window.__jsErrors.length : (window.onerror ? -1 : 0)');

  // ---- 1. 三维建模页滑块：主读数=泄流槽切深 m ----
  const s1 = await evalJS(`(function(){
    document.querySelector('[data-go="model"],#nav-model,#v-model') ; return {
      cap: (document.getElementById('m3-subCap')||{}).textContent,
      unit: (document.getElementById('m3-subUnit')||{}).textContent,
      lb: (document.getElementById('m3-subLb')||{}).textContent,
      note: (document.getElementById('m3-subNote')||{}).textContent
    };})()`);
  assert('建模页滑块主标=泄流槽切深', s1.cap === '泄流槽切深', JSON.stringify(s1));
  assert('建模页滑块单位=m', s1.unit === 'm');
  assert('建模页滑块读数为米级(10.8)', Math.abs(parseFloat(s1.lb) - 10.8) < 0.15, '读数=' + s1.lb);
  assert('副注保留毫米级沉降', /71\s*mm/.test(s1.note || ''), 'note=' + s1.note);

  // 拖滑块到中间 → 米级读数联动
  const s2 = await evalJS(`(function(){
    var sl=document.getElementById('m3-subRange');
    sl.value=35.5; sl.dispatchEvent(new Event('input'));
    return {lb:document.getElementById('m3-subLb').textContent,
            chute:(document.getElementById('m3-mChute')||{}).textContent};
  })()`);
  const lbMid = parseFloat(s2.lb);
  assert('滑块中点读数为米级切深(约5~6m)', lbMid > 4 && lbMid < 7, '读数=' + s2.lb + ' chute卡=' + s2.chute);
  // 拖回 0 → 切深 0
  const s3 = await evalJS(`(function(){
    var sl=document.getElementById('m3-subRange');
    sl.value=0; sl.dispatchEvent(new Event('input'));
    var lb=parseFloat(document.getElementById('m3-subLb').textContent);
    sl.value=71; sl.dispatchEvent(new Event('input'));
    var lbMax=parseFloat(document.getElementById('m3-subLb').textContent);
    return {lb0:lb, lbMax:lbMax};
  })()`);
  assert('滑块归零切深≈0', s3.lb0 < 0.3, 'zero=' + s3.lb0);
  assert('滑块满程切深≈10.8m', Math.abs(s3.lbMax - 10.8) < 0.15, 'max=' + s3.lbMax);

  // ---- 2. 建模页指标行：切深卡在沉降卡之前、含占坝高 ----
  const s4 = await evalJS(`(function(){
    var ks=[].map.call(document.querySelectorAll('#v-model .metric .k'),function(e){return e.textContent.trim().split(' ')[0];});
    var chute=document.getElementById('m3-mChute');
    return {order:ks.slice(0,4), chuteText: chute?chute.textContent:'(无)'};
  })()`);
  assert('指标行含切深卡且在沉降卡前', s4.order.indexOf('泄流槽切深') > -1 && s4.order.indexOf('泄流槽切深') < s4.order.indexOf('测点沉降'), JSON.stringify(s4.order));
  assert('切深卡含占坝高44%', /占坝高\s*44%/.test(s4.chuteText), s4.chuteText);

  // ---- 3. 灾害中/灾害前阶段滑块标签正确 ----
  const s5 = await evalJS(`(function(){
    document.querySelector('#m3-stageSwitch [data-stage="base"]').click();
    var base={cap:document.getElementById('m3-subCap').textContent, unit:document.getElementById('m3-subUnit').textContent, lb:document.getElementById('m3-subLb').textContent};
    document.querySelector('#m3-stageSwitch [data-stage="post"]').click();
    var post={cap:document.getElementById('m3-subCap').textContent, lb:document.getElementById('m3-subLb').textContent};
    return {base:base, post:post};
  })()`);
  assert('灾害中滑块=堆积坝高 m', s5.base.cap === '堆积坝高' && s5.base.unit === 'm', JSON.stringify(s5.base));
  assert('切回灾害后=泄流槽切深 m', s5.post.cap === '泄流槽切深' && Math.abs(parseFloat(s5.post.lb) - 10.8) < 0.15, JSON.stringify(s5.post));

  // ---- 4. 形变分析页：切深卡首位+占坝高、演化动画角标 ----
  const s6 = await evalJS(`(function(){
    var order=[].map.call(document.querySelectorAll('.metric .k'),function(e){return e.textContent.trim();});
    var hasChuteFirst = order.some(function(t,i){ return /^泄流槽切深/.test(t) && i < order.findIndex(function(x){return /^测点沉降/.test(x);}); });
    var mChute=document.getElementById('mChute');
    return {hasChuteFirst:hasChuteFirst, mChute:mChute?mChute.textContent:'(无)'};
  })()`);
  assert('形变分析页切深卡在沉降卡前', s6.hasChuteFirst);
  assert('形变分析页切深卡含占坝高', /占坝高\s*44%/.test(s6.mChute), s6.mChute);

  // 演化动画：播放到下切中段，角标应为米级
  const s7 = await evalJS(`(function(){
    var btn=document.getElementById('dashPlayEvo');
    btn.click();
    return new Promise(function(res){
      var seen=[];
      var t0=Date.now();
      var iv=setInterval(function(){
        var lb=document.getElementById('dashBadge').textContent;
        if(lb.indexOf('②')>-1) seen.push(lb);
        if(Date.now()-t0>3500){clearInterval(iv);btn.click();res({mid:seen[Math.floor(seen.length/2)]||'',last:seen[seen.length-1]||''});}
      },200);
    });
  })()`);
  assert('动画下切期角标=米级切深', /② 冲刷下切 · 泄流槽切深 [\d.]+ m/.test(s7.last||''), JSON.stringify(s7));

  // ---- 5. 趋势图区标与副题 ----
  const s8 = await evalJS(`(function(){
    return {sub:(document.getElementById('trendSub')||{}).textContent||''};
  })()`);
  assert('趋势图副题注明溃坝主判据=米级切深', /溃坝威胁主判据＝泄流槽切深（米级/.test(s8.sub), s8.sub.slice(-80));

  assert('0 JS错误', errors === 0, 'errors=' + errors);

  // ---- 截图：建模页 + 形变分析页 ----
  await evalJS(`(function(){document.querySelector('#m3-stageSwitch [data-stage="post"]');return 1;})()`);
  await send('Page.navigate', {url: 'file://' + FILE});
  await sleep(3500);
  await evalJS(`(function(){var b=document.querySelector('[data-go="model"]');if(b)b.click();return 1;})()`);
  await sleep(1200);
  let shot = await send('Page.captureScreenshot', {format: 'png'});
  fs.writeFileSync('/Users/xu/WorkBuddy/2026-12-09-14-41-23/testdata/v494_model.png', Buffer.from(shot.result.data, 'base64'));

  await evalJS(`(function(){var b=document.querySelector('[data-go="dash"],#nav-dash');if(b)b.click();return 1;})()`);
  await sleep(1200);
  shot = await send('Page.captureScreenshot', {format: 'png'});
  fs.writeFileSync('/Users/xu/WorkBuddy/2026-12-09-14-41-23/testdata/v494_dash.png', Buffer.from(shot.result.data, 'base64'));

  console.log('\\n===== 结果: ' + pass + ' 通过 / ' + fail + ' 失败 =====');
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.log('SCRIPT ERROR: ' + e.message); process.exit(2); });
