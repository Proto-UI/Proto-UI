import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const {PUI_FAMILY_TREE:home,PUI_PROOF_DIR:proof}=process.env;
assert(home&&proof,'Use the approved retained family checkout and scratch directory.');
const main='0c2eb60047d24f1e72106bfc0e1e98f402f80b63';
const pins={
  "apps/www/src/content/docs/en/ui-libraries/duostrap/resizable.mdx": "e5a83563c1183b887f2a283732acc39d6fc56047",
  "apps/www/src/content/docs/zh-cn/ui-libraries/duostrap/resizable.mdx": "b24e4524095c763010a50c38c0c452c3a7393e1a",
  "apps/www/src/content/docs/zh-cn/demo-duostrap-resizable.demo.ts": "58e3f6d893e4ddff6269e7289a166624dd560725",
  "apps/www/src/content/docs/zh-cn/resizable-demo.shared.ts": "cab56d4f162bf333f6b30decaf7a11ddacd7a2ad",
  "packages/prototypes/duostrap/src/resizable/root.proto.ts": "ce9b465c0b2e7812ca0789930f48a36cb9f541f7",
  "packages/prototypes/duostrap/src/resizable/panel.proto.ts": "93571f3078f97d29d47cab80f7791ddeea74d3d5",
  "packages/prototypes/duostrap/src/resizable/handle.proto.ts": "541fd1734cab0d889b93c827abb93b605e0d6258",
  "packages/compiler/src/frontend.ts": "b689859e22ddf930470043e5d3b3a7df26b46e63",
  "packages/compiler/src/producer.ts": "3ca32499db24bb94cd15f43d5ea93d87d62b1fa8",
  "packages/prototypes/base/src/resizable/root.proto.ts": "1b1b331d31f3ad33ac12d41d7ade2a742b43e3c0",
  "packages/prototypes/base/src/resizable/panel.proto.ts": "dfd95a48514d40f5f6d60e1bdaf46ec2278763d5",
  "packages/prototypes/base/src/resizable/handle.proto.ts": "75d70221275bad444627319c5899f394af1d169a",
  "apps/www/src/components/PrototypePreviewer/demo-registry.ts": "5e0f2947148bed8ec3cc779496edaa4dcdefa5da",
  "apps/www/src/content/docs/demo_components/resizable/demo-duostrap-resizable-vertical.demo.ts": "4835b5307efb677b680d62070885411becb4e2bb",
  "packages/prototypes/base/src/resizable/authoring.ts": "54c108ce71b05de0066234275708cad51766924a",
  "packages/prototypes/base/src/resizable/layout.ts": "a7473d226779f533406089a32317cc914f1ba563",
  "packages/prototypes/base/src/resizable/part.ts": "8d4a3b70229bc7d04aa272ca59bb5c8e4991bf67",
  "packages/prototypes/base/src/resizable/types.ts": "86a0d2bd42b009fbaa207c5eea4cd67c5acccfac",
  "packages/prototypes/base/src/resizable/index.ts": "c41f9db6b5555124817e90280b6cbf0fa86d7b44",
  "packages/prototypes/base/src/progress/range.ts": "678707871eff6cc50b1a4572f7e7ee3b607896c5",
  "packages/prototypes/duostrap/src/resizable/index.ts": "7967c393cdeb785631223fb1b0bb4327cb9f8cd7"
};
const blob=(bytes)=>createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');
for(const [file,want] of Object.entries(pins))assert.equal(blob(await readFile(path.join(home,file))),want,'source drift: '+file);
const demoPaths={
 'demo-duostrap-resizable':'apps/www/src/content/docs/zh-cn/demo-duostrap-resizable.demo.ts',
 'demo-duostrap-resizable-vertical':'apps/www/src/content/docs/demo_components/resizable/demo-duostrap-resizable-vertical.demo.ts'
};
const {buildDemoRegistry}=await import(pathToFileURL(path.join(home,'apps/www/src/components/PrototypePreviewer/demo-registry.ts')));
const {demoModules,demoSourcePaths}=buildDemoRegistry(Object.fromEntries(Object.values(demoPaths).map(source=>[source.replace('apps/www/src/content/','../../content/'),()=>import(pathToFileURL(path.join(home,source)))])));
assert.deepEqual(demoSourcePaths,demoPaths);
const routes=['en','zh-cn'].map(lang=>({route:'/'+lang+'/ui-libraries/duostrap/resizable/',source:'apps/www/src/content/docs/'+lang+'/ui-libraries/duostrap/resizable.mdx'}));
for(const route of routes){
 const code=await readFile(path.join(home,route.source),'utf8');
 const tags=code.split('<PrototypePreviewer').slice(1).map(t=>t.split('/>')[0]);
 for(const demoId of Object.keys(demoPaths)){
  const matches=tags.filter(t=>t.includes('demoId="'+demoId+'"'));
  assert.equal(matches.length,1,route.route+' '+demoId);
  assert.match(matches[0],/initialRuntime="wc"/);assert.ok(matches[0].includes("runtimes={['wc', 'react', 'vue', 'vue2']}"));
 }
}
function instances(node,childPath=[],result=[]){
 if(typeof node==='string')return result;
 if(node.kind==='proto')result.push({path:childPath,prototypeId:node.prototypeId,props:node.props??{},className:node.className??'',ref:node.ref??null});
 for(const [i,child] of (node.children??[]).entries())instances(child,[...childPath,i],result);
 return result;
}
function labels(node,res=[]){if(typeof node==='string')res.push(node);else if(node.kind==='text')res.push(node.text);else for(const child of node.children??[])labels(child,res);return res}
const demos={};
for(const [id,loader] of Object.entries(demoModules)){
 const demo=(await loader()).default;assert.equal(demo.type,'demo');
 const nodes=instances(demo.root);
 assert.equal(new Set(nodes.map(n=>n.prototypeId)).size,3);
 assert.ok(nodes.every(n=>/^duostrap-resizable-(root|panel|handle)$/.test(n.prototypeId)));
 demos[id]={source:demoSourcePaths[id],roots:nodes.filter(n=>n.prototypeId.endsWith('-root')),routeTree:demo.root,parts:nodes,labels:labels(demo.root)};
}
const vertical=demos['demo-duostrap-resizable-vertical'];
assert.deepEqual(vertical.roots.map(x=>x.props),[{orientation:'vertical',defaultSizes:[25,75]}]);
assert.equal(vertical.parts.length,4);assert.deepEqual(vertical.labels,['Header','Content']);
const hero=demos['demo-duostrap-resizable'];
assert.deepEqual(hero.roots.map(x=>x.props),[{defaultSizes:[50,50]},{defaultSizes:[25,75],orientation:'vertical'}]);
assert.equal(hero.parts.length,8);assert.deepEqual(hero.labels,['One','Two','Three']);
const tested=JSON.parse(await readFile(path.join(proof,'resizable-style-input.json'),'utf8'));
const batch=tested.batch,root=batch[0].component,field=tested.field;
assert.deepEqual(batch.map(x=>x.component.id),['DuostrapResizableRoot','DuostrapResizablePanel','DuostrapResizableHandle']);
assert.deepEqual(field,{componentId:'DuostrapResizableRoot',behaviorId:'rule_style:180',original:'font-sans',choices:['font-sans','font-mono']});
const cap=root.capabilities.filter(c=>c.kind==='style-rule'&&c.inputs.some(i=>i.name==='style'&&i.fn===field.behaviorId));
assert.equal(cap.length,1);
assert.deepEqual(cap[0].inputs,[{name:'when',fn:'rule_when:179',source:{file:'packages/prototypes/duostrap/src/resizable/root.proto.ts',start:266,end:427}},{name:'style',fn:'rule_style:180',source:{file:'packages/prototypes/duostrap/src/resizable/root.proto.ts',start:305,end:420}}]);
assert.equal(cap[0].source.file,'packages/prototypes/duostrap/src/resizable/root.proto.ts');
assert.deepEqual([cap[0].source.start,cap[0].source.end],[257,428]);
const rules=root.behaviors.filter(b=>b.binding.id===field.behaviorId);
assert.equal(rules.length,1);const rule=rules[0];
assert.equal(rule.phase,'pure');assert.equal(rule.binding.type,'tokens');
assert.equal(rule.dependencies.length,0);assert.equal(rule.params.length,0);
assert.equal(rule.body.length,1);assert.equal(rule.body[0].kind,'return');assert.equal(rule.body[0].value.kind,'lit');
const tokens=rule.body[0].value.value.values;
assert.deepEqual(tokens,['h-full','w-full','min-w-0','min-h-0','max-w-full','font-sans','text-foreground','text-[14px]','leading-[20px]']);
const parts=['root','panel','handle'].map((part,i)=>({prototypeId:'duostrap-resizable-'+part,componentId:batch[i].component.id,source:'packages/prototypes/duostrap/src/resizable/'+part+'.proto.ts',exportName:'default',tag:'wc-duostrap-resizable-'+part,declarationCount:batch[i].declarations.length}));
const manifest={status:'source fixture and expected mounted oracle only — not a production registration',sourceMain:main,sourceBlobs:pins,publishedRegistry:{manifestBlob:'7a070161df0ee72d13fa3dc9ce8ade4595dca12e',wcRegistryBlob:'ecd68a3555b7411381fea00165498fa3adc8bcfa',verifiedFromMainConnector:true},routes,demos,parts,checkedStyle:{target:'web-components',field,capabilityKind:cap[0].kind,capabilityInputs:cap[0].inputs,sourceSpan:cap[0].source,staticTokens:tokens,changingOnly:'font token'},primaryProposal:{demoId:'demo-duostrap-resizable-vertical',registrySelector:'[data-demo-id="demo-duostrap-resizable-vertical"]',mountedRoot:'wc-duostrap-resizable-root',mountedPanels:'wc-duostrap-resizable-panel',mountedHandle:'wc-duostrap-resizable-handle',expectedOrient:'horizontal',keyboard:'ArrowDown',initial:[25,75],beforeEdit:[26,74],afterEdit:[26,74],afterSecondKeyboard:[27,73],afterRejected:[27,73],afterReset:[27,73],expectedTokenChoices:['font-sans','font-mono','font-mono','font-sans'],expectedComputedFontFamily:['ui-sans-serif','ui-monospace','ui-monospace','ui-sans-serif'],identityRequirement:'retain exact mounted root, both panels, separator, focus after rejected edit; no valid choice remount; existing renderer must update through its public checked-style sink only',noIndependentFallback:'do not inject host CSS or execute generated text; public slot/receipt/renderer binding pending'}};
await writeFile(path.join(proof,'route-source-fixture.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify({sourceMain:main,verifiedBlobs:Object.keys(pins).length,demoPaths:demoSourcePaths,demos:Object.entries(demos).map(([id,d])=>({id,roots:d.roots.map(n=>n.props),parts:d.parts.length,labels:d.labels})),field,capabilityInputs:cap[0].inputs,sourceSpan:cap[0].source,tokens,parts},null,2));

