import path from 'node:path';
import { createProtoProgram } from '../src/frontend.ts'; import { produceComponentIR } from '../src/producer.ts';
import * as T from './fixtures/input-consumer.mjs'; import { emitFlutter } from '../src/targets/flutter.ts'; import { emitGpui } from '../src/targets/gpui.ts';
const root = path.resolve(import.meta.dirname, '../../..'); 
for (const a of process.argv.slice(2)) { const f=path.join(root,'packages/prototypes/'+a+'.proto.ts');
const p=createProtoProgram({rootNames:[f],project:path.join(root,'tsconfig.json')}); let r; try { r=produceComponentIR(p,{fileName:f,publicName:'Part'}); } catch(e){ console.log(a,'PRODUCE',(e.diagnostics??[e]).map(d=>d.message+' @'+JSON.stringify(d.source??d.location??'').slice(0,120)).join('\n')); continue;}
if(r.status!=='produced'){console.log(a,r.status,JSON.stringify(r.diagnostics?.map(d=>[d.code,d.message,d.line??d.start??d.source])).slice(0,900));continue;}
for (const [n,e] of Object.entries({...T.emitters,flutter:emitFlutter,gpui:emitGpui})) { const w=[]; try { const c=e(r.component,{onWarning(m){w.push(m.message??m)}}); console.log(a,n,'ok',(typeof c==='string'?c:JSON.stringify(c)).length,w.join('; ').slice(0,300)); } catch(x){ console.log(a,n,'FAIL',(x.diagnostics??[x]).map(d=>d.message).join(' | ').slice(0,500)); } } }
