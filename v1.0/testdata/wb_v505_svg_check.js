const WebSocket = require('/tmp/wbtest/node_modules/ws');
const http = require('http');
const { spawn } = require('child_process');

const FILE = '/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html';
const PORT = 9338;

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

  const checks = [];
  function assert(name, ok, extra) { checks.push((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' | ' + extra : '')); }

  const ver = await send('Runtime.evaluate', { expression: "document.body.innerText.match(/v5\\d*\\.\\d+\\.\\d+|v5\\.0\\.5/)", returnByValue: true });
  assert('版本 v5.0.5', ver.result && /v5\.0\.5/.test(ver.result.value || ''), (ver.result || {}).value);

  const svg = await send('Runtime.evaluate', { expression: "!!document.querySelector('.c-trend svg[aria-label]') && document.querySelector('.c-trend svg[aria-label]').getBoundingClientRect().width", returnByValue: true });
  assert('趋势卡内嵌 SVG 存在且有宽度', svg.result && svg.result.value > 300, String(svg.result && svg.result.value));

  const svgText = await send('Runtime.evaluate', { expression: "document.querySelector('.c-trend svg[aria-label]').textContent.includes('水平位移 34mm') && document.querySelector('.c-trend svg[aria-label]').textContent.includes('测点沉降 71mm') && document.querySelector('.c-trend svg[aria-label]').textContent.includes('失稳前兆')", returnByValue: true });
  assert('SVG 文案含 MP-12 34mm / MP-07 71mm / 失稳前兆', svgText.result && svgText.result.value === true);

  // 页签轮巡：切到全部页签确保无异常
  const tabs = await send('Runtime.evaluate', { expression: "[...document.querySelectorAll('.tab')].map(t=>t.dataset.v)", returnByValue: true });
  const tabList = (tabs.result && tabs.result.value) || [];
  for (const v of tabList) {
    await send('Runtime.evaluate', { expression: `document.querySelector('.tab[data-v="${v}"]').click()` });
    await new Promise(r => setTimeout(r, 350));
  }
  // 回到形变分析页
  await send('Runtime.evaluate', { expression: "document.querySelector('.tab[data-v=\"dash\"]').click()" });
  await new Promise(r => setTimeout(r, 500));

  const legend = await send('Runtime.evaluate', { expression: "document.body.innerText.includes('水平位移（MP-12）')", returnByValue: true });
  assert('图例仍为水平位移（MP-12）', legend.result && legend.result.value === true);

  assert('JS 异常数量为 0', errors.length === 0, errors.join(' ; ').slice(0, 400));

  console.log(checks.join('\n'));
  console.log('TOTAL: ' + checks.filter(c => c.startsWith('PASS')).length + '/' + checks.length);
  ws.close(); chrome.kill();
  process.exit(checks.every(c => c.startsWith('PASS')) ? 0 : 1);
}
main().catch(e => { console.error('ERR', e); process.exit(2); });
