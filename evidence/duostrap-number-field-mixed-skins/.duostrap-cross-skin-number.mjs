import {createProtoProgram} from './packages/compiler/src/frontend.ts';
import {produceComponentIR} from './packages/compiler/src/producer.ts';
import {planMultiPartSharing} from './packages/compiler/src/multi-part.ts';
import {emitWebComponents} from './packages/compiler/src/targets/web-components.ts';
import {build} from 'esbuild';
import {chromium} from './apps/www/node_modules/playwright-core/index.mjs';
import {mkdtemp,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';import assert from 'node:assert/strict';
const duo=process.cwd(),glass=process.env.GLASS_TREE,storeDir=await mkdtemp(path.resolve('packages/compiler/test/.duo-cross-number-'));
const parts=['root','input','label','increment','decrement'],shared=new Map(),owners=new Map(),reg=[];
for(const [abbr,skin,dir] of [['D','duostrap',duo],['G','liquid-glass',glass]]){
 const names=parts.map(part=>path.join(dir,'packages/prototypes',skin,'src/number-field',part+'.proto.ts'));
 const prog=createProtoProgram({rootNames:names,currentDirectory:dir,project:path.join(dir,'tsconfig.json')});
 for(const [i,part] of parts.entries()){
  const id=skin+'-number-field-'+part,name=abbr+'Number'+part[0].toUpperCase()+part.slice(1);
  const r=produceComponentIR(prog,{fileName:names[i],exportName:'default',publicName:name});
  assert.equal(r.status,'produced',JSON.stringify(r.diagnostics));assert.deepEqual(r.diagnostics,[]);
  const sites=new Map([...r.declarations].map(([k,v])=>[k,{fileName:path.relative(dir,v.fileName).split(path.sep).join('/'),name:v.name}]));
  const plan=await planMultiPartSharing([{component:r.component,declarations:sites}],'web-components',{pureFunctions:false,minUsers:1});
  for(const m of plan.modules){assert.equal(path.basename(m.fileName),m.fileName);
   if(shared.has(m.fileName))assert.equal(m.text,shared.get(m.fileName),'different declaration '+m.fileName);else {shared.set(m.fileName,m.text);await writeFile(path.join(storeDir,m.fileName),m.text);}
   if(!owners.has(m.fileName))owners.set(m.fileName,new Set());owners.get(m.fileName).add(abbr);
  }
  const out=emitWebComponents(r.component,{componentName:name,styleTokens:'attribute',...plan.parts[0]});
  await writeFile(path.join(storeDir,id+'.ts'),out);reg.push("import {"+name+"} from './"+id+"';customElements.define('wc-"+id+"',"+name+");");
 }
}
const bundle=await build({stdin:{contents:reg.join('\n'),resolveDir:storeDir},bundle:true,write:false,format:'iife',platform:'browser',tsconfig:path.join(duo,'tsconfig.json')});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,chromiumSandbox:true,args:['--disable-dev-shm-usage','--disable-background-networking']});try{
 const page=await browser.newPage({serviceWorkers:'block'}),errors=[],unknown=[];page.setDefaultTimeout(4500);page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>{unknown.push(r.request().url());return r.abort();});await page.setContent('<main></main>');await page.addScriptTag({content:bundle.outputFiles[0].text});
 const matrix=[['duostrap','duostrap'],['liquid-glass','liquid-glass'],['duostrap','liquid-glass'],['liquid-glass','duostrap']];
 await page.evaluate(matrix=>{for(const [i,[outer,child]] of matrix.entries()){
  const el=(family,part)=>document.createElement('wc-'+family+'-number-field-'+part);
  const root=el(outer,'root'),lab=el(child,'label'),inp=el(child,'input'),inc=el(child,'increment'),dec=el(child,'decrement');root.dataset.test='m'+i;
  root.setProps({defaultValue:i+2,min:0,max:9,step:1});lab.textContent='Quantity '+i;inc.textContent='Increase';dec.textContent='Decrease';
  root.append(lab,dec,inp,inc);document.querySelector('main').append(root);
 }},matrix);
 const check=async(i,n)=>{await page.waitForFunction(([i,n])=>{const r=document.querySelector('[data-test=m'+i+']');return r?.getValue?.()===n&&r.querySelector('input:not([type=hidden])')?.value===String(n)},[i,n],{timeout:5000});};
 const observations=[];
 for(const [i,[outer,inner]] of matrix.entries()){
  const host=page.locator('[data-test=m'+i+']'),input=host.locator('input:not([type=hidden])'),inc=host.locator('wc-'+inner+'-number-field-increment'),dec=host.locator('wc-'+inner+'-number-field-decrement');
  try {await check(i,i+2);const raw=await input.elementHandle();const labelled=await input.evaluate(n=>{const id=n.getAttribute('aria-labelledby');return id?.split(' ').map(a=>document.getElementById(a)?.textContent?.trim()).filter(Boolean).join(' ')??'';});assert.equal(labelled,'Quantity '+i,outer+'/'+inner+' accessible name');
  await inc.click();await check(i,i+3);await dec.click();await check(i,i+2);await input.press('ArrowUp');await check(i,i+3);
  await input.fill('8');await input.press('Enter');await check(i,8);await inc.click();await check(i,9);await input.press('ArrowUp');await check(i,9);
  assert.ok(await raw.evaluate((n,id)=>n===document.querySelector('[data-test='+id+'] input:not([type=hidden])'),'m'+i));observations.push({outer,inner,name:labelled,initial:i+2,final:9,inputIdentity:true});
  for(let j=i+1;j<matrix.length;j++)await check(j,j+2);
  }catch(e){console.log(outer,inner,e.message.split('\n').slice(0,4).join(' '));observations.push({outer,inner,failed:e.message,root:await host.evaluate(n=>n.getValue?.()),input:await input.count()?await input.inputValue():null});}
 }
 console.log(JSON.stringify({observations,sharedByBoth:[...owners].filter(([,s])=>s.size===2).map(([f])=>f),errors,unknown},null,2));
 assert.equal(observations.filter(x=>!x.failed).length,4);assert.deepEqual(errors,[]);assert.deepEqual(unknown,[]);
}finally{await browser.close()}
