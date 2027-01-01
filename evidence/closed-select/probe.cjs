const path=require('node:path'), fs=require('node:fs'),{createRequire}=require('node:module');
const repo=process.cwd(), req=createRequire(repo+'/apps/www/package.json'), et=createRequire(repo+'/packages/compiler/package.json')('esbuild'),pw=req('playwright-core'),host=process.argv[2],roots=['root','trigger','value','content','surface','viewport','group','label','separator','item','item-text'];
(async()=>{
const browser=await pw.chromium.launch({executablePath:process.env.CHROME_PATH,args:['--no-sandbox']});
try{
const page=await browser.newPage();await page.route('**/*',r=>r.abort());page.on('console',m=>{const s=m.text();if(/GLASS|recursive|Maximum/i.test(s))console.log(host,m.type(),s.slice(0,310));});page.on('pageerror',e=>console.log(host,'ERROR',e.message.slice(0,400)));
await page.setContent('<div id="app"></div>');const vue3=host==='vue'; const code=(vue3?'import * as vx from "vue";':'import vx from "vue2-runtime";')+roots.map((k,i)=>'import c'+i+' from "./src/generated/compiled/'+host+'/liquid-glass-select-'+k+'.mjs";').join('\n')+'\nconst C=['+roots.map((_,i)=>'c'+i+'(vx)').join(',')+'];'+(vue3?`const render=()=>{const v=(i,p,kids)=>vx.h(C[i],p,kids?{default:()=>kids()}:{});return v(0,{value:'apple'},()=>[v(1,{accessibleLabel:'Produce selector'},()=>[v(2,{})]),v(3,{},()=>[v(4,{},()=>[v(5,{},()=>[v(6,{},()=>[v(7,{},()=>['Fruit']),v(8,{}),v(9,{value:'apple',textValue:'Apple'},()=>[v(10,{},()=>['Apple'])])])])])])]);};let app=vx.createApp({render});app.config.errorHandler=(e)=>console.error('GLASS_APP',String(e));app.mount('#app');`:`const render=function(h){const v=(i,p,kids)=>h(C[i],{props:p},kids?kids():[]);return v(0,{value:'apple'},()=>[v(1,{accessibleLabel:'Produce selector'},()=>[v(2,{})]),v(3,{},()=>[v(4,{},()=>[v(5,{},()=>[v(6,{},()=>[v(7,{},()=>['Fruit']),v(8,{}),v(9,{value:'apple',textValue:'Apple'},()=>[v(10,{},()=>['Apple'])])])])])])]);};vx.config.errorHandler=(e)=>console.error('GLASS_APP',String(e));new vx({render}).$mount('#app');`)+`console.log('GLASS_SYNC',document.querySelector('[role=combobox]')?.textContent);setTimeout(()=>console.log('GLASS_TIMER',document.querySelector('[role=combobox]')?.textContent),200);`;
const mode=process.argv[3]||'all';
const shaped=code.replaceAll(/return v\(0,\{value:'apple'\},\(\)=>\[v\(1,[^;]+?;\};/g,(old)=>{
 if(mode==='root') return "return v(0,{value:'apple'});};";
 if(mode==='panel') return "return v(0,{value:'apple'},()=>[v(3,{})]);};";
 if(mode==='control') return "return v(0,{value:'apple'},()=>[v(1,{accessibleLabel:'Produce selector'},()=>[v(2,{})])]);};";
 return old;
});
if(mode!=='all' && shaped===code) throw new Error('Did not minimize input');
const b=await et.build({stdin:{contents:shaped,resolveDir:repo+'/apps/www',loader:'js'},nodePaths:[repo+'/apps/www/node_modules',repo+'/node_modules'],platform:'browser',format:'iife',bundle:true,write:false,tsconfig:repo+'/tsconfig.json',define:{'process.env.NODE_ENV':'"development"','__VUE_OPTIONS_API__':'true','__VUE_PROD_DEVTOOLS__':'false','__VUE_PROD_HYDRATION_MISMATCH_DETAILS__':'false'}});
const deadline=setTimeout(()=>{console.log(host,'TIMEOUT: page main thread did not finish rendering');browser.close().finally(()=>process.exit(2));},7000);
try{await page.addScriptTag({content:b.outputFiles[0].text});await page.waitForTimeout(850);console.log(host,'Final',await page.evaluate(()=>[document.querySelector('[role=combobox]')?.textContent,document.querySelector('[role=combobox]')?.getAttribute('aria-expanded')]));}finally{clearTimeout(deadline)}
}finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
