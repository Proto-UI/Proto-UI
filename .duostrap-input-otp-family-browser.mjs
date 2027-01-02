import assert from 'node:assert/strict';import path from 'node:path';
import {mkdtemp,writeFile,readFile} from 'node:fs/promises';
import {createProtoProgram,analyzeProtoProgram} from './packages/compiler/src/frontend.ts';
import {produceComponentIR} from './packages/compiler/src/producer.ts';
import {planMultiPartSharing} from './packages/compiler/src/multi-part.ts';
import {emitWebComponents} from './packages/compiler/src/targets/web-components.ts';
import {build} from 'esbuild';

const {chromium}=await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
import {renderProtoStyleTokenCss} from './packages/cli/src/services/proto-style-css.ts';
import {collectProtoStyleTokensFromFiles} from './packages/cli/src/services/prototype-style-tokens.ts';
import {DRAFT_FAMILY_STYLE_TOKENS} from './packages/cli/src/generated/draft-family-style-tokens.ts';
import {renderThemeCss} from './packages/prototypes/duostrap/src/theme.ts';
const map={Field:'duostrap/src/field/root',Label:'duostrap/src/field/label',ErrorPart:'duostrap/src/field/error',Code:'duostrap/src/input-otp/root',BaseCode:'base/src/input-otp/root',Slot:'duostrap/src/input-otp/slot',Input:'duostrap/src/input-otp/input',Control:'duostrap/src/input-otp/control'};
const names=Object.keys(map);const files=names.map(n=>path.resolve('packages/prototypes',map[n]+'.proto.ts'));
const prog=createProtoProgram({rootNames:files,project:path.resolve('tsconfig.json')});const ds=analyzeProtoProgram(prog).diagnostics;assert.equal(ds.length,0,JSON.stringify(ds.slice(0,4)));
const src=names.map((name,i)=>{const r=produceComponentIR(prog,{fileName:files[i],publicName:name});assert.equal(r.status,'produced',JSON.stringify(r.diagnostics));assert.deepEqual(r.diagnostics,[]);return r});
const share=await planMultiPartSharing(src,'web-components',{pureFunctions:false});const dir=await mkdtemp(path.resolve('packages/compiler/test/.duo-input-otp-'));for(const m of share.modules)await writeFile(path.join(dir,m.fileName),m.text);
const reg=[];for(const [i,p]of names.entries()){await writeFile(path.join(dir,p+'.ts'),emitWebComponents(src[i].component,{...share.parts[i],styleTokens:'attribute'}));reg.push("import {"+p+"} from './"+p+".ts';customElements.define('duo-proof-"+p.toLowerCase()+"',"+p+");")}
const bundle=await build({stdin:{contents:reg.join('\n'),resolveDir:dir},bundle:true,write:false,format:'iife',platform:'browser',tsconfig:path.resolve('tsconfig.json')});
const css=renderThemeCss()+renderProtoStyleTokenCss([...new Set([...DRAFT_FAMILY_STYLE_TOKENS.duostrap,...await collectProtoStyleTokensFromFiles(files)])]);
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,chromiumSandbox:true,args:['--disable-dev-shm-usage']});
try{const page=await browser.newPage({viewport:{width:660,height:300}});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());



