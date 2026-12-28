import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitGpui } from '../src/targets/gpui.ts';

function compile(phase, withParts) {
  const file = path.resolve(import.meta.dirname, '__gpui_after_frame.proto.ts');
  const source = `import {createAnatomyFamily, definePrototype} from '@proto.ui/core/authoring';
    ${withParts ? "const family = createAnatomyFamily('placement', {roles:{root:{},item:{}}}); const Item=definePrototype({name:'placed-item',rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}},setup(def){def.anatomy.claim(family,{role:'item'});return () => null;}});" : ''}
    export default definePrototype({name:'placement-probe',
      rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}},
      setup(def) {
        ${withParts ? "def.anatomy.claim(family,{role:'root'}); const count=def.state.define<number>('count',{initialize:()=>0});" : ''}
        const props=def.props.define({last:{type:'boolean',default:false}});
        const roving=def.view.focusRoving({navigation:'arrow',orientation:'horizontal'});
        const ready=def.action('ready', (run)=>{
          ${withParts ? "run.set(count,run.anatomy.order.partsOf(family,'item').length);" : ''}
          roving.focusLast();
        });
        ${phase === 'created' ? 'def.lifecycle.onCreated(ready);' : 'def.observe([props.last],ready);'}
        ${withParts ? "return view => [view.child(Item,{key:'item',props:{}})];" : 'return () => null;'}
      }});`;
  const program = createProtoProgram({ rootNames: [file], sourceOverrides: { [file]: source } });
  const result = produceComponentIR(program, { fileName: file, publicName: 'PlacementProbe' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return emitGpui(result.component);
}

for (const phase of ['created', 'observer']) {
  test(`GPUI ${phase} roving lookup waits for its frame without requiring nonexistent Anatomy roles`, () => {
    const output = compile(phase, false);
    const start = output.indexOf('fn __pui_placed(');
    assert.ok(start >= 0, 'the scheduled entry must retain its after-frame dispatcher');
    const end = output.indexOf('\n    fn ', start + 1);
    const body = output.slice(start, end < 0 ? undefined : end);
    assert.match(body, /after_frame\.take\(/, 'the frame must drain scheduled actions');
    assert.doesNotMatch(body, /\.placed\(window\)/, 'no Anatomy role can block a role-free entry');
    assert.match(output, /after_frame\.drawn\(/, 'deferral still follows a drawn frame');
  });
  test(`GPUI ${phase} lookup with a real Anatomy role retains placement retries before dispatch`, () => {
    const output = compile(phase, true);
    const start = output.indexOf('fn __pui_placed(');
    assert.ok(start >= 0);
    const end = output.indexOf('\n    fn ', start + 1);
    const body = output.slice(start, end < 0 ? undefined : end);
    assert.match(body, /\.placed\(window\)/);
    assert.match(body, /cx\.notify\(\);\s*return;/, 'an unplaced role must request another frame');
    assert.ok(
      body.indexOf('.placed(window)') < body.indexOf('after_frame.take('),
      'placement must be checked before consuming the queue'
    );
  });
}

test('read-only batch capture renders every target identically to independent program replay', async () => {
  const { MANIFEST } = await import('./golden/manifest.mjs');
  const { renderAll, renderProgram } = await import('./golden/harness.mjs');
  const entries = ['Bar', 'Opening'].map((name) => {
    const entry = MANIFEST.find(
      (item) =>
        item.entry === 'packages/compiler/test/__flutter_roving_probe.proto.ts' &&
        item.exportName === name
    );
    assert.ok(entry, `missing real roving ${name} regression program`);
    return entry;
  });
  const together = await renderAll(entries);
  assert.equal(together.size, entries.length);
  for (const entry of entries) {
    const independent = await renderProgram(entry);
    assert.ok(independent.size >= 7, 'IR and all six target outcomes must be retained');
    assert.deepEqual(together.get(entry.id), independent);
  }
});
