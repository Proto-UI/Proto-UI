import assert from 'node:assert/strict';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync,writeFileSync } from 'node:fs';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { planMultiPartSharing } from '../src/multi-part.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
const repoRoot=path.resolve(import.meta.dirname,'../../..'), mode=process.argv[2],out=process.env.SELECT_EXPORT_PROOF;
assert(out&&['baseline','dual'].includes(mode));
const names=['Root','Trigger','Content','Item','Value'];
const files=names.map(n=>path.join(repoRoot,'packages/prototypes/duostrap/src/select',n.toLowerCase()+'.proto.ts'));
const program=createProtoProgram({rootNames:files,project:path.join(repoRoot,'tsconfig.json')});
const produce=(exportName='default')=>files.map((fileName,i)=>{const r=produceComponentIR(program,{fileName,publicName:'DuostrapSelect'+names[i],exportName:i===2?exportName:'default'});assert.equal(r.status,'produced',JSON.stringify(r.diagnostics));assert.deepEqual(r.diagnostics,[]);return r});
const hash=s=>createHash('sha256').update(s).digest('hex');
const emitters={react:emitReact,vue3:emitVue3,vue2:emitVue2,'web-components':emitWebComponents,flutter:emitFlutter,gpui:emitGpui};
async function contentFingerprints(inputs){const result={};for(const [target,emit] of Object.entries(emitters)){
 const plan=await planMultiPartSharing(inputs,target,{pureFunctions:false});
 const warnings=[],code=emit(inputs[2].component,{...plan.parts[2],onWarning:d=>warnings.push(d.message),...(target==='web-components'?{styleTokens:'attribute'}:{})});
 result[target]={code:hash(code),bytes:code.length,warnings:warnings.sort(),modules:plan.modules.map(m=>[m.specifier,hash(m.text)])};
 }return result}
const defaults=produce();
const content=defaults[2].component.capabilities.find(c=>c.kind==='presence');assert.ok(content);assert.notEqual(content.policies?.content,'retain');
const fingerprints=await contentFingerprints(defaults);
if(mode==='baseline'){writeFileSync(path.join(out,'baseline.json'),JSON.stringify(fingerprints,null,2)+'\n');console.log(JSON.stringify({mode,defaultTargets:Object.keys(fingerprints)}));}
else{
 const prior=JSON.parse(readFileSync(path.join(out,'baseline.json'),'utf8'));assert.deepEqual(fingerprints,prior,'six default Content outputs/diagnostics/shared modules must remain byte-identical');
 const web=produce('webRetainedSelectContent');
 assert.equal(web[2].component.capabilities.find(c=>c.kind==='presence').policies.content,'retain');
 const webResults={};
 for(const [target,emit] of Object.entries(emitters)){
  const plan=await planMultiPartSharing(web,target,{pureFunctions:false});
  if(target==='flutter'||target==='gpui'){assert.throws(()=>emit(web[2].component,{...plan.parts[2],onWarning(){}}),/presence policy content=retain/,target);webResults[target]={status:'explicit unsupported'};continue}
  const warnings=[],code=emit(web[2].component,{...plan.parts[2],onWarning:d=>warnings.push(d.message),...(target==='web-components'?{styleTokens:'attribute'}:{})});
  assert.equal(warnings.length,0,target);webResults[target]={status:'emitted',hash:hash(code),bytes:code.length,warnings};
  for(const idx of [0,1,3,4]){const base=emit(defaults[idx].component,{...plan.parts[idx]}),retained=emit(web[idx].component,{...plan.parts[idx]});assert.equal(hash(base),hash(retained),target+' non-Content output changed')}
 }
 const result={mode,defaultSameAcrossSix:true,fingerprints,webResults};
 writeFileSync(path.join(out,'dual.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
}

