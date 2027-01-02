import os,sys,subprocess,time,re,signal
from pathlib import Path
root=Path.cwd();src=Path(os.environ['GLASS_TREE']);tmp=Path(os.environ['PUI_PROOF_DIR']);stashed={};expected={};proc=None
def put(f,t):
 p=root/f
 if p not in stashed:stashed[p]=p.read_bytes() if p.exists() else None
 expected[p]=t.encode();p.write_bytes(expected[p])
def change(f,a,b):
 t=(root/f).read_text();assert t.count(a)==1,(f,a[:100],t.count(a));put(f,t.replace(a,b))
try:
 for name in ['root.proto.ts','input.proto.ts','label.proto.ts','increment.proto.ts','decrement.proto.ts','step-visual.ts','../field/paint04.ts']:
  f=Path('packages/prototypes/liquid-glass/src/number-field')/name;put(f,(src/f).read_text())
 f='apps/www/scripts/compiled-components-manifest.mjs'
 change(f,"    ['duostrap'],\n    ['number-field/root', 'number-field/input', 'number-field/label']", "    ['duostrap','liquid-glass'],\n    ['number-field/root', 'number-field/input', 'number-field/label']")
 t=(root/f).read_text();a=t[t.index("['root', 'input', 'label', 'increment', 'decrement'].map("):];a=a[:a.index(');')];change(f,a,"['duostrap','liquid-glass'].flatMap(s => ['root','input','label','increment','decrement'].map(p=>s+'-number-field-'+p))\n")
 f='apps/www/src/generated/compiled/wc/previewer-registry.generated.ts'
 rows=[l for l in (src/f).read_text().splitlines() if re.match(r"^  'liquid-glass-number-field-(root|input|label|increment|decrement)':",l)]
 assert len(rows)==5;change(f,'export const deferredPreviewWc = {','export const deferredPreviewWc = {\n'+'\n'.join(rows))
 f='apps/www/src/components/PrototypePreviewer/wc-registry.ts'
 change(f,"id === 'duostrap-number-field-root' && scope.adapterFieldContext","(id === 'duostrap-number-field-root' || id === 'liquid-glass-number-field-root') && scope.adapterFieldContext")
 f='apps/www/src/content/docs/demo_components/number-field/shared.ts';marker='export function createNumberFieldHeroDemo(family: NumberFieldDemoFamily): DemoSpec {\n'
 change(f,marker,marker+"""  if (family === 'duostrap') {
    const examples = [['duostrap','liquid-glass','dg'],['liquid-glass','duostrap','gd'],['duostrap','liquid-glass','fallback']] as const;
    return { type:'demo', root:{kind:'box',children:examples.map(([outer,inner,id],index)=>{
      const p=makeField(inner,'Cross '+id,{defaultValue:10+index,min:0,max:40,step:1});
      const children=p.children?.map(c=>id==='fallback'&&typeof c==='object'&&c.kind==='proto'&&c.prototypeId.endsWith('-number-field-label')?{...c,prototypeId:'base-number-field-label'}:c);
      return {kind:'box',attrs:{'data-mix':id},children:[{...p,prototypeId:outer+'-number-field-root',children}]};
    })} };
  }
""")
 env=dict(os.environ,ASTRO_TELEMETRY_DISABLED='1',DO_NOT_TRACK='1',NO_COLOR='1',PROTO_UI_BROWSER_TEST='1')
 with (tmp/'cross-astro.log').open('w') as log:
  proc=subprocess.Popen(['node','./node_modules/astro/astro.js','dev','--host','127.0.0.1','--port',env['PREVIEW_PORT']],cwd=root/'apps/www',env=env,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
  for _ in range(85):
   if proc.poll() is not None:raise RuntimeError('server exited')
   if ('127.0.0.1:'+env['PREVIEW_PORT']+'/') in (tmp/'cross-astro.log').read_text(errors='replace'):break
   time.sleep(1)
  else:raise RuntimeError('server failed to start')
  sys.exit(subprocess.run(['node','.duostrap-cross-page.mjs'],cwd=root,env=env,timeout=240).returncode)
finally:
 if proc and proc.poll() is None:
  os.killpg(proc.pid,signal.SIGTERM)
  try:proc.wait(7)
  except subprocess.TimeoutExpired:os.killpg(proc.pid,signal.SIGKILL);proc.wait()
 for p,b in reversed(stashed.items()):
  if p.read_bytes()!=expected[p]:raise RuntimeError('concurrent edit; refusing restore: '+str(p))
  if b is None:p.unlink()
  else:p.write_bytes(b)
 print('Restored transient source overlays:',len(stashed),flush=True)
