import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent, TARGET_DESCRIPTIONS } from '../src/middle.ts';
import { rootSurfaceIsComponentElement } from '../src/root-surface.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { localModuleBlocker } from '../src/targets/typescript-admission.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const compiler = fileURLToPath(new URL('../', import.meta.url));
const entry = fileURLToPath(new URL('./ownership.proto.ts', import.meta.url));
function program(resolution, children = 'r.slot()') {
  const source = `import {asAccessible,definePrototype,tw} from '@proto.ui/core/authoring';
    export default definePrototype({name:'owner-matrix',rootSurface:{resolution:${JSON.stringify(resolution)},layout:{kind:'explicit',targets:{'web-components':'block'}}},setup(def){
      const props=def.props.define({open:{type:'boolean',default:true}});
      const scheme=def.meta.preference('preference.colorScheme');
      asAccessible().role('region');asAccessible().name('Inner owner');
      def.view.overlay({open:props.open,portal:false});
      def.view.presence({present:props.open,mode:'immediate'});
      def.view.material({source:{kind:'in-app-backdrop'}});
      def.rule({when:()=>true,style:tw('root-paint')});
      def.rule({when:r=>r.get(scheme)==='dark',style:tw('root-dark')});
      def.rule({when:()=>true,material:{intent:'adaptive-blur',tone:'light'}});
      return r=>${children};
    }});`;
  const result = produceComponentIR(
    createProtoProgram({ rootNames: [entry], sourceOverrides: { [entry]: source } }),
    { fileName: entry, publicName: 'Owner' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

test('physical boundary profile and overlay coexistence are independent of child shape and each other', () => {
  for (const resolution of [
    { kind: 'host' },
    { kind: 'materialized' },
    { kind: 'declared', tag: 'section' },
  ]) {
    for (const children of ['r.slot()', "r.el('button',{},['Template child'])", 'null']) {
      const ir = program(resolution, children),
        unit = analyzeComponent(ir, 'web-components'),
        info = unit.bodies.get(ir.id);
      assert.equal(
        rootSurfaceIsComponentElement(info.resolvedRootSurface, unit.description),
        resolution.kind === 'host'
      );
      assert.equal(
        info.resolvedRootSurface.shell,
        resolution.kind === 'host' ? 'same' : 'separate'
      );
      assert.equal(localModuleBlocker(unit), undefined);
      assert.equal(
        localModuleBlocker({
          ...unit,
          description: { ...unit.description, componentElement: undefined },
        }),
        undefined,
        'overlay companions are not a physical-boundary flag'
      );
      const overlay = unit.description.realizations.overlay;
      const restricted = {
        ...unit,
        description: {
          ...unit.description,
          realizations: {
            ...unit.description.realizations,
            overlay: { ...overlay, surfaceCompanions: [] },
          },
        },
      };
      assert.match(localModuleBlocker(restricted), /with .* on one root/);
      const code = emitWebComponents(ir);
      if (resolution.kind === 'host')
        assert.doesNotMatch(code, /setAttribute\("part", "surface"\)/);
      else {
        assert.equal((code.match(/setAttribute\("part", "surface"\)/g) ?? []).length, 1);
        assert.doesNotMatch(code, /#hostRoot/);
      }
    }
  }
  assert.equal(TARGET_DESCRIPTIONS.react.componentElement, undefined);
});

test('WC inner overlay capabilities attach to exactly the resolved surface', async (t) => {
  const outputs = {};
  for (const [name, resolution] of Object.entries({
    materialized: { kind: 'materialized' },
    declared: { kind: 'declared', tag: 'section' },
  })) {
    const code = emitWebComponents(program(resolution));
    typecheckNativeModule(code, 'web-components');
    outputs[name] = code;
  }
  const bundle = await build({
    stdin: {
      contents: `import {MaterialSurface} from '@proto.ui/compiler/support/material';import {OverlaySurface} from '@proto.ui/compiler/support/overlay';
      import {Owner as Materialized} from 'generated:materialized';import {Owner as Declared} from 'generated:declared';
      const material=[],overlay=[];
      for(const [Ctor,records] of [[MaterialSurface,material],[OverlaySurface,overlay]]){const attach=Ctor.prototype.attach;Ctor.prototype.attach=function(...args){records.push(args);return attach.apply(this,args);};}
      window.proof={constructors:{materialized:Materialized,declared:Declared},material,overlay};`,
      resolveDir: compiler,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    tsconfig: root + '/tsconfig.json',
    plugins: [
      {
        name: 'generated-owners',
        setup(b) {
          b.onResolve({ filter: /^generated:/ }, (a) => ({
            path: a.path.slice(10),
            namespace: 'generated',
          }));
          b.onLoad({ filter: /.*/, namespace: 'generated' }, (a) => ({
            contents: outputs[a.path],
            loader: 'ts',
            resolveDir: compiler,
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const results = await page.evaluate(async () => {
    const rows = [];
    const tick = () => new Promise((r) => setTimeout(r, 0));
    for (const [name, C] of Object.entries(window.proof.constructors)) {
      customElements.define('matrix-' + name, C);
      const host = new C();
      host.append('Slot content');
      document.body.append(host);
      await tick();
      await tick();
      const surfaces = host.querySelectorAll('[part="surface"]');
      const surface = name === 'host' ? host : surfaces[0];
      rows.push({
        name,
        count: surfaces.length,
        tag: surface?.localName,
        role: surface?.getAttribute('role'),
        label: surface?.getAttribute('aria-label'),
        paint: surface?.classList.contains('root-paint'),
        hostRole: host.getAttribute('role'),
        hostPaint: host.classList.contains('root-paint'),
        material: window.proof.material.some((args) => args[1] === surface),
        overlay: window.proof.overlay.some((args) => args[1] === surface),
        shellOnly: window.proof.overlay.some((args) => args[1] === surface && args[2] === host),
        text: surface?.textContent,
      });
      host.remove();
      await tick();
    }
    return rows;
  });
  for (const row of results) {
    assert.equal(row.count, row.name === 'host' ? 0 : 1);
    assert.equal(row.role, 'region', JSON.stringify({ results, errors }));
    assert.equal(row.label, 'Inner owner');
    assert.equal(row.paint, true);
    assert.equal(row.material, true);
    assert.equal(row.overlay, true);
    assert.equal(row.shellOnly, true);
    assert.match(row.text, /Slot content/);
    if (row.name !== 'host') {
      assert.equal(row.hostRole, null);
      assert.equal(row.hostPaint, false);
      assert.equal(row.tag, row.name === 'declared' ? 'section' : 'div');
    }
  }
  assert.deepEqual(errors, []);
});
