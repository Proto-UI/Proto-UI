import { readFile,writeFile,mkdtemp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const { PUI_FAMILY_TREE:family, PUI_SLOT_PROOF:temp, CHROME_PATH:chrome }=process.env;
assert(family&&temp&&chrome);
const compiler=path.join(temp,'packages/compiler'), slotSource=path.join(temp,'slot','checked-style-slot.ts');
const source=JSON.parse(await readFile(path.join(temp,'source-proof.json'),'utf8'));
assert.equal(source.verifiedCompilerFiles,249);
for(const [f,hash] of Object.entries(source.candidateSHA256)){
 assert.equal(createHash('sha256').update(await readFile(path.join(temp,'slot',f))).digest('hex'),hash);
}
const deps=createRequire(path.join(family,'apps/www/package.json'));
const {build}=deps('esbuild'),{chromium}=deps('playwright-core');
const exports=JSON.parse(await readFile(path.join(compiler,'package.json'))).exports;
const alias=Object.fromEntries(Object.entries(exports).map(([id,decl])=>{
 const f=typeof decl==='string'?decl:decl.default??decl.types;
 if(typeof f!=='string')return null;
 return [id==='.'?'@proto.ui/compiler':'@proto.ui/compiler/'+id.slice(2),path.join(compiler,f)];
}).filter(Boolean));
const nodePaths=[path.join(family,'node_modules'),path.join(family,'apps/www/node_modules')];
const fixedCompiler=await build({stdin:{contents:'export {prepareCheckedStyleSlot} from "./slot/checked-style-slot.ts";export {planMultiPartSharing} from "@proto.ui/compiler/multi-part";export {emitWebComponents} from "@proto.ui/compiler/targets/web-components";export {validateComponent} from "@proto.ui/compiler/targets/validate";',resolveDir:temp,loader:'ts'},alias,nodePaths,platform:'node',format:'esm',bundle:true,external:['typescript'],write:false,tsconfig:path.join(family,'tsconfig.json')});
const entry=path.join(temp,'checked-build-time.mjs');await writeFile(entry,fixedCompiler.outputFiles[0].text);
const {prepareCheckedStyleSlot,planMultiPartSharing,emitWebComponents,validateComponent}=await import(pathToFileURL(entry));
const fixture=JSON.parse(await readFile(path.join(temp,'resizable-style-input.json'),'utf8'));
const route=JSON.parse(await readFile(path.join(temp,'route-source-fixture.json'),'utf8'));
assert.equal(route.primaryProposal.demoId,'demo-duostrap-resizable-vertical');
const demo=route.demos[route.primaryProposal.demoId].routeTree;
assert.deepEqual(demo.props,{orientation:'vertical',defaultSizes:[25,75]});
assert.deepEqual(fixture.field,route.checkedStyle.field);
fixture.batch=fixture.batch.map(x=>({...x,declarations:x.declarations.map(([id,site])=>[id,{...site,fileName:path.relative(family,site.fileName).split(path.sep).join('/')}])}));
for(const x of fixture.batch)for(const [id,site] of x.declarations){assert.equal(site.fileName,'packages/prototypes/base/src/resizable/authoring.ts')}
const raw=fixture.batch.map(x=>({...x,declarations:new Map(x.declarations)}));
const baseline=structuredClone(raw);
const prepared=prepareCheckedStyleSlot(raw,fixture.field);
assert.deepEqual(raw,baseline);
assert.equal(prepared.length,3);
assert.deepEqual(prepared.slice(1),raw.slice(1));
assert.deepEqual(prepared[0].declarations,raw[0].declarations);
const original=raw[0].component, edited=prepared[0].component, field=fixture.field;
const {props:rawProps,behaviors:rawBehaviors,...rawRest}=original;
const {props:slotProps,behaviors:slotBehaviors,...slotRest}=edited;
assert.deepEqual(rawRest,slotRest);
assert.deepEqual(slotProps.slice(0,-1),rawProps);
const generatedProp=slotProps.at(-1);
assert.equal(generatedProp.id,'prop:puiCheckedStyleToken');
assert.equal(generatedProp.name,'puiCheckedStyleToken');
assert.deepEqual(generatedProp.options,['font-sans','font-mono']);
assert.deepEqual(generatedProp.default,{kind:'text',value:'font-sans'});
assert.deepEqual(slotBehaviors.filter(x=>x.binding.id!==field.behaviorId),rawBehaviors.filter(x=>x.binding.id!==field.behaviorId));
const rule=slotBehaviors.find(x=>x.binding.id===field.behaviorId);
assert.deepEqual(rule.dependencies,['prop:puiCheckedStyleToken']);
for(const p of prepared)validateComponent(p.component);
const plan=await planMultiPartSharing(prepared,'web-components',{pureFunctions:false,minUsers:1});
const result={parts:prepared.map((input,i)=>{const warnings=[];const code=emitWebComponents(input.component,{componentName:input.component.id,styleTokens:'attribute',...plan.parts[i],onWarning:(w)=>warnings.push(w)});return {code,warnings}}),modules:plan.modules};
assert.equal(result.parts.length,3);
assert.equal(result.modules.length,2);
assert.ok(result.parts[0].code.includes('puiCheckedStyleToken'));
assert.ok(!result.parts[1].code.includes('puiCheckedStyleToken'));
assert.ok(!result.parts[2].code.includes('puiCheckedStyleToken'));
assert.ok(result.parts.every(p=>p.warnings.length===0)); assert.ok(result.parts.every(p=>p.code.includes('data-pui-style')));
const irCheck={compilerMain:source.compilerMain,verifiedCompilerFiles:source.verifiedCompilerFiles,candidateSHA256:source.candidateSHA256,sourceBatchUnchanged:true,onlySelectedRootInputAndStyleBehaviorChanged:true,ruleGuardOrderAndOtherFieldsIdentical:true,untouchedSiblingsAndDeclarations:true,generatedProp:{name:generatedProp.name,options:generatedProp.options,default:generatedProp.default},parts:result.parts.map((p,i)=>({id:raw[i].component.id,bytes:p.code.length,warnings:p.warnings.length})),modules:result.modules.map(m=>m.fileName)};
await writeFile(path.join(temp,'slot-ir-check.json'),JSON.stringify(irCheck,null,2)+'\n');
console.log(JSON.stringify({buildTime:irCheck},null,2));
const dir=await mkdtemp(path.join(temp,'generated-once-'));
for(const m of result.modules){assert.equal(path.basename(m.fileName),m.fileName);await writeFile(path.join(dir,m.fileName),m.text)}
const registrations=[];
for(const [i,n] of ['Root','Panel','Handle'].entries()){
 const id='DuostrapResizable'+n,t='wc-duostrap-resizable-'+n.toLowerCase();
 await writeFile(path.join(dir,n+'.ts'),result.parts[i].code);
 registrations.push('import {'+id+'} from "./'+n+'"; customElements.define("'+t+'",'+id+');');
}
const mounted=await build({stdin:{contents:registrations.join('\n'),resolveDir:dir,loader:'ts'},alias,nodePaths,bundle:true,write:false,platform:'browser',format:'iife',tsconfig:path.join(family,'tsconfig.json')});
const pack=await build({entryPoints:{slot:slotSource},absWorkingDir:temp,alias,nodePaths,outdir:path.join(temp,'browser-bundle'),write:false,bundle:true,format:'esm',platform:'browser',splitting:true,tsconfig:path.join(family,'tsconfig.json')});
const files=new Map(pack.outputFiles.map(f=>['/'+path.basename(f.path),['text/javascript',Buffer.from(f.contents)]]));
files.set('/fixed-hosts.js',['text/javascript',mounted.outputFiles[0].text]);
const twRoot=path.dirname(deps.resolve('tailwindcss/package.json')),{compile}=await import(pathToFileURL(path.join(twRoot,'dist/lib.mjs')));
const theme=await compile((await readFile(path.join(family,'apps/www/src/styles/tailwindcss.css'),'utf8')).replace("@import 'tailwindcss';",await readFile(path.join(twRoot,'index.css'),'utf8')));
const tokens=new Set(['font-mono','p-4']);
function collect(o){if(!o||typeof o!=='object')return;if(o.kind==='tokens')for(const t of o.values)tokens.add(t);if(typeof o.className==='string')for(const t of o.className.split(/\s+/))if(t)tokens.add(t);for(const v of Object.values(o))collect(v)}
collect(fixture.batch);collect(demo);
files.set('/site-tailwind.css',['text/css',theme.build([...tokens])]);
const css=await readFile(path.join(family,'apps/www/src/styles/proto-ui-tokens.generated.css'),'utf8');
assert.ok(css.includes('[data-pui-style~="font-mono"]')&&css.includes('[data-pui-style~="font-sans"]'));
files.set('/site-proto-tokens.css',['text/css',css]);
files.set('/', ['text/html','<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/site-tailwind.css"><link rel="stylesheet" href="/site-proto-tokens.css"><main class="p-4" id="fixture" data-demo-id="demo-duostrap-resizable-vertical"></main><script src="/fixed-hosts.js"></script><script type="module">import { createCheckedStyleSlotPreview } from "/slot.js";window.createCheckedStyleSlotPreview=createCheckedStyleSlotPreview</script>']);
const browser=await chromium.launch({executablePath:chrome,chromiumSandbox:true,args:['--disable-dev-shm-usage','--disable-background-networking']});
try{
 const host='http://127.0.0.1:41037',requests=[],blocked=[],errors=[],consoleErrors=[];
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:740,height:350}});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url()),f=files.get(u.pathname);if(u.origin!==host||!f){blocked.push(u.origin===host?u.pathname:u.origin);return r.abort()}requests.push(u.pathname);return r.fulfill({contentType:f[0],body:f[1]})});
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text())});
 await page.goto(host);await page.waitForFunction(()=>!!window.createCheckedStyleSlotPreview);
 const early=[...requests];
 await page.evaluate(({demo,fixture})=>{
  const tagOf={'duostrap-resizable-root':'wc-duostrap-resizable-root','duostrap-resizable-panel':'wc-duostrap-resizable-panel','duostrap-resizable-handle':'wc-duostrap-resizable-handle'};
  function mount(node){
   if(typeof node==='string')return document.createTextNode(node);
   if(node.kind==='text')return document.createTextNode(node.text);
   if(node.kind!=='proto'&&node.kind!=='box')throw Error('Unexpected canonical demo node');
   const element=document.createElement(node.kind==='box'?node.tag??'div':tagOf[node.prototypeId]);
   if(node.className)element.className=node.className;
   if(node.kind==='proto'){if(typeof element.setProps!=='function')throw Error('No generated prop sink');element.setProps(node.props??{})}
   for(const child of node.children??[])element.append(mount(child));
   return element;
  }
  const root=mount(demo);document.querySelector('#fixture').append(root);window.fixtureRoot=root;window.fixtureWrites=[];
  const inputs=fixture.batch.map(x=>({...x,declarations:new Map(x.declarations)}));
  window.editor=window.createCheckedStyleSlotPreview(inputs,fixture.field,props=>{window.fixtureWrites.push({...props});root.puiCheckedStyleToken=props.puiCheckedStyleToken});
  window.foreign=window.createCheckedStyleSlotPreview(inputs,fixture.field,()=>{throw Error('Foreign sink was called')});
 },{demo,fixture});
 const wait=(value,mono=false)=>page.waitForFunction(({value,mono})=>{
  const r=document.querySelector('wc-duostrap-resizable-root'),h=document.querySelector('[role=separator]'),panel=document.querySelector('wc-duostrap-resizable-panel');
  return !!r&&h?.getAttribute('aria-valuenow')===String(value)&&getComputedStyle(r).fontFamily.startsWith(mono?'ui-monospace':'ui-sans-serif')&&getComputedStyle(panel).fontFamily.startsWith(mono?'ui-monospace':'ui-sans-serif');
 },{value,mono},{timeout:15000}).catch(async error=>{console.log(JSON.stringify({waitFailed:{value,mono},actual:await page.evaluate(()=>{const r=document.querySelector('wc-duostrap-resizable-root'),h=document.querySelector('[role=separator]'),p=[...document.querySelectorAll('wc-duostrap-resizable-panel')];return {root:!!r,orientation:r?.orientation,defaultSizes:r?.defaultSizes,value:h?.getAttribute('aria-valuenow'),handleOrientation:h?.getAttribute('aria-orientation'),font:r?getComputedStyle(r).fontFamily:null,panelFonts:p.map(x=>getComputedStyle(x).fontFamily),style:r?.getAttribute('data-pui-style'),focus:document.activeElement===h,writes:window.fixtureWrites}}),errors,consoleErrors,blocked}));throw error});
 await wait(25);
 const snap=label=>page.evaluate(label=>{
   const r=document.querySelector('wc-duostrap-resizable-root'),panels=[...r.querySelectorAll('wc-duostrap-resizable-panel')],h=r.querySelector('[role=separator]'),control=r.querySelector('wc-duostrap-resizable-handle');
   const rootTokens=(r.getAttribute('data-pui-style')??'').split(/\s+/).filter(Boolean);
   return {label,rootFont:getComputedStyle(r).fontFamily.split(',')[0],panelFonts:panels.map(p=>getComputedStyle(p).fontFamily.split(',')[0]),value:h.getAttribute('aria-valuenow'),orientation:h.getAttribute('aria-orientation'),authoredOrientation:r.orientation,authoredDefaultSizes:r.defaultSizes,actualPanels:panels.map(p=>p.style.getPropertyValue('--pui-size')),rootTokens,panelTokens:panels.map(p=>p.getAttribute('data-pui-style')),handleTokens:control.getAttribute('data-pui-style'),focused:document.activeElement===h,writes:window.fixtureWrites.length,labels:r.innerText.trim().split(/\s+/).filter(Boolean)}
 },label);
 const first=await page.evaluate(async()=>{
  const ed=window.editor,pub=await ed.reset();if(pub.kind!=='ready')throw Error('Initial receipt failed '+String(pub.error));window.first=pub.publication;window.firstLease=ed.preparePreview(pub.publication);if(!ed.publish(window.firstLease))throw Error('Initial publication failed');return {ready:pub.kind,frozen:Object.isFrozen(pub.publication.output),parts:pub.publication.output.parts.length,modules:pub.publication.output.modules.length};
 });
 assert.deepEqual(first,{ready:'ready',frozen:true,parts:3,modules:2});
 await wait(25);let observations=[await snap('initial')];const separator=page.getByRole('separator');
 await separator.focus();await separator.press('ArrowDown');await wait(26);
 await page.evaluate(()=>{const r=document.querySelector('wc-duostrap-resizable-root');window.identity={r,panels:[...r.querySelectorAll('wc-duostrap-resizable-panel')],h:r.querySelector('[role=separator]'),handle:r.querySelector('wc-duostrap-resizable-handle'),labelNodes:[...r.querySelectorAll('span')].filter(x=>['Header','Content'].includes(x.textContent))}});
 observations.push(await snap('keyboard before edit'));await page.screenshot({path:path.join(temp,'vertical-sans-26.png')});
 const editedReceipt=await page.evaluate(async()=>{
  const ed=window.editor,result=await ed.apply('font-mono');if(result.kind!=='ready')throw Error('Mono receipt failed '+String(result.error));
  const before=window.first.output,after=result.publication.output,lease=ed.preparePreview(result.publication);window.mono=result.publication;window.monoLease=lease;
  const frozen=Object.isFrozen(after)&&Object.isFrozen(after.parts)&&Object.isFrozen(after.parts[0]);
  const others=JSON.stringify(before.parts.slice(1))===JSON.stringify(after.parts.slice(1))&&JSON.stringify(before.modules)===JSON.stringify(after.modules);
  const rootOnly=after.parts[0].code.includes('font-mono')&&!after.parts[0].code.includes('font-sans')&&after.parts[0].code.replaceAll('font-mono','font-sans')===before.parts[0].code;
  const stale=ed.publish(window.firstLease)===false,forged=ed.publish({...lease})===false,foreign=window.foreign.publish(lease)===false;
  const rejectedResult=ed.preparePreview({...result.publication})===undefined;
  const applied=ed.publish(lease);
  return {frozen,others,rootOnly,stale,forged,foreign,rejectedResult,applied};
 });
 assert.deepEqual(editedReceipt,{frozen:true,others:true,rootOnly:true,stale:true,forged:true,foreign:true,rejectedResult:true,applied:true});
 await wait(26,true);observations.push(await snap('mono retained state'));
 const identity=()=>page.evaluate(()=>{const x=window.identity,r=document.querySelector('wc-duostrap-resizable-root'),p=[...r.querySelectorAll('wc-duostrap-resizable-panel')],h=r.querySelector('[role=separator]'),control=r.querySelector('wc-duostrap-resizable-handle'),labels=[...r.querySelectorAll('span')].filter(x=>['Header','Content'].includes(x.textContent));return {sameRoot:x.r===r,samePanels:x.panels.length===p.length&&x.panels.every((a,i)=>a===p[i]),sameSeparator:x.h===h,sameHandle:x.handle===control,sameLabels:labels.length===x.labelNodes.length&&x.labelNodes.every((a,i)=>a===labels[i]),focused:document.activeElement===h}});
 const acceptedIdentity=await identity();
 const exactIdentity={sameRoot:true,samePanels:true,sameSeparator:true,sameHandle:true,sameLabels:true,focused:true};
 assert.deepEqual(acceptedIdentity,exactIdentity);
 await separator.press('ArrowDown');await wait(27,true);observations.push(await snap('keyboard after edit'));
 const rejected=await page.evaluate(async()=>{
  const ed=window.editor,before=window.fixtureWrites.length,last=ed.lastGood(),lease=window.monoLease;
  const r=await ed.apply('unregistered-token');return {kind:r.kind,oldLeaseRejected:ed.publish(lease)===false,oldResultCannotGetNewLease:ed.preparePreview(last)===undefined,lastGoodRetained:ed.lastGood()===last,noWrites:window.fixtureWrites.length===before};
 });
 assert.deepEqual(rejected,{kind:'rejected',oldLeaseRejected:true,oldResultCannotGetNewLease:true,lastGoodRetained:true,noWrites:true});
 await wait(27,true);const rejectedIdentity=await identity();assert.deepEqual(rejectedIdentity,exactIdentity);observations.push(await snap('rejected retained'));await page.screenshot({path:path.join(temp,'vertical-mono-27.png')});
 const resetReceipt=await page.evaluate(async()=>{
  const ed=window.editor,prior=ed.apply('font-mono'),latest=ed.reset();const superseded=await prior,result=await latest;
  if(result.kind!=='ready')throw Error('Reset receipt failed '+String(result.error));
  const lease=ed.preparePreview(result.publication);window.resetLease=lease;
  const sameOutput=JSON.stringify(result.publication.output)===JSON.stringify(window.first.output);
  return {superseded:superseded.kind,ready:result.kind,sameOutput,applied:ed.publish(lease)};
 });
 assert.deepEqual(resetReceipt,{superseded:'superseded',ready:'ready',sameOutput:true,applied:true});await wait(27);
 const resetIdentity=await identity();assert.deepEqual(resetIdentity,exactIdentity);observations.push(await snap('reset retained'));await page.screenshot({path:path.join(temp,'vertical-reset-27.png')});
 const retirement=await page.evaluate(async()=>{const ed=window.editor,r=window.fixtureRoot,n=window.fixtureWrites.length;ed.dispose();window.foreign.dispose();r.remove();const after=await ed.apply('font-mono');return {oldLeaseRejected:ed.publish(window.resetLease)===false,applyAfterDispose:after.kind,retired:!r.isConnected,noWrites:n===window.fixtureWrites.length,writes:window.fixtureWrites}});
 assert.deepEqual(retirement,{oldLeaseRejected:true,applyAfterDispose:'superseded',retired:true,noWrites:true,writes:[{puiCheckedStyleToken:'font-sans'},{puiCheckedStyleToken:'font-mono'},{puiCheckedStyleToken:'font-sans'}]});
 await writeFile(path.join(temp,'vertical-observations-before-final-assertions.json'),JSON.stringify({observations,first,editedReceipt,acceptedIdentity,rejected,rejectedIdentity,resetReceipt,resetIdentity,retirement,requests,blocked,errors,consoleErrors},null,2)+'\n');
 const expected=[['ui-sans-serif','25','25','75',1],['ui-sans-serif','26','26','74',1],['ui-monospace','26','26','74',2],['ui-monospace','27','27','73',2],['ui-monospace','27','27','73',2],['ui-sans-serif','27','27','73',3]];
 assert.deepEqual(observations.map(o=>[o.rootFont,o.value,...o.actualPanels,o.writes]),expected);
 for(const o of observations){assert.deepEqual(o.panelFonts,[o.rootFont,o.rootFont]);assert.equal(o.orientation,'horizontal');assert.equal(o.authoredOrientation,'vertical');assert.deepEqual(o.authoredDefaultSizes,[25,75]);assert.deepEqual(o.labels,['Header','Content']);assert(o.rootTokens.includes(o.rootFont==='ui-sans-serif'?'font-sans':'font-mono'))}
 assert.deepEqual(observations[2].rootTokens.map(t=>t==='font-mono'?'font-sans':t),observations[1].rootTokens);
 assert.deepEqual(observations[2].panelTokens,observations[1].panelTokens);assert.equal(observations[2].handleTokens,observations[1].handleTokens);
 assert.deepEqual(observations[5].rootTokens,observations[1].rootTokens);
 const targetPrefix=/^\/(react|gpui|vue2|vue3|web-components|flutter)-/;const selected=requests.filter(p=>targetPrefix.test(p));assert(!early.some(p=>targetPrefix.test(p)));assert(selected.length>0&&selected.every(p=>p.startsWith('/web-components-')));
 assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);assert.deepEqual(consoleErrors,[]);
 const proof={mode:'fixed original website DemoSpec in isolated slot proof host, not production website renderer registration',buildTime:irCheck,observations,first,editedReceipt,acceptedIdentity,rejected,rejectedIdentity,resetReceipt,resetIdentity,retirement,selected,requests,blocked,errors,consoleErrors};await writeFile(path.join(temp,'vertical-slot-live.json'),JSON.stringify(proof,null,2)+'\n');console.log(JSON.stringify(proof,null,2));
}finally{await browser.close()}

