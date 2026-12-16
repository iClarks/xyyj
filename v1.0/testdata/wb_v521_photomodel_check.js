// v5.2.12 第53轮专项：上传照片自动生成近似沙盘（照片卡 + 多期模型对比页同步）
const WebSocket=require('/tmp/wbtest/node_modules/ws');
const http=require('http');const {spawn}=require('child_process');
const FILE='file://'+encodeURI('/Users/xu/WorkBuddy/2026-12-09-14-41-23/边坡形变监测分析平台.html');
function get(u){return new Promise((res,rej)=>{http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej);});}
async function main(){
  const PORT=9441;
  const ch=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port='+PORT,'--user-data-dir=/tmp/wbtest/v520c','--window-size=1440,1200','about:blank'],{stdio:'ignore'});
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
  await ev("(function(){window.confirm=function(){return true;};window.cloudPushState=function(){};window.cloudPushImages=function(){};window.cloudSyncImages=function(){};if(typeof DAM_SEED!=='undefined'){damData=JSON.parse(JSON.stringify(DAM_SEED));try{localStorage.setItem(DAM_KEY,JSON.stringify(damData));}catch(e){}rerenderCloudData();}return 1;})()");
  // 画布非空白检测
  const cvFill=async sel=>await ev(`(function(){
    var cv=document.querySelector('${sel}');if(!cv||!cv.width)return -1;
    var g=cv.getContext('2d');var d=g.getImageData(0,0,cv.width,cv.height).data;
    var n=0;for(var i=3;i<d.length;i+=4)if(d[i]>0)n++;
    return n/(d.length/4);
  })()`);

  console.log('===== A. 版本与桥接 =====');
  A('版本 v5.2.18',(await ev("(document.body.innerText.match(/构建版本 v[\\d.]+/)||[''])[0]"))==='构建版本 v5.2.18');
  A('ci 建模桥接已暴露',await ev("typeof window.__ciBuildFromURL==='function'&&typeof window.__ciDrawSandbox==='function'&&typeof window.__ciDashSlotRender==='function'")===true);
  A('沙盘行存在且函数挂接完成',await ev("!!document.getElementById('photoModelRow')&&typeof pmRenderCard==='function'&&typeof pmBuild==='function'")===true);
  /* 第74轮适配：云端照片自动回填（cloudPull）会让任何新环境的 daPhoto.url 非空——"初始空态"改为本地态归零后验证（测的是空态渲染分支，与云端环境无关） */
  A('compare 页照片槽空态（本地归零后）',await ev("(function(){return new Promise(function(res){window.daPhoto={url:'',geom:null,rec:null};document.querySelector('.tab[data-v=\"compare\"]').click();requestAnimationFrame(function(){requestAnimationFrame(function(){res(document.getElementById('ci-none-dash').style.display!==\"none\"&&document.getElementById('ciDashStatus').textContent.indexOf('未上传')>=0);});});});})()")===true);

  console.log('===== B. 上传照片 → 照片卡沙盘 =====');
  await ev(`document.querySelector('.tab[data-v="dash"]').click()`);
  await new Promise(r=>setTimeout(r,400));
  await ev(`(function(){
    var oc=document.createElement('canvas');oc.width=640;oc.height=420;
    var g=oc.getContext('2d');
    var gr=g.createLinearGradient(0,0,0,420);gr.addColorStop(0,'#8aa5c8');gr.addColorStop(1,'#6b7f5e');
    g.fillStyle=gr;g.fillRect(0,0,640,420);
    g.fillStyle='#3b6ea8';g.beginPath();g.ellipse(320,280,220,90,0,0,7);g.fill();
    g.fillStyle='#8b7355';g.beginPath();g.moveTo(120,300);g.lineTo(240,110);g.lineTo(380,300);g.closePath();g.fill();
    daPhoto={url:oc.toDataURL('image/png'),geom:{waterPct:35,axisTxt:'斜向',damTxt:'堰塞体明显'},rec:null};
    daRenderPhoto();
    return 1;
  })()`);
  await new Promise(r=>setTimeout(r,2000)); // 等 Image 加载+建模
  A('照片沙盘行显示',await ev("document.getElementById('photoModelRow').style.display==='block'")===true);
  const fill1=await cvFill('#photoModelCv');
  A('照片卡沙盘已绘制非空白',fill1>0.10,'fill='+fill1.toFixed(2));
  A('沙盘标注"来自你上传的照片"',await ev("document.getElementById('photoModelRow').innerText.indexOf('来自你上传的照片')>=0")===true);
  // 拖拽旋转：模拟 pointer 事件后画面变化
  const before=await cvFill('#photoModelCv');
  await ev(`(function(){
    var cv=document.getElementById('photoModelCv');
    cv.dispatchEvent(new PointerEvent('pointerdown',{clientX:100,bubbles:true}));
    cv.dispatchEvent(new PointerEvent('pointermove',{clientX:260,bubbles:true}));
    window.dispatchEvent(new PointerEvent('pointerup'));
    return 1;
  })()`);
  await new Promise(r=>setTimeout(r,300));
  const after=await cvFill('#photoModelCv');
  A('拖拽旋转后重绘正常',after>0.10,'after='+after.toFixed(2));

  console.log('===== C. 多期模型对比页同步展示 =====');
  await ev(`document.querySelector('.tab[data-v="compare"]').click()`);
  await new Promise(r=>setTimeout(r,800));
  A('照片槽空态隐藏',await ev("document.getElementById('ci-none-dash').style.display==='none'")===true);
  A('照片槽状态提示已生成',await ev("document.getElementById('ciDashStatus').textContent.indexOf('已用你上传的照片')>=0")===true);
  const fill2=await cvFill('#ci-cv-dash');
  A('照片槽沙盘已绘制非空白',fill2>0.10,'fill='+fill2.toFixed(2));
  // 三阶段画布仍然正常（原有功能不回归）
  const s1=await cvFill('#cmpPre'),s2=await cvFill('#cmpBase'),s3=await cvFill('#cmpNow');
  A('三阶段沙盘仍正常',s1>0.2&&s2>0.2&&s3>0.2,[s1.toFixed(2),s2.toFixed(2),s3.toFixed(2)].join(','));

  console.log('===== D. 清除照片 → 两处同步清空 =====');
  await ev(`document.querySelector('.tab[data-v="dash"]').click()`);
  await new Promise(r=>setTimeout(r,300));
  await ev("daPhoto={url:'',geom:null,rec:null};try{localStorage.removeItem(DA_PHOTO_KEY);}catch(e){}daRenderPhoto();");
  await new Promise(r=>setTimeout(r,400));
  A('照片卡沙盘行隐藏',await ev("document.getElementById('photoModelRow').style.display==='none'")===true);
  await ev(`document.querySelector('.tab[data-v="compare"]').click()`);
  await new Promise(r=>setTimeout(r,800));
  A('compare 照片槽回到空态',await ev("document.getElementById('ci-none-dash').style.display!==\"none\"")===true);

  console.log('===== E. 云端回填照片 → 沙盘自动重建 =====');
  await ev(`document.querySelector('.tab[data-v="dash"]').click()`);
  await new Promise(r=>setTimeout(r,300));
  await ev(`(function(){
    var oc=document.createElement('canvas');oc.width=500;oc.height=360;
    var g=oc.getContext('2d');g.fillStyle='#7f9a6d';g.fillRect(0,0,500,360);
    g.fillStyle='#3f74ad';g.beginPath();g.ellipse(250,220,180,70,0,0,7);g.fill();
    window.__cloudApplyPhoto({url:oc.toDataURL('image/png'),geom:{waterPct:30,axisTxt:'t',damTxt:'d'},rec:null});
    return 1;
  })()`);
  await new Promise(r=>setTimeout(r,2000));
  A('云端回填后沙盘重建',await cvFill("#photoModelCv")>0.10);
  A('JS 异常为 0',errs.length===0,errs.slice(0,2).join(';'));

  console.log('===== F. 回归：页签/闭环/校验 =====');
  const tabs=await ev(`[...document.querySelectorAll('.tab')].map(function(t){return t.dataset.v;})`);
  for(const v of tabs){await ev(`document.querySelector('.tab[data-v="${v}"]').click()`);await new Promise(r=>setTimeout(r,250));}
  A('八页签无 NaN/undefined',await ev("/NaN|undefined/.test(document.body.innerText.replace(/构建版本[\\s\\S]*/,''))")===false);
  await ev(`document.querySelector('.tab[data-v="dash"]').click()`);
  await new Promise(r=>setTimeout(r,400));
  A('闭环详情/空态无 undefined',await ev("(function(){loopRender();var d=document.getElementById('loopDetail'),e=document.getElementById('loopEmpty');return (e.style.display!=='none')?e.innerText.indexOf('undefined')<0:d.innerText.indexOf('undefined')<0;})()")===true);
  A('复测录入 -1 仍被拒',await ev("(function(){var n=damData[0].recs.length;$('dmStage').value='cut';$('dmPile').value='24';$('dmSub').value='-1';$('dmDisp').value='10';$('dmDate').value='2026-12-20';$('damSave').click();return damData[0].recs.length===n;})()")===true);
  A('照片角标仍在',await ev("(function(){var t=document.querySelector('#photoShot .photo-tag');return !!t&&t.innerText.indexOf('非三维模型')>=0;})()")===true);
  await ev("saveDams()");
  A('localStorage 与内存一致',await ev("JSON.stringify(JSON.parse(localStorage.getItem(DAM_KEY)))===JSON.stringify(damData)")===true);

  console.log('\nTOTAL: '+pass+'/'+total+(errs.length?' | JS异常:'+errs.length:''));
  ws.close();ch.kill();process.exit(pass===total?0:1);
}
main().catch(e=>{console.error('ERR',e);process.exit(2);});
