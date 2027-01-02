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
const map={Form:'duostrap/src/form/root',Field:'duostrap/src/form/field',Label:'duostrap/src/field/label',Description:'duostrap/src/field/description',ErrorPart:'duostrap/src/field/error',Switch:'duostrap/src/field/switch',Thumb:'duostrap/src/switch/thumb',Submit:'duostrap/src/form/submit',Reset:'duostrap/src/form/reset'};
const names=Object.keys(map);const files=names.map(n=>path.resolve('packages/prototypes',map[n]+'.proto.ts'));
const prog=createProtoProgram({rootNames:files,project:path.resolve('tsconfig.json')});const ds=analyzeProtoProgram(prog).diagnostics;assert.equal(ds.length,0,JSON.stringify(ds.slice(0,4)));
const src=names.map((name,i)=>{const r=produceComponentIR(prog,{fileName:files[i],publicName:name});assert.equal(r.status,'produced',JSON.stringify(r.diagnostics));assert.deepEqual(r.diagnostics,[]);return r});
const share=await planMultiPartSharing(src,'web-components',{pureFunctions:false});const dir=await mkdtemp(path.resolve('packages/compiler/test/.duo-field-thumb-'));for(const m of share.modules)await writeFile(path.join(dir,m.fileName),m.text);
const reg=[];for(const [i,p]of names.entries()){await writeFile(path.join(dir,p+'.ts'),emitWebComponents(src[i].component,{...share.parts[i],styleTokens:'attribute'}));reg.push("import {"+p+"} from './"+p+".ts';customElements.define('duo-proof-"+p.toLowerCase()+"',"+p+");")}
const bundle=await build({stdin:{contents:reg.join('\n'),resolveDir:dir},bundle:true,write:false,format:'iife',platform:'browser',tsconfig:path.resolve('tsconfig.json')});
const css=renderThemeCss()+renderProtoStyleTokenCss([...new Set([...DRAFT_FAMILY_STYLE_TOKENS.duostrap,...await collectProtoStyleTokensFromFiles(files)])]);
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,chromiumSandbox:true,args:['--disable-dev-shm-usage']});
try{const page=await browser.newPage({viewport:{width:660,height:300}});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());




await page.setContent('<main style="margin:30px;max-width:420px"><h1>Notification preferences</h1></main>');await page.addStyleTag({content:css});await page.addScriptTag({content:bundle.outputFiles[0].text});
await page.evaluate(()=>{const c=p=>document.createElement('duo-proof-'+p),f=c('form'),field=c('field'),s=c('switch'),t=c('thumb'),label=c('label'),help=c('description'),err=c('errorpart'),send=c('submit'),reset=c('reset');field.setProps({name:'notices'});label.textContent='Release notices';help.textContent='Notify me when a version ships.';send.textContent='Apply';reset.textContent='Reset';s.append(t);field.append(label,help,s,err);f.append(field,send,reset);window.changes=[];window.submits=[];s.addEventListener('checkedChange',e=>window.changes.push(e.detail.checked));f.addEventListener('submit',e=>{if(e.detail?.values)window.submits.push(e.detail.values)});document.querySelector('main').append(f);});
const s=page.getByRole('switch');await s.waitFor({timeout:6000});const physical=await s.elementHandle();
const state=async yes=>{await page.waitForFunction(v=>document.querySelector('[role=switch]')?.getAttribute('aria-checked')===String(v),yes,{timeout:4000});};
const field=page.locator('duo-proof-field');const prop=async p=>field.evaluate((n,v)=>n.setProps({name:'notices',...v}),p);
assert.equal(await s.evaluate(n=>document.getElementById(n.getAttribute('aria-labelledby'))?.textContent),'Release notices');assert.equal(await s.evaluate(n=>document.getElementById(n.getAttribute('aria-describedby'))?.textContent),'Notify me when a version ships.');
await state(false);const label=page.getByText('Release notices',{exact:true});await label.click();await state(true);
const thumb=page.locator('duo-proof-thumb'), thumbNode=await thumb.elementHandle();const travel=async pct=>{await page.waitForFunction(expected=>getComputedStyle(document.querySelector('duo-proof-thumb')).getPropertyValue('--pui-percentage').trim()===expected,String(pct),{timeout:3500});};await travel(100);
await page.getByRole('button',{name:'Apply'}).click();await page.waitForFunction(()=>window.submits.length===1,undefined,{timeout:3500});assert.deepEqual(await page.evaluate(()=>window.submits[0]),{notices:true});
await s.focus();await s.press('Space');await state(false);await travel(0);
await prop({invalid:true,errors:['Check your choice'],readOnly:true});await page.waitForFunction(()=>document.querySelector('[role=switch]')?.getAttribute('aria-readonly')==='true',undefined,{timeout:4000});assert.equal(await s.evaluate(n=>document.getElementById(n.getAttribute('aria-errormessage'))?.textContent),'Check your choice');await label.click();await state(false);
await prop({disabled:true});await page.waitForFunction(()=>document.querySelector('[role=switch]')?.getAttribute('aria-disabled')==='true',undefined,{timeout:3500});await label.click();await state(false);
await prop({});await page.waitForFunction(()=>document.querySelector('[role=switch]')?.getAttribute('aria-disabled')!=='true',undefined,{timeout:3500});await s.click();await state(true);await travel(100);
await page.locator('main').screenshot({path:'field-switch.png'});await page.getByRole('button',{name:'Reset'}).click();await state(false);await travel(0);assert.ok(await thumbNode.evaluate(n=>n===document.querySelector('duo-proof-thumb')));
assert.ok(await physical.evaluate(n=>n===document.querySelector('[role=switch]')));assert.deepEqual(await page.evaluate(()=>window.changes),[true,false,true]);assert.deepEqual(errors,[]);console.log('real release-notices label click and Space, boolean form submit, read-only/disabled reject changes, reset same physical node; zero errors');
}finally{await browser.close();}
