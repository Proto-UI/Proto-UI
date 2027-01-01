import path from 'node:path';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
const [compiler, sources] = process.argv.slice(2).map(s=>path.resolve(s));
const dir=path.resolve(process.env.PAIR_OUTPUT), req=createRequire(sources+'/packages/compiler/package.json');
const {build}=req('esbuild'), {chromium}=req('playwright-core');
const imp=s=>import(pathToFileURL(compiler+'/packages/compiler/src/'+s+'.ts'));
const authored=s=>import(pathToFileURL(sources+'/packages/compiler/src/'+s+'.ts'));
const {createProtoProgram}=await authored('frontend'), {produceComponentIR}=await authored('producer'), {planMultiPartSharing}=await imp('multi-part'),{emitTargetSync}=await imp('target-dispatch');
const stems=['root','content'], names=['GlassRoot','GlassContent'];
const files=stems.map(n=>sources+'/packages/prototypes/liquid-glass/src/select/'+n+'.proto.ts');
const program=createProtoProgram({rootNames:files,currentDirectory:sources});
const inputs=files.map((fileName,i)=>{const r=produceComponentIR(program,{fileName,exportName:'default',publicName:names[i]});assert.equal(r.status,'produced',JSON.stringify(r.diagnostics));return {component:r.component,declarations:r.declarations}});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--no-sandbox']});
try{
for(const target of ['vue3','vue2']){
 const dest=dir+'/'+target;await mkdir(dest,{recursive:true});
 const plan=await planMultiPartSharing(inputs,target,{minUsers:1,pureFunctions:false});
 for(const [i,input] of inputs.entries())await writeFile(dest+'/'+names[i]+'.ts',emitTargetSync(target,input.component,{...plan.parts[i],trustedHostTypes:false}));
 for(const m of plan.modules)await writeFile(dest+'/'+m.fileName,m.text);
 const dep=createRequire(sources+'/apps/www/package.json');
 const app=(target==='vue3'?'import * as Vue from "vue";':'import Vue from "vue";')+'import {GlassRoot} from "./GlassRoot.ts";import {GlassContent} from "./GlassContent.ts";'+
 'window.failures=[]; const err=e=>window.failures.push(String(e));'+
 (target==='vue3'?'const app=Vue.createApp({render(){return Vue.h(GlassRoot,{value:"apple"},{default:()=>[Vue.h(GlassContent)]})}});app.config.errorHandler=err;app.mount("#app");':'Vue.config.errorHandler=err;new Vue({render(h){return h(GlassRoot,{props:{value:"apple"}},[h(GlassContent)])}}).$mount("#app");')+
 'setTimeout(()=>{window.tick=true},200);';
 const bundle=await build({stdin:{contents:app,resolveDir:dest,loader:'ts'},bundle:true,write:false,format:'iife',alias:{vue:dep.resolve(target==='vue3'?'vue':'vue2-runtime')},plugins:[{name:'exact-compiler-support',setup(b){b.onResolve({filter:/^@proto[.]ui\/compiler\//},a=>({path:createRequire(compiler+'/packages/compiler/package.json').resolve(a.path)}))}}],nodePaths:[sources+'/node_modules'],define:{'process.env.NODE_ENV':'"development"','__VUE_OPTIONS_API__':'true','__VUE_PROD_DEVTOOLS__':'false','__VUE_PROD_HYDRATION_MISMATCH_DETAILS__':'false'}});
 const p=await browser.newPage(),errors=[];
 await p.route('**/*',r=>r.abort());p.on('pageerror',e=>errors.push(e.message));
 p.on('console',m=>{if(m.type()==='error'||/Maximum recursive|infinite update/i.test(m.text()))errors.push(m.text())});
 const alarm=setTimeout(()=>{console.error('WATCHDOG',target);browser.close().finally(()=>process.exit(2))},9000);
 try{await p.setContent('<div id="app"></div>');await p.addScriptTag({content:bundle.outputFiles[0].text});await p.waitForFunction(()=>window.tick===true,{},{timeout:6000});const handlers=await p.evaluate(()=>window.failures);assert.deepEqual(handlers,[]);assert.deepEqual(errors,[]);console.log(target, 'timer=settled; browserErrors=0; handlerErrors=0; 2 authored inputs;',plan.modules.length,'shared declarations')}
 finally{clearTimeout(alarm);await p.close()}
}
}finally{await browser.close()}
