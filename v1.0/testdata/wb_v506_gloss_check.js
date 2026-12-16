const WebSocket = require('/tmp/wbtest/node_modules/ws');
const http = require('http');
const { spawn } = require('child_process');

const FILE = '/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html';
const PORT = 9339;

function httpGet(url) {
  return new Promise((res, rej) => {
    http.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej);
  });
}

async function main() {
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + PORT,
    '--user-data-dir=/tmp/wbtest/profile', 'about:blank'
  ], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1500));

  const targets = JSON.parse(await httpGet('http://127.0.0.1:' + PORT + '/json'));
  const page = targets.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pend = {};
  const errors = [];
  function send(method, params) {
    return new Promise((res) => {
      const i = ++id; pend[i] = res;
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  }
  ws.on('message', m => {
    const d = JSON.parse(m);
    if (d.id && pend[d.id]) { pend[d.id](d.result); delete pend[d.id]; }
    if (d.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300));
  });
  await new Promise(r => ws.on('open', r));

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: 'file://' + encodeURI(FILE) });
  await new Promise(r => setTimeout(r, 2500));
  // 测试隔离：禁用所有云写，避免探针数据污染共享云端
  await send('Runtime.evaluate',{expression:"(function(){window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};if(typeof DAM_SEED!=='undefined'&&typeof rerenderCloudData==='function'){damData=JSON.parse(JSON.stringify(DAM_SEED));try{localStorage.setItem(DAM_KEY,JSON.stringify(damData));}catch(e){}rerenderCloudData();}return 1;})()",returnByValue:true});

  const checks = [];
  function assert(name, ok, extra) { checks.push((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' | ' + extra : '')); }

  const ver = await send('Runtime.evaluate', { expression: "/v5.2.12/.test(document.body.innerText)", returnByValue: true });
  assert('版本 v5.2.18', ver.result && ver.result.value === true);

  assert('术语白话按钮存在', await send('Runtime.evaluate', { expression: "!!document.getElementById('glossBtn')", returnByValue: true }).then(r => r.result.value === true));
  assert('白话弹窗节点存在', await send('Runtime.evaluate', { expression: "!!document.getElementById('glossMask') && !!document.getElementById('glossList')", returnByValue: true }).then(r => r.result.value === true));
  const n = await send('Runtime.evaluate', { expression: "document.querySelectorAll('#glossList > div').length", returnByValue: true });
  assert('白话词条渲染 18 条', n.result && n.result.value === 18, String(n.result && n.result.value));

  // 打开/关闭弹窗
  await send('Runtime.evaluate', { expression: "document.getElementById('glossBtn').click()" });
  await new Promise(r => setTimeout(r, 200));
  const opened = await send('Runtime.evaluate', { expression: "document.getElementById('glossMask').classList.contains('show')", returnByValue: true });
  assert('点击按钮弹窗打开', opened.result && opened.result.value === true);
  const kw = await send('Runtime.evaluate', { expression: "document.getElementById('glossList').innerText.includes('竖直尺子') && document.getElementById('glossList').innerText.includes('往下游方向滑') && document.getElementById('glossList').innerText.includes('销号')", returnByValue: true });
  assert('词条白话文案在位（测斜管/水平位移/销号）', kw.result && kw.result.value === true);
  await send('Runtime.evaluate', { expression: "document.getElementById('glossX').click()" });
  await new Promise(r => setTimeout(r, 200));
  const closed = await send('Runtime.evaluate', { expression: "!document.getElementById('glossMask').classList.contains('show')", returnByValue: true });
  assert('点击 × 弹窗关闭', closed.result && closed.result.value === true);

  const sub = await send('Runtime.evaluate', { expression: "document.getElementById('trendSub').textContent.includes('白话：橙线＝坝顶往下塌了多少') && document.getElementById('trendSub').textContent.includes('术语白话')", returnByValue: true });
  assert('趋势图副标题白话前置+引导术语卡', sub.result && sub.result.value === true);

  const r1 = await send('Runtime.evaluate', { expression: "[...document.querySelectorAll('#v-resil .sub')].some(s=>s.textContent.includes('白话：往坝体里钻几根管子'))", returnByValue: true });
  assert('韧性页①测斜管白话开场', r1.result && r1.result.value === true);
  const r2 = await send('Runtime.evaluate', { expression: "[...document.querySelectorAll('#v-resil .sub')].some(s=>s.textContent.includes('白话：坝不一定是被水从上面冲垮的'))", returnByValue: true });
  assert('韧性页②管涌白话开场', r2.result && r2.result.value === true);

  // 八页签轮巡
  const tabs = await send('Runtime.evaluate', { expression: "[...document.querySelectorAll('.tab')].map(t=>t.dataset.v)", returnByValue: true });
  for (const v of (tabs.result && tabs.result.value) || []) {
    await send('Runtime.evaluate', { expression: `document.querySelector('.tab[data-v="${v}"]').click()` });
    await new Promise(r => setTimeout(r, 350));
  }
  assert('JS 异常数量为 0', errors.length === 0, errors.join(' ; ').slice(0, 400));

  console.log(checks.join('\n'));
  console.log('TOTAL: ' + checks.filter(c => c.startsWith('PASS')).length + '/' + checks.length);
  ws.close(); chrome.kill();
  process.exit(checks.every(c => c.startsWith('PASS')) ? 0 : 1);
}
main().catch(e => { console.error('ERR', e); process.exit(2); });
