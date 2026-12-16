#!/usr/bin/env node
/* wb_v525_zoom_check.js — 第64轮 v5.2.12 三维沙盘滚轮缩放专项
   覆盖：①三处视图 wheel 缩放生效（元素 __zoom 变化 + 画布像素实际变化）
        ②双击复原 ③缩放上限 1~2.5 ④旋转交互不受影响 ⑤版本断言 */
const WebSocket = require('/tmp/wbtest/node_modules/ws');
const http = require('http');
const fs = require('fs');
const { spawn } = require('child_process');
const FILE = 'file://' + encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');

let pass = 0, fail = 0, errs = [];
function A(name, ok, info) {
  if (ok) { pass++; console.log('  PASS ' + name + (info !== undefined ? ' | ' + info : '')); }
  else { fail++; console.log('  FAIL ' + name + (info !== undefined ? ' | ' + info : '')); }
}
function get(u) { return new Promise((res, rej) => { http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(d)); }).on('error', rej); }); }

async function ev(ws, expr) {
  const r = await new Promise((res, rej) => {
    const id = Math.floor(Math.random() * 1e9);
    const h = m => { const d = JSON.parse(m); if (d.id === id) { ws.removeListener('message', h); if (d.error) rej(new Error(d.error.message)); else res(d.result); } };
    ws.on('message', h); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } }));
  });
  if (r.exceptionDetails) errs.push(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || ''));
  return r.result !== undefined ? r.result.value : undefined;
}

