// 第39轮：全页级别词扫描（阈值判线一致性检查）
const { spawn } = require('child_process');
const WebSocket = require('/tmp/wbtest/node_modules/ws');
const http = require('http');

const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9362',
   '--user-data-dir=/tmp/wbtest/profileI', '--window-size=1440,2600',
   'file:///Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html'], { stdio: 'ignore' });

let id = 0; const pend = {}; let ws;
function send(m, p) { return new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: m, params: p })); }); }

const KWS = ['稳定', '正常', '红警', '红色预警', '橙色', '绿色稳定', '超阈', '注意级', '警示级', '警戒', '关注', '已超', '未超', '趋稳', '趋缓', 'Ⅰ级', 'Ⅱ级', 'Ⅲ级', 'Ⅳ级'];

setTimeout(() => {
  http.get('http://127.0.0.1:9362/json', r => {
    let s = '';
    r.on('data', d => s += d);
    r.on('end', () => {
      const t = JSON.parse(s).find(x => x.type === 'page');
      ws = new WebSocket(t.webSocketDebuggerUrl);
      ws.on('message', m => { const d = JSON.parse(m); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; } });
      ws.on('open', async () => {
        await new Promise(r => setTimeout(r, 3200));
        const tabs = ['dash', 'dam', 'compare', 'model', 'ledger', 'report', 'ruler', 'resil'];
        for (const tb of tabs) {
          await send('Runtime.evaluate', { expression: 'document.querySelector(".tab[data-v=' + tb + ']").click();1', returnByValue: true });
          await new Promise(r => setTimeout(r, 1100));
          // 用 JSON 传表达式避免转义
          const expr = [
            'var el=document.getElementById("v-' + tb + '");',
            'var txt=el.innerText.replace(/\\s+/g," ");',
            'var out=[];',
            'var kws=' + JSON.stringify(KWS) + ';',
            'kws.forEach(function(k){var idx=0,c=0;',
            'while((idx=txt.indexOf(k,idx))>-1&&c<6){',
            'out.push("["+k+"] …"+txt.slice(Math.max(0,idx-45),idx+50)+"…");idx+=k.length;c++;}',
            '});',
            'out.join("\\n——\\n")||"(无级别词)"'
          ].join('');
          const res = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
          console.log('═══════ 页面[' + tb + '] ═══════');
          console.log(res.result.result.value);
        }
        chrome.kill(); process.exit(0);
      });
    });
  });
}, 2500);