await page.setContent('<main style="margin:32px;max-width:440px"><h1>Duostrap code editor</h1></main>');await page.addStyleTag({content:css});await page.addScriptTag({content:bundle.outputFiles[0].text});
await page.evaluate(()=>{const el=p=>document.createElement('duo-proof-'+p),field=el('field'),label=el('label'),error=el('errorpart'),root=el('code'),control=el('control');root.setProps({defaultValue:'02',length:4});field.setProps({invalid:false});label.textContent='Verification code';root.append(control);for(let i=0;i<4;i++){const slot=el('slot');slot.setProps({index:i});root.append(slot);}field.append(label,root,error);document.querySelector('main').append(field);window.otpSignals=[];root.addEventListener('valueChange',e=>window.otpSignals.push(e.detail));});
const input=page.locator('input'),field=page.locator('duo-proof-field'),root=page.locator('duo-proof-code'),slots=page.locator('duo-proof-slot');await input.waitFor({timeout:5500});const first=await input.elementHandle();assert.equal(await input.inputValue(),'02');await page.getByText('Verification code',{exact:true}).click();assert.ok(await input.evaluate(n=>n===document.activeElement));await input.fill('0072');await page.waitForFunction(()=>[...document.querySelectorAll('duo-proof-slot')].map(n=>n.textContent).join('')==='0072',{}, {timeout:5000});assert.equal(await input.inputValue(),'0072');const recorded=await page.evaluate(()=>window.otpSignals.at(-1));assert.equal(recorded.value,'0072');assert.equal(typeof recorded.value,'string');await field.evaluate(n=>n.setProps({invalid:true,errors:['Enter a valid code.']}));await page.waitForFunction(()=>document.querySelector('input').getAttribute('aria-invalid')==='true',{}, {timeout:4000});await page.waitForFunction(()=>getComputedStyle(document.querySelector('input')).borderTopColor==='rgb(149, 59, 57)',{}, {timeout:1500});assert.ok(await input.evaluate(n=>document.getElementById(n.getAttribute('aria-errormessage'))?.isConnected));let paint=await input.evaluate(n=>{const s=getComputedStyle(n);return [s.color,s.borderTopColor];});assert.deepEqual(paint,['rgb(149, 59, 57)','rgb(149, 59, 57)']);await field.evaluate(n=>n.setProps({readOnly:true}));await page.waitForFunction(()=>document.querySelector('input').readOnly,{}, {timeout:4000});await input.press('Backspace');assert.equal(await input.inputValue(),'0072');await field.evaluate(n=>n.setProps({disabled:true}));await page.waitForFunction(()=>document.querySelector('input').disabled,{}, {timeout:4000});await field.evaluate(n=>n.setProps({invalid:false}));await page.waitForFunction(()=>!document.querySelector('input').disabled && document.querySelector('input').getAttribute('aria-invalid')!=='true',{}, {timeout:4000});assert.ok(await first.evaluate(n=>n===document.querySelector('input')));assert.deepEqual(await slots.allTextContents(),['0','0','7','2']);assert.deepEqual(errors,[]);await page.locator('main').screenshot({path:process.env.OTP_SCREENSHOT || '/tmp/duostrap-input-otp-family.png'});console.log('actual typed 0072 retained both leading zeroes, emitted string + four slots; label focused same editor, Field invalid ink/association/read-only/disabled/restore. Errors: 0');

// Plain Input reads the existing Field but is not a second Form reporter. A Base root has no Duostrap presentation provider.
for(const codeName of ['basecode','code']){
 await page.evaluate(codeName=>{const main=document.querySelector('main');main.replaceChildren();const el=p=>document.createElement('duo-proof-'+p),f=el('field'),r=el(codeName),editor=el('input');r.setProps({defaultValue:'07',length:2});f.setProps({invalid:false});r.append(editor);for(let n=0;n<2;n++){const slot=el('slot');slot.setProps({index:n});r.append(slot);}f.append(r);main.append(f);},codeName);
 const plain=page.locator('input'),first=await plain.elementHandle();await plain.waitFor({timeout:3500});assert.equal(await plain.inputValue(),'07');
 const chars=page.locator('duo-proof-slot');assert.deepEqual(await chars.allTextContents(),['0','7']);await page.locator('duo-proof-field').evaluate(n=>n.setProps({invalid:true}));
 async function ink(yes){await page.waitForFunction(yes=>{const surfaces=[document.querySelector('input'),...document.querySelectorAll('duo-proof-slot > div')].filter(Boolean);return surfaces.length===3 && surfaces.every(n=>(getComputedStyle(n).color==='rgb(149, 59, 57)')===yes)},yes,{timeout:3500});}
 await ink(true);await page.locator('duo-proof-field').evaluate(n=>n.setProps({invalid:false}));await ink(false);
 if(codeName==='code'){await page.locator('duo-proof-code').evaluate(n=>n.setProps({invalid:true,length:2,defaultValue:'07'}));await ink(true);await page.locator('duo-proof-code').evaluate(n=>n.setProps({invalid:false,length:2,defaultValue:'07'}));await ink(false);}
 await chars.nth(1).evaluate(n=>n.setProps({index:1,invalid:true}));await page.waitForFunction(()=>getComputedStyle(document.querySelectorAll('duo-proof-slot > div')[1]).color==='rgb(149, 59, 57)',undefined,{timeout:3000});
 assert.notEqual(await chars.nth(0).locator(':scope > div').evaluate(n=>getComputedStyle(n).color),'rgb(149, 59, 57)');assert.notEqual(await plain.evaluate(n=>getComputedStyle(n).color),'rgb(149, 59, 57)');
 await plain.fill('09');await page.waitForFunction(()=>document.querySelectorAll('duo-proof-slot')[1].textContent==='9',undefined,{timeout:3500});assert.ok(await first.evaluate(n=>n===document.querySelector('input')));
 await page.emulateMedia({reducedMotion:'reduce'});await page.emulateMedia({reducedMotion:'no-preference'});console.log(codeName+': 07 → 09, Field toggles plain editor and both slots; isolated slot override and original editor kept');}
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
