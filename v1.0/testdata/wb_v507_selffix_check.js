const WebSocket = require('/tmp/wbtest/node_modules/ws');
const http = require('http');
const { spawn } = require('child_process');

const FILE = '/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html';
const PORT = 9342;

function httpGet(url) {
  return new Promise((res, rej) => {
    http.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej);
  });
}

async function main() {
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + PORT,
    '--user-data-dir=/tmp/wbtest/profile2', 'about:blank'
  ], { stdio: 'ignore' });
  let targets = null;
  for (let i = 0; i < 12; i++) {
    await new Promise(r => setTimeout(r, 1000));
    try { targets = JSON.parse(await httpGet('http://127.0.0.1:' + PORT + '/json')); break; } catch (e) {}
  }
  if (!targets) throw new Error('chrome devtools not up');
  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  let id = 0; const pend = {}; const errors = [];
  function send(method, params) {
    return new Promise((res) => { const i = ++id; pend[i] = res; ws.send(JSON.stringify({ id: i, method, params })); });
  }
  ws.on('message', m => {
    const d = JSON.parse(m);
    if (d.id && pend[d.id]) { pend[d.id](d.result); delete pend[d.id]; }
    if (d.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300));
  });
  await new Promise(r => ws.on('open', r));
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: 'file://' + encodeURI(FILE) });
  await new Promise(r => setTimeout(r, 2500));
  // 测试隔离：禁用所有云写，避免探针数据污染共享云端
  await send('Runtime.evaluate',{expression:"(function(){window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};if(typeof DAM_SEED!=='undefined'&&typeof rerenderCloudData==='function'){damData=JSON.parse(JSON.stringify(DAM_SEED));try{localStorage.setItem(DAM_KEY,JSON.stringify(damData));}catch(e){}rerenderCloudData();}return 1;})()",returnByValue:true});

  const checks = [];
  function assert(name, ok, extra) { checks.push((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' | ' + extra : '')); }
  const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result.value;

  assert('版本 v5.2.18', (await ev("/v5.2.18/.test(document.body.innerText)")) === true);
  // 修复①：阈值线恒画（源码结构断言：阈值线绘制不再包在 ptFilter 条件块内）
  const src = await ev("drawTrend.toString()");
  assert('修复① 阈值线无条件块', src.includes('阈值线改为恒画') || (src.includes('阈值线（沉降/位移共用判线·恒画') && !src.includes("if(ptFilter!=='MP-12'){\n    var ty")), src.slice(src.indexOf('阈值线'), src.indexOf('阈值线') + 60));
  // 修复②：SVG 底注措辞
  const svgTxt = await ev("document.querySelector('.c-trend svg[aria-label]').textContent");
  assert('修复② SVG 底注改"未必直接致溃"', svgTxt.includes('未必直接致溃') && !svgTxt.includes('未必危险'));
  // 修复③：白话卡兜底注
  const sub = await ev("document.querySelector('#glossMask .modal div').textContent");
  assert('修复③ 白话卡加数据时效兜底注', sub.includes('为演示复测数据口径') && sub.includes('以页面实时读数为准'));
  // 回归：白话卡仍可用、趋势图渲染、0 异常
  await ev("document.getElementById('glossBtn').click()");
  await new Promise(r => setTimeout(r, 200));
  assert('白话弹窗可开', (await ev("document.getElementById('glossMask').classList.contains('show')")) === true);
  await ev("document.getElementById('glossX').click()");
  // 三种筛选态轮巡重绘无异常
  for (const pt of ['both', 'MP-07', 'MP-12']) {
    await ev(`document.querySelector('.pt-switch [data-pt="${pt}"]').click()`);
    await new Promise(r => setTimeout(r, 250));
  }
  assert('JS 异常数量为 0', errors.length === 0, errors.join(' ; ').slice(0, 300));

  console.log(checks.join('\n'));
  console.log('TOTAL: ' + checks.filter(c => c.startsWith('PASS')).length + '/' + checks.length);
  ws.close(); chrome.kill();
  process.exit(checks.every(c => c.startsWith('PASS')) ? 0 : 1);
}
main().catch(e => { console.error('ERR', e); process.exit(2); });
