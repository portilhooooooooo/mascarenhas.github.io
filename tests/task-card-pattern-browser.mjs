import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';

const port=5183;
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--config','vite.ux.config.ts','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:['ignore','pipe','pipe']});
let browser;
try {
  await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(new Error('preview timeout')),20000);
    server.stdout.on('data',d=>{if(d.toString().includes('Local:')){clearTimeout(timeout);resolve();}});
    server.on('exit',c=>{clearTimeout(timeout);reject(new Error('preview exited '+c));});
  });
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(8000);
  await page.addInitScript(()=>{
    let api;
    const type=new URLSearchParams(location.search).get('cardTestType');
    Object.defineProperty(window,'MBA_API',{configurable:true,get:()=>api,set:value=>{
      const original=value.request;
      api={...value,request:async(path,options)=>{
        if(path.endsWith('/encerramento-preview'))return {proposal:{id:'demo-1',question:'Você concorda que esse processo possa ser encerrado como vitória?',statement:'Identificamos sentença favorável ao banco.',answers:{sentence_outcome:'dismissed_on_merits'},draft:{},screening:{reason:'acordao_vitoria',deadline:null,fields:[],transit_required:true}}};
        if(path==='/api/motivo-derrota/catalog')return {motivos:[{codigo:1,rotulo:'Motivo demonstrativo'}],naturezas:[{codigo:'P',label:'Processual'}]};
        if(path.endsWith('/motivo-derrota-status'))return {job:null};
        if(options?.method==='POST'&&!path.endsWith('/next-agreement'))return {};
        const result=await original(path,options);
        if(type&&/^\/api\/tasks(?:\?|$)/.test(path)&&Array.isArray(result))return result.map(t=>({...t,type}));
        return result;
      }};
    }});
  });
  const dialog=page.locator('.task-card-shell');
  const measure=()=>dialog.evaluate(el=>{
    const rect=x=>{const r=x.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)};
    const body=el.querySelector('.task-form-content'),footer=el.querySelector('.qa-action-bar'),question=[...el.querySelectorAll('.task-question h3')].find(x=>x.getClientRects().length);
    const buttons=[...footer.querySelectorAll('button')],styles=buttons.map(x=>getComputedStyle(x));
    return {shell:rect(el),body:rect(body),footer:rect(footer),buttons:buttons.map(x=>({label:x.textContent.trim(),rect:rect(x)})),font:getComputedStyle(question).fontSize,background:styles[2].backgroundColor,borders:styles.slice(0,2).map(x=>x.borderTopWidth),hint:el.querySelector('.qa-shortcut-hint').textContent,scroll:getComputedStyle(body).overflowY};
  });
  const open=async(scenario,type='')=>{
    await page.goto('http://127.0.0.1:'+port+'/?scenario='+scenario+(type?'&cardTestType='+type:''));
    await page.locator('.tcal-item').first().click();
    await dialog.locator('.qa-action-bar').waitFor();
    await page.evaluate(()=>document.fonts.ready);
    await dialog.focus();
  };
  const check=m=>{
    assert.equal(m.buttons.length,3);
    assert.equal(m.buttons[0].label,'Anterior');
    assert.equal(m.buttons[1].label,'Pular');
    assert.match(m.buttons[2].label,/^(Próximo|Salvar e próximo)$/);
    assert.equal(m.font,'20px');
    assert.deepEqual(m.borders,['1px','1px']);
    assert.ok(m.buttons[0].rect[0]+m.buttons[0].rect[2]<m.buttons[1].rect[0]);
    assert.ok(m.buttons[1].rect[0]+m.buttons[1].rect[2]<=m.buttons[2].rect[0]);
    assert.equal(m.scroll,'auto');
    assert.match(m.hint,/Backspace/);
  };
  let baseline;
  for(const [scenario,type] of [['comprovante_pagamento',''],['liminar',''],['defesa',''],['protocolo',''],['acordos',''],['comprovante_pagamento','encerramento'],['comprovante_pagamento','motivo_derrota']]){
    await open(scenario,type);
    const m=await measure();
    check(m);
    if(!baseline)baseline=m;
    else for(const key of ['shell','body','footer'])assert.deepEqual(m[key],baseline[key],type||scenario+' '+key);
    assert.equal(m.background,baseline.background);
    console.log('PASS',type||scenario,JSON.stringify({shell:m.shell,body:m.body,footer:m.footer,font:m.font,buttons:m.buttons.map(x=>x.label)}));
    if(scenario==='comprovante_pagamento'&&!type){
      await page.keyboard.press('1');
      await dialog.locator('input[name="payment-status"]:checked').waitFor({state:'attached'});
      await page.keyboard.press('Enter');
      await dialog.locator('.qa-step:not([hidden]) input[name="paid-receipt"]').first().waitFor({state:'attached'});
      assert.deepEqual((await measure()).body,m.body);
      await page.keyboard.press('Backspace');
      await dialog.locator('.qa-step:not([hidden]) input[name="payment-status"]').first().waitFor({state:'attached'});
      console.log('PASS ACP atalhos 1, Enter, Backspace e geometria');
    }
    if(type==='encerramento'){
      await page.keyboard.press('2');
      await page.keyboard.press('Enter');
      await dialog.locator('.qa-step:not([hidden]) .closing-v8-multi').waitFor();
      await page.keyboard.press('1');
      assert.equal(await dialog.locator('.qa-step:not([hidden]) input[type="checkbox"]').first().isChecked(),true);
      await page.keyboard.press('5');
      assert.equal(await dialog.locator('.qa-step:not([hidden]) input[type="checkbox"]').last().isChecked(),true);
      assert.deepEqual((await measure()).shell,m.shell);
      console.log('PASS Encerramentos atalhos numéricos de múltipla seleção');
    }
  }
  await page.setViewportSize({width:390,height:844});
  await open('comprovante_pagamento');
  const mobile=await measure();
  assert.ok(mobile.shell[2]<=390);
  assert.ok(mobile.buttons[2].rect[0]+mobile.buttons[2].rect[2]<=390);
  assert.match(mobile.hint,/responde/);
  console.log('PASS responsivo 390px',JSON.stringify(mobile.shell));
} finally {await browser?.close();server.kill('SIGTERM');}
