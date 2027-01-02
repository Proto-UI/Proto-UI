import {readFile,writeFile,mkdtemp} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const {PUI_FAMILY_TREE:family,PUI_EDITOR_TREE:shared,PUI_PROOF_DIR:temp,CHROME_PATH:chrome}=process.env;
assert(family&&shared&&temp&&chrome);
const deps=createRequire(path.join(family,'apps/www/package.json'));
const {build}=deps('esbuild'),{chromium}=deps('playwright-core');
const compiler=path.join(shared,'packages/compiler'),exports=JSON.parse(await readFile(path.join(compiler,'package.json'))).exports;
const alias=Object.fromEntries(Object.entries(exports).filter(([id,f])=>id.startsWith('./support/')&&typeof f==='string').map(([id,f])=>['@proto.ui/compiler/'+id.slice(2),path.join(compiler,f)]));
const pack=await build({entryPoints:{editor:path.join(shared,'apps/www/src/components/PrototypePreviewer/checked-style-editor.ts')},alias:{'@proto.ui/compiler/browser':path.join(compiler,'src/browser.ts')},absWorkingDir:shared,outdir:path.join(temp,'in-memory'),write:false,bundle:true,format:'esm',platform:'browser',splitting:true,tsconfig:path.join(shared,'tsconfig.json')});
const files=new Map(pack.outputFiles.map(f=>['/'+path.basename(f.path),['text/javascript',Buffer.from(f.contents)]]));
const fixture=JSON.parse(await readFile(path.join(temp,'resizable-style-input.json'),'utf8'));
const twRoot=path.dirname(deps.resolve('tailwindcss/package.json'));
const {compile}=await import(pathToFileURL(path.join(twRoot,'dist/lib.mjs')));
const theme=await compile((await readFile(path.join(family,'apps/www/src/styles/tailwindcss.css'),'utf8')).replace("@import 'tailwindcss';",await readFile(path.join(twRoot,'index.css'),'utf8')));
const tokens=new Set(['font-mono']);
function collect(o){if(!o||typeof o!=='object')return;if(o.kind==='tokens') for(const t of o.values)tokens.add(t);for(const v of Object.values(o))collect(v)}
collect(fixture.batch);files.set('/reviewed/theme.css',['text/css',theme.build([...tokens])]);

