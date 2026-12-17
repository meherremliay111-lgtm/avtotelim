import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const models=['BMW M5','Mercedes-Benz E-Class','Toyota Prius','Hyundai Elantra','Kia Rio','Lada 2107'];
const url=process.env.APP_URL || 'http://127.0.0.1:4173/';
await mkdir('validation-artifacts',{recursive:true});
const browser=await chromium.launch({
  headless:true,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'],
});
const idlePitches=[];
const failures=[];
const hash=b=>createHash('sha256').update(b).digest('hex');

async function probe(page) {
  await page.addInitScript(()=>{
    const stats={draws:0,oscillators:[],connections:new WeakMap(),analyser:null};
    window.__validation=stats;
    for(const method of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
      const proto=WebGL2RenderingContext.prototype;
      const original=proto[method];
      if(original) proto[method]=function(...args){stats.draws++;return original.apply(this,args);};
    }
    const createOscillator=AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator=function(...args){
      const osc=createOscillator.apply(this,args);
      stats.oscillators.push(osc);return osc;
    };
    const connect=AudioNode.prototype.connect;
    AudioNode.prototype.connect=function(dest,...rest){
      if(dest instanceof AudioNode) {
        const next=stats.connections.get(this)||[];
        next.push(dest);stats.connections.set(this,next);
      }
      return connect.call(this,dest,...rest);
    };
    stats.sample=()=>{
      const osc=stats.oscillators[0];
      if(!osc)return null;
      if(!stats.analyser){
        // oscillator > individual voice gain > shared lowpass > engine gain
        let node=osc;
        for(let i=0;i<3;i++) node=stats.connections.get(node)?.[0];
        if(!node||!(node instanceof GainNode))return null;
        const analyser=osc.context.createAnalyser();analyser.fftSize=2048;
        node.connect(analyser);stats.analyser=analyser;stats.engineGain=node;
      }
      const samples=new Float32Array(stats.analyser.fftSize);
      stats.analyser.getFloatTimeDomainData(samples);
      const rms=Math.sqrt(samples.reduce((sum,x)=>sum+x*x,0)/samples.length);
      return {rms,pitch:osc.frequency.value,context:osc.context.state,gain:stats.engineGain.gain.value,voices:stats.oscillators.slice(0,3).map(o=>o.type)};
    };
  });
}
const getSpeed=page=>page.locator('header').locator('span').filter({hasText:/^\d+$/}).first();
const speed=async page=>Number(await getSpeed(page).innerText());
const waitSpeed=(page,predicate)=>page.waitForFunction(p=>{const span=[...document.querySelectorAll('header span')].find(s=>s.className.includes('tabular-nums')&&/^\d+$/.test(s.textContent.trim()));const v=Number(span?.textContent);return p==='moving'?v>=4:v<=1;},predicate,{timeout:45000});
const audio=page=>page.evaluate(()=>window.__validation.sample());
const waitAudio=(page,min)=>page.waitForFunction(v=>{const s=window.__validation.sample();return s&&s.context==='running'&&s.rms>v;},min,{timeout:20000});
const waitQuiet=page=>page.waitForFunction(()=>{const s=window.__validation.sample();return s&&s.rms<0.001;},null,{timeout:15000});
try {
 for(const [index,model] of models.entries()){
  for(const mode of ['automatic','manual']){
    const label=model+' / '+mode;
    console.log('\nBEGIN '+label);
    const context=await browser.newContext({viewport:{width:1000,height:700},deviceScaleFactor:1});
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    try{
      await probe(page);
      await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
      await page.getByRole('button',{name:new RegExp(model)}).click({timeout:30000});
      await page.getByRole('button',{name:/Sərbəst Sürüş İstənilən/}).click();
      await page.getByRole('button',{name:mode==='manual'?/Mexaniki · 1/:/Avtomatik · P/}).click();
      await page.getByRole('button',{name:/Aşağı \(4 avtomobil/}).click();
      await page.getByRole('button',{name:/Sürüşə Başla/}).click();
      await page.getByRole('button',{name:'Çıxış',exact:true}).waitFor({timeout:45000});
      await page.waitForFunction(()=>window.__validation.draws>150,null,{timeout:60000});
      assert.equal(await page.getByRole('heading',{name:'3D simulyator açıla bilmədi'}).count(),0);
      assert.equal(await page.locator('canvas').count(),1);
      await page.getByRole('button',{name:/Kəmər \[B\]/}).click();
      await page.keyboard.press('b'); // unlock audio by keyboard, then restore seat belt
      await page.keyboard.press('b');
      await waitAudio(page,.001);
      const idle=await audio(page);assert.equal(idle.voices.length,3);
      if(mode==='automatic')idlePitches.push([model,idle.pitch]);
      await page.keyboard.down('w');
      try {
        await page.waitForFunction(base=>{const s=window.__validation.sample();return s&&s.pitch>base*1.4&&s.rms>0.001;},idle.pitch,{timeout:30000});
      } finally {await page.keyboard.up('w');}
      const rev=await audio(page);
      await page.getByRole('button',{name:'Səsi söndür'}).click();
      await waitQuiet(page);
      await page.getByRole('button',{name:'Səsi aç'}).click();
      await waitAudio(page,.001);

      const before=await page.locator('canvas').screenshot();
      await page.getByRole('button',{name:/Arxa \[C\]/}).click();
      await page.getByRole('button',{name:/Sürücü \[C\]/}).waitFor();
      const cabin=await page.locator('canvas').screenshot();
      assert.notEqual(hash(before),hash(cabin),'Cabin render unchanged');
      await page.getByRole('button',{name:/Sürücü \[C\]/}).click();
      await page.getByRole('button',{name:/Əl əyləci \[H\]/}).click();
      if(mode==='manual'){
        await page.getByRole('button',{name:'1',exact:true}).click();
        assert.equal(await page.getByRole('button',{name:'1',exact:true}).getAttribute('aria-pressed'),'false');
        await page.getByRole('button',{name:/MUFTA/}).click();
        await page.getByRole('button',{name:'1',exact:true}).click();
        await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='1'&&b.getAttribute('aria-pressed')==='true'),null,{timeout:10000});
        await page.getByRole('button',{name:/MUFTA/}).click();
      } else await page.getByRole('button',{name:'D',exact:true}).click();
      await page.keyboard.down('w');
      try{
        await waitSpeed(page,'moving');
        await page.keyboard.down('a');
        await page.waitForTimeout(450);
        await page.keyboard.up('a');
      }finally{await page.keyboard.up('w');await page.keyboard.up('a');}
      const moving=await speed(page);
      assert(moving>=1,'Speed did not increase');
      await page.keyboard.down('s');
      try{await waitSpeed(page,'stopped');}finally{await page.keyboard.up('s');}
      const stopped=await speed(page);
      assert(stopped<=1);
      if(mode==='manual'){
        // Stall may occur when stopping in gear; restart with clutch.
        await page.getByRole('button',{name:/MUFTA/}).click();
        await page.getByRole('button',{name:'N',exact:true}).click();
        await page.getByRole('button',{name:'R',exact:true}).click();
        const start=page.getByRole('button',{name:'Mühərrik Start / Stop (I)'});
        if((await start.getAttribute('class')).includes('border-red')) await start.click();
        await page.getByRole('button',{name:/MUFTA/}).click();
      }else await page.getByRole('button',{name:'R',exact:true}).click();
      await page.keyboard.down('w');
      try{await waitSpeed(page,'moving');}finally{await page.keyboard.up('w');}
      await page.keyboard.down('s');
      try{await waitSpeed(page,'stopped');}finally{await page.keyboard.up('s');}
      await page.screenshot({path:'validation-artifacts/'+index+'-'+mode+'.png'});
      const draws=await page.evaluate(()=>window.__validation.draws);
      assert(draws>150);
      assert.deepEqual(errors,[]);
      console.log(JSON.stringify({PASS:label,drawCalls:draws,idlePitchHz:idle.pitch,idleRms:idle.rms,revPitchHz:rev.pitch,revRms:rev.rms,speedKmh:moving,stoppedSpeedKmh:stopped,camera:'changed',reverse:true,mute:true}));
      await page.getByRole('button',{name:'Çıxış',exact:true}).click();
      await page.getByRole('button',{name:/360° önizləmə/}).waitFor();
    }catch(e){
      failures.push(label+': '+e.message);
      console.error('FAIL '+label+' '+e.stack);
      await page.screenshot({path:'validation-artifacts/'+index+'-'+mode+'-failure.png'}).catch(()=>{});
    }finally{await context.close();}
  }
 }
 console.log('Idle engine frequencies:',JSON.stringify(idlePitches));
 if(idlePitches.length===6)assert.equal(new Set(idlePitches.map(([_,hz])=>Math.round(hz))).size,6,'Expected distinct engine voices');
 if(failures.length)throw new Error(failures.join('\n'));
 console.log('ALL 12 3D driving/audio tests passed');
}finally{await browser.close();}