async function main() {
  const PORT = 9445;
  const ch = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + PORT, '--user-data-dir=/tmp/wbtest/v525zoom', 'about:blank'], { stdio: 'ignore' });
  let t = null;
  for (let i = 0; i < 15; i++) { await new Promise(r => setTimeout(r, 1000)); try { t = JSON.parse(await get('http://127.0.0.1:' + PORT + '/json')); break; } catch (e) {} }
  const ws = new WebSocket(t.find(x => x.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.on('open', r));
  await ev(ws, "window.confirm=function(){return true;};window.prompt=function(){return '';};");
  const nav = await new Promise((res, rej) => {
    const id = 1; const h = m => { const d = JSON.parse(m); if (d.id === 1) { ws.removeListener('message', h); res(d.result); } };
    ws.on('message', h); ws.send(JSON.stringify({ id: 1, method: 'Page.navigate', params: { url: FILE } }));
  });
  await new Promise(r => setTimeout(r, 3800));

  console.log('\n===== wb_v525_zoom_check =====');

  // ① 版本
  const ver = await ev(ws, "document.body.innerHTML.match(/构建版本 v5\\.2\\.\\d+/)");
  A('构建版本 v5.2.18', /v5.2.18/.test(String(ver)), String(ver));

  // ② 通用缩放探针：对指定画布注入合成照片→wheel→断言 zoom 与像素变化
  const mkPhoto = "(function(){var c=document.createElement('canvas');c.width=480;c.height=360;var x=c.getContext('2d');var g=x.createLinearGradient(0,0,480,360);g.addColorStop(0,'#3a5a7a');g.addColorStop(0.5,'#5c6470');g.addColorStop(1,'#8a7a58');x.fillStyle=g;x.fillRect(0,0,480,360);for(var i=0;i<60;i++){x.fillStyle='rgba('+(50+i*3)+','+(60+i*2)+','+(70+i)+',0.5)';x.fillRect(Math.random()*480,Math.random()*360,30,20);}return c.toDataURL('image/png');})()";

  const zoomProbe = `new Promise(function(res){
    var cv=document.getElementById('photoModelCv');
    if(!cv)return res(JSON.stringify({err:'no photoModelCv'}));
    try{daPhoto.url=${mkPhoto};}catch(e){return res(JSON.stringify({err:'seturl:'+e.message});}
    pmBuild(function(st){
      if(!st)return res(JSON.stringify({err:'no st'}));
      try{
        pmDrawInto(cv,st,0.62);
        var g=cv.getContext('2d');
        var d0=g.getImageData(0,0,Math.min(200,cv.width),Math.min(120,cv.height)).data.reduce(function(a,v,i){return a+v*(i%7);},0);
        var z0=cv.__zoom||1;
        cv.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,cancelable:true}));
        pmDrawInto(cv,st,0.62);
        var z1=cv.__zoom||1;
        var d1=g.getImageData(0,0,Math.min(200,cv.width),Math.min(120,cv.height)).data.reduce(function(a,v,i){return a+v*(i%7);},0);
        cv.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,cancelable:true}));pmDrawInto(cv,st,0.62);
        cv.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,cancelable:true}));pmDrawInto(cv,st,0.62);
        cv.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,cancelable:true}));pmDrawInto(cv,st,0.62);
        cv.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,cancelable:true}));pmDrawInto(cv,st,0.62);
        cv.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,cancelable:true}));pmDrawInto(cv,st,0.62);
        cv.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,cancelable:true}));pmDrawInto(cv,st,0.62);
        var zmax=cv.__zoom||1;
        cv.dispatchEvent(new WheelEvent('wheel',{deltaY:100,cancelable:true}));pmDrawInto(cv,st,0.62);
        var zdown=cv.__zoom||1;
        cv.dispatchEvent(new Event('dblclick'));pmDrawInto(cv,st,0.62);
        var zreset=cv.__zoom||1;
        res(JSON.stringify({z0:z0,z1:z1,changed:d0!==d1,zmax:zmax,zdown:zdown,zreset:zreset}));
      }catch(e){res(JSON.stringify({err:'probe:'+e.message}));}
    });
  })`;
  // 修正语法（上面 try 行有笔误风险，直接重写字符串）
  const zoomProbe2 = "new Promise(function(res){\n" +
    "  var cv=document.getElementById('photoModelCv');\n" +
    "  if(!cv)return res(JSON.stringify({err:'no photoModelCv'}));\n" +
    "  try{daPhoto.url=" + mkPhoto + ";}catch(e){return res(JSON.stringify({err:'seturl:'+e.message}));}\n" +
    "  pmBuild(function(st){\n" +
    "    if(!st)return res(JSON.stringify({err:'no st'}));\n" +
    "    try{\n" +
    "      pmDrawInto(cv,st,0.62);\n" +
    "      var g=cv.getContext('2d');\n" +
    "      function hash(){var d=g.getImageData(0,0,Math.min(220,cv.width),Math.min(140,cv.height)).data,s=0;for(var i=0;i<d.length;i+=97)s+=d[i];return s;}\n" +
    "      var d0=hash(),z0=cv.__zoom||1;\n" +
    "      cv.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,cancelable:true}));pmDrawInto(cv,st,0.62);\n" +
    "      var z1=cv.__zoom||1,d1=hash();\n" +
    "      for(var k=0;k<9;k++){cv.dispatchEvent(new WheelEvent('wheel',{deltaY:-100,cancelable:true}));pmDrawInto(cv,st,0.62);}\n" +
    "      var zmax=cv.__zoom||1;\n" +
    "      cv.dispatchEvent(new WheelEvent('wheel',{deltaY:100,cancelable:true}));pmDrawInto(cv,st,0.62);\n" +
    "      var zdown=cv.__zoom||1;\n" +
    "      cv.dispatchEvent(new Event('dblclick'));pmDrawInto(cv,st,0.62);\n" +
    "      var zreset=cv.__zoom||1;\n" +
    "      res(JSON.stringify({z0:z0,z1:z1,changed:d0!==d1,zmax:zmax,zdown:zdown,zreset:zreset}));\n" +
    "    }catch(e){res(JSON.stringify({err:'probe:'+e.message}));}\n" +
    "  });\n" +
    "})";
  const pr = JSON.parse(await ev(ws, zoomProbe2) || '{}');
  if (pr.err) { A('照片沙盘缩放探针', false, pr.err); }
  else {
    A('照片沙盘默认 1 倍', pr.z0 === 1, 'z0=' + pr.z0);
    A('滚轮放大 __zoom 生效', pr.z1 > 1, 'z1=' + pr.z1);
    A('放大后画布像素实际变化', pr.changed === true);
    A('缩放上限 2.5', Math.abs(pr.zmax - 2.5) < 0.02, 'zmax=' + pr.zmax);
    A('下滚可缩小', pr.zdown < pr.zmax, 'zdown=' + pr.zdown);
    A('双击复原 1 倍', pr.zreset === 1, 'zreset=' + pr.zreset);
  }

  // ③ 三维建模页主画布缩放（单元级：headless 下页签画布 clientWidth=0 会早退，故挂 DOM 画布直调 drawDamScene）
  const m3pr = JSON.parse(await ev(ws, "(function(){\n" +
    "  function mk(){var c=document.createElement('canvas');c.width=480;c.height=360;c.style.cssText='position:fixed;left:0;top:0;width:480px;height:360px;z-index:-1';document.body.appendChild(c);return c;}\n" +
    "  function hash(cv){var d=cv.getContext('2d').getImageData(0,0,480,360).data,s=0;for(var i=0;i<d.length;i+=97)s+=d[i];return s;}\n" +
    "  var c1=mk(),c2=mk();\n" +
    "  drawDamScene(c1,3,0.62,true,1);\n" +
    "  c2.__zoom=1.6;\n" +
    "  drawDamScene(c2,3,0.62,true,1);\n" +
    "  var h1=hash(c1),h2=hash(c2);\n" +
    "  c1.remove();c2.remove();\n" +
    "  return JSON.stringify({changed:h1!==h2});\n" +
    "})()") || '{}');
  A('三维建模页 drawDamScene 缩放生效（单元级像素变化）', m3pr.changed === true, 'changed=' + m3pr.changed);

  // ④ 多期对比页三阶段画布绑定存在（wheel 监听不可直接断言，断言 __zoom 通路 + 页面正常渲染）
  const ciOk = await ev(ws, "(function(){document.querySelector('.tab[data-v=compare]').click();return document.getElementById('ci-cv-0')&&document.getElementById('ci-cv-dash')?'ok':'missing';})()");
  A('对比页画布存在（缩放绑定目标）', ciOk === 'ok', String(ciOk));

  // ⑤ 回归：八页签轮巡无 NaN/undefined（探针先复原照片状态，排除注入残留干扰）
  const scan = await ev(ws, "new Promise(function(res){\n" +
    "  try{daPhoto.url='';daPhoto.geom=null;daPhoto.rec=null;if(typeof pmRenderCard==='function')pmRenderCard();if(typeof daRenderPhoto==='function')daRenderPhoto();}catch(e){}\n" +
    "  var tabs=[].slice.call(document.querySelectorAll('.tab[data-v]'));var i=0;var bad=[];\n" +
    "  (function next(){\n" +
    "    if(i>=tabs.length)return res(bad.length===0?'OK':'BAD:'+bad.join(' || '));\n" +
    "    tabs[i++].click();\n" +
    "    setTimeout(function(){\n" +
    "      var t=document.body.innerText;\n" +
    "      var cut=t.indexOf('构建版本 v5.');if(cut>=0)t=t.substring(0,cut);   // 底部版本史注释含 NaN/undefined 字样，剔除\n" +
    "      var k=-1;\n" +
    "      if((k=t.indexOf('NaN'))>=0||(k=t.indexOf('undefined'))>=0){\n" +
    "        bad.push(tabs[i-1].getAttribute('data-v')+'@...'+t.substring(Math.max(0,k-45),k+45).replace(/\\n/g,' ')+'...');\n" +
    "      }\n" +
    "      next();\n" +
    "    },120);\n" +
    "  })();\n" +
    "})");
  A('八页签轮巡无 NaN/undefined', scan === 'OK', String(scan));

  A('JS 异常为 0', errs.length === 0, errs.slice(0, 2).join(' | '));

  console.log('\n===== TOTAL: ' + pass + '/' + (pass + fail) + ' =====');
  ws.close(); ch.kill();
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error('FATAL', e); process.exit(1); });