// Only two explicitly reviewed, static IR variants are built into the harness. Never
// evaluate any returned compiler text in the page or load an arbitrary source module.
const outputs=Object.fromEntries(await Promise.all(['original','edited'].map(async variant=>[variant,JSON.parse(await readFile(path.join(temp,'resizable-'+variant+'.json'),'utf8'))])));
const {original,edited}=outputs;
assert.equal(original.target,'react');assert.equal(edited.target,'react');
assert.equal(original.parts.length,3);assert.equal(edited.parts.length,3);
assert.deepEqual(original.parts.slice(1),edited.parts.slice(1));assert.deepEqual(original.modules,edited.modules);
assert.equal(edited.parts[0].code.replaceAll('font-mono','font-sans'),original.parts[0].code);
const dir=await mkdtemp(path.join(temp,'reviewed-react-'));
for(const m of original.modules){assert.equal(path.basename(m.fileName),m.fileName);await writeFile(path.join(dir,m.fileName),m.text)}
await writeFile(path.join(dir,'Root-original.ts'),original.parts[0].code);
await writeFile(path.join(dir,'Root-edited.ts'),edited.parts[0].code);
await writeFile(path.join(dir,'Panel.ts'),original.parts[1].code);
await writeFile(path.join(dir,'Handle.ts'),original.parts[2].code);
const known=Object.fromEntries(Object.entries(outputs).map(([variant,o])=>[createHash('sha256').update(JSON.stringify(o)).digest('hex'),variant]));
const source=`
import React,{useState,useLayoutEffect,useCallback} from "react";
import {createRoot} from "react-dom/client";
import {DuostrapResizableRoot as Original} from "./Root-original";
import {DuostrapResizableRoot as Edited} from "./Root-edited";
import {DuostrapResizablePanel as Panel} from "./Panel";
import {DuostrapResizableHandle as Handle} from "./Handle";
const e=React.createElement;
window.ownerEvents=[];
function App(){
 const [variant,setVariant]=useState("original");
 const [sizes,setSizes]=useState([25,75]);
 useLayoutEffect(()=>{window.ownerSizes=[...sizes];window.mountedVariant=variant;window.commitReview=setVariant},[variant,sizes]);
 const onChange=useCallback(payload=>{window.ownerEvents.push([...payload.sizes]);setSizes([...payload.sizes])},[]);
 const Root=variant==="edited"?Edited:Original;
 return e(Root,{className:"fixture-root",sizes,onSizesChange:onChange},
   e(Panel,{index:0,className:"fixture-panel"},"Build log"),
   e(Handle,{index:0,withHandle:true}),
   e(Panel,{index:1,className:"fixture-panel"},"Preview 012345"));
}
createRoot(document.getElementById("fixture")).render(e(App));
`;
const reactModule=deps.resolve('react'),reactDomModule=deps.resolve('react-dom'),reactDomClient=deps.resolve('react-dom/client');
const bundle=await build({stdin:{contents:source,resolveDir:dir},alias,bundle:true,format:'iife',platform:'browser',write:false,tsconfig:path.join(family,'tsconfig.json'),define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'fixed-react-dependencies',setup(b){b.onResolve({filter:new RegExp('^(react|react-dom|react-dom/client)$')},args=>({path:args.path==='react'?reactModule:args.path==='react-dom'?reactDomModule:reactDomClient}))}}],nodePaths:[path.join(family,'apps/www/node_modules'),path.join(family,'node_modules')]});
files.set('/reviewed/react-host.js',['text/javascript',bundle.outputFiles[0].text]);
files.set('/',['text/html','<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/reviewed/theme.css"><style>body{margin:16px;font:14px system-ui;color:#222}label,button{margin-right:8px}output{font-size:12px;color:#555}#fixture{width:680px;height:80px;margin-top:16px;border:1px solid #bbb}</style><label>Font <select id="style"><option>font-sans</option><option>font-mono</option></select></label><button id="reset">Reset</button><output id="status"></output><main id="fixture"></main><script src="/reviewed/react-host.js"></script><script type="module">import {createCheckedStyleEditor} from "/editor.js";window.makeEditor=createCheckedStyleEditor</script>']);
const browser=await chromium.launch({executablePath:chrome,chromiumSandbox:true,args:['--disable-dev-shm-usage','--disable-background-networking']});
try{
 const host='http://127.0.0.1:41031',requests=[],blocked=[],errors=[],consoleErrors=[];
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:748,height:175}});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url()),k=u.pathname,f=files.get(k);if(u.origin!==host||!f){blocked.push(u.origin===host?k:u.origin);return r.abort()}requests.push(k);return r.fulfill({contentType:f[0],body:f[1]})});
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text())});
 await page.goto(host);await page.waitForFunction(()=>!!window.makeEditor&&!!window.commitReview);
 const early=[...requests];
 await page.evaluate(async({fixture,known})=>{
  const ed=window.makeEditor(fixture.batch.map(x=>({...x,declarations:new Map(x.declarations)})),'react',fixture.field);
  const publish=async fn=>{
   const res=await fn();if(res.kind!=='ready')return res.kind;
   const lease=ed.preparePreview(res.publication);if(!ed.canPublishPreview(lease))throw Error('stale selection');
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(res.publication.output)))),n=>n.toString(16).padStart(2,'0')).join('');
   const name=known[hash];if(!name)throw Error('no static reviewed output matches exact immutable result');
   if(!ed.canPublishPreview(lease))return 'stale';
   window.commitReview(name);window.lease=lease;document.querySelector('#status').value=name;return name;
  };
  window.editor=ed;window.publish=publish;
  document.querySelector('#style').onchange=e=>publish(()=>ed.apply(e.target.value));
  document.querySelector('#reset').onclick=()=>{document.querySelector('#style').value='font-sans';return publish(()=>ed.reset())};
  await publish(()=>ed.reset());
 },{fixture,known});
 const wait=(variant,value)=>page.waitForFunction(({variant,value})=>{const root=document.querySelector('.fixture-root'),handle=document.querySelector('[role=separator]');return window.mountedVariant===variant&&root&&window.ownerSizes?.[0]===value&&handle?.getAttribute('aria-valuenow')===String(value)&&getComputedStyle(root).fontFamily.includes(variant==='original'?'ui-sans-serif':'ui-monospace')},{variant,value},{timeout:15000});
 const snap=label=>page.evaluate(label=>{const root=document.querySelector('.fixture-root'),panel=document.querySelector('.fixture-panel'),handle=document.querySelector('[role=separator]');return {label,variant:window.mountedVariant,font:getComputedStyle(root).fontFamily.split(',')[0],child:getComputedStyle(panel).fontFamily.split(',')[0],value:handle.getAttribute('aria-valuenow'),sizes:[...window.ownerSizes],actualPanel:panel.style.getPropertyValue('--pui-size'),events:window.ownerEvents.length}},label);
 const move=async()=>{const h=page.getByRole('separator');await h.focus();await h.press('ArrowRight')};
 await wait('original',25);const observations=[await snap('original')];
 await move();await wait('original',26);observations.push(await snap('after keyboard'));
 await page.screenshot({path:path.join(temp,'react-original-26.png')});
 await page.evaluate(()=>{window.originalSeparator=document.querySelector('[role=separator]')});
 await page.selectOption('#style','font-mono');await wait('edited',26);observations.push(await snap('edited preserved'));
 const remounted=await page.evaluate(()=>window.originalSeparator!==document.querySelector('[role=separator]'));
 await move();await wait('edited',27);observations.push(await snap('edited keyboard'));
 const denied=await page.evaluate(async()=>{const node=document.querySelector('[role=separator]'),root=document.querySelector('.fixture-root'),last=window.editor.lastGood(),lease=window.lease,events=window.ownerEvents.length,focused=document.activeElement===node;const result=await window.publish(()=>window.editor.apply('unregistered-token'));return{status:result,sameSeparator:node===document.querySelector('[role=separator]'),sameRoot:root===document.querySelector('.fixture-root'),focusedNode:focused&&document.activeElement===node,unchangedEvents:events===window.ownerEvents.length,lastGood:window.editor.lastGood()===last,revokedLease:!window.editor.canPublishPreview(lease)}});
 observations.push(await snap('rejected'));await page.screenshot({path:path.join(temp,'react-rejected-27.png')});
 await page.click('#reset');await wait('original',27);observations.push(await snap('reset preserved'));
 await page.screenshot({path:path.join(temp,'react-reset-27.png')});
 assert.deepEqual(denied,{status:'rejected',sameSeparator:true,sameRoot:true,focusedNode:true,unchangedEvents:true,lastGood:true,revokedLease:true});
 const facts=observations.map(o=>[o.font,o.child,o.value,o.sizes[0],o.sizes[1],o.actualPanel,o.events]);
 assert.deepEqual(facts,[['ui-sans-serif','ui-sans-serif','25',25,75,'25',0],['ui-sans-serif','ui-sans-serif','26',26,74,'26',1],['ui-monospace','ui-monospace','26',26,74,'26',1],['ui-monospace','ui-monospace','27',27,73,'27',2],['ui-monospace','ui-monospace','27',27,73,'27',2],['ui-sans-serif','ui-sans-serif','27',27,73,'27',2]]);
 const events=await page.evaluate(()=>window.ownerEvents);assert.deepEqual(events,[[26,74],[27,73]]);
 const target=/^\/(react|gpui|vue2|vue3|web-components|flutter)-/;
 assert.ok(early.every(k=>!target.test(k)));
 const backend=requests.filter(k=>target.test(k));assert(backend.length>0&&backend.every(k=>k.startsWith('/react-')));
 assert.deepEqual(errors,[]);assert.deepEqual(consoleErrors,[]);assert.deepEqual(blocked,[]);
 const result={reactVersion:deps('react').version,observations,denied,remountedOnAcceptedVariant:remounted,events,backend,requests,errors,consoleErrors,external:blocked,known};await writeFile(path.join(temp,'react-live-session.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
}finally{await browser.close()}

