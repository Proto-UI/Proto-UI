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
const map={Form:'duostrap/src/form/root',Field:'duostrap/src/form/field',Label:'duostrap/src/field/label',Description:'duostrap/src/field/description',ErrorPart:'duostrap/src/field/error',Control:'duostrap/src/field/control',Textarea:'duostrap/src/field/textarea'};
const names=Object.keys(map);const files=names.map(n=>path.resolve('packages/prototypes',map[n]+'.proto.ts'));
const prog=createProtoProgram({rootNames:files,project:path.resolve('tsconfig.json')});const ds=analyzeProtoProgram(prog).diagnostics;assert.equal(ds.length,0,JSON.stringify(ds.slice(0,4)));
const src=names.map((name,i)=>{const r=produceComponentIR(prog,{fileName:files[i],publicName:name});assert.equal(r.status,'produced',JSON.stringify(r.diagnostics));assert.deepEqual(r.diagnostics,[]);return r});
const share=await planMultiPartSharing(src,'web-components',{pureFunctions:false});const dir=await mkdtemp(path.resolve('packages/compiler/test/.duo-field-editors-'));for(const m of share.modules)await writeFile(path.join(dir,m.fileName),m.text);
const reg=[];for(const [i,p]of names.entries()){await writeFile(path.join(dir,p+'.ts'),emitWebComponents(src[i].component,{...share.parts[i],styleTokens:'attribute'}));reg.push("import {"+p+"} from './"+p+".ts';customElements.define('duo-proof-"+p.toLowerCase()+"',"+p+");")}
const bundle=await build({stdin:{contents:reg.join('\n'),resolveDir:dir},bundle:true,write:false,format:'iife',platform:'browser',tsconfig:path.resolve('tsconfig.json')});
const css=renderThemeCss()+renderProtoStyleTokenCss([...new Set([...DRAFT_FAMILY_STYLE_TOKENS.duostrap,...await collectProtoStyleTokensFromFiles(files)])]);
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,chromiumSandbox:true,args:['--disable-dev-shm-usage']});
try{const page=await browser.newPage({viewport:{width:660,height:300}});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.abort());




await page.setContent('<main style="margin:28px;width:460px"><h1>Contact details</h1></main>');await page.addStyleTag({content:css});await page.addScriptTag({content:bundle.outputFiles[0].text});
await page.evaluate(()=>{const el=n=>document.createElement('duo-proof-'+n),form=el('form');for(const [kind,key,title] of [['control','name','Name'],['textarea','notes','Notes']]){
const field=el('field'),label=el('label'),help=el('description'),editor=el(kind),error=el('errorpart');field.id='field-'+key;field.setProps({name:key});label.textContent=title;help.textContent=key==='name'?'Account holder':'One line per note';editor.setProps({defaultValue:key==='name'?'Ada':'first',rows:3});field.append(label,help,editor,error);form.append(field);}
window.submits=[];form.addEventListener('submit',e=>{if(e.detail?.values)window.submits.push(e.detail.values)});document.querySelector('main').append(form);});
const a=page.locator('input'),b=page.locator('textarea');await a.waitFor({timeout:5000});await b.waitFor();const oldA=await a.elementHandle(),oldB=await b.elementHandle();assert.equal(await a.inputValue(),'Ada');assert.equal(await b.inputValue(),'first');assert.equal(await page.locator('input,textarea').count(),2);
for(const [ed,title,desc] of [[a,'Name','Account holder'],[b,'Notes','One line per note']]){await page.getByText(title,{exact:true}).click();assert.ok(await ed.evaluate(n=>n===document.activeElement));assert.equal(await ed.evaluate(n=>document.getElementById(n.getAttribute('aria-labelledby'))?.textContent),title);assert.equal(await ed.evaluate(n=>document.getElementById(n.getAttribute('aria-describedby'))?.textContent),desc);}
await b.press('End');await b.press('Enter');await b.pressSequentially('second');assert.equal(await b.inputValue(),'first\nsecond');assert.deepEqual(await page.evaluate(()=>window.submits),[]);await a.fill('Lin');await a.press('Enter');await page.waitForFunction(()=>window.submits.length===1,undefined,{timeout:4000});assert.deepEqual(await page.evaluate(()=>window.submits[0]),{name:'Lin',notes:'first\nsecond'});
for(const [ed,key] of [[a,'name'],[b,'notes']]){const f=page.locator('#field-'+key);await f.evaluate((n,k)=>n.setProps({name:k,invalid:true,errors:['Needs review'],readOnly:true}),key);await page.waitForFunction(k=>{const n=document.querySelector('#field-'+k+' :is(input,textarea)');return n?.readOnly&&n.getAttribute('aria-invalid')==='true'&&getComputedStyle(n).borderTopColor==='rgb(149, 59, 57)'},key,{timeout:4000});assert.equal(await ed.evaluate(n=>document.getElementById(n.getAttribute('aria-errormessage'))?.textContent),'Needs review');await ed.press('Backspace');await f.evaluate((n,k)=>n.setProps({name:k,disabled:true}),key);await page.waitForFunction(k=>document.querySelector('#field-'+k+' :is(input,textarea)')?.disabled,key,{timeout:3000});await f.evaluate((n,k)=>n.setProps({name:k}),key);await page.waitForFunction(k=>{const n=document.querySelector('#field-'+k+' :is(input,textarea)');return n&&!n.disabled&&!n.readOnly&&!n.hasAttribute('aria-errormessage')},key,{timeout:3000});}
assert.equal(await a.inputValue(),'Lin');assert.equal(await b.inputValue(),'first\nsecond');assert.ok(await oldA.evaluate(n=>n===document.querySelector('input')));assert.ok(await oldB.evaluate(n=>n===document.querySelector('textarea')));assert.deepEqual(errors,[]);await page.waitForFunction(()=>['input','textarea'].every(tag=>{const s=getComputedStyle(document.querySelector(tag));return s.color==='rgb(85, 85, 85)'&&s.borderTopColor==='rgb(204, 204, 204)'}),undefined,{timeout:3500});await page.locator('main').screenshot({path:process.env.FIELD_SCREENSHOT || '/tmp/duostrap-field-editors.png'});console.log('two real painted editors; label and help IDs, single-line Enter submits once, multiline newline changes text, error/readonly/disabled/restore, same nodes and values; page errors 0');
}finally{await browser.close();}
