import assert from 'node:assert/strict';
import test from 'node:test';
import { nativeBoxProgram } from './fixtures/native-box-program.mjs';
import { flutterArchiveProgram as archivedNativeProgram } from './fixtures/flutter-archive-program.mjs';
import ts from 'typescript';

test('the local counter compiles for Web Components', async (t) => {
  const { emitWebComponents } = await import('@proto.ui/compiler/targets/web-components');
  const { MANIFEST } = await import('./golden/manifest.mjs');
  const { readBaseline, externBindings } = await import('./golden/harness.mjs');
  const { analyzeComponent } = await import('../src/middle.ts');
  const { lowerLocalModule } = await import('../src/emit/typescript-local.ts');
  const { printFile } = await import('../src/emit/typescript-ast.ts');
  const { nativeButtonLocalBinding, webComponentsBlocker, webComponentsLocalBinding } =
    await import('../src/hosts/web-components.ts');
  // The single-button counter that local-only-web.node-test.mjs runs on every host.
  const entry = MANIFEST.find((item) => item.id === 'override/local-only-web/NativeLocal-d16d9049');
  const produced = await nativeBoxProgram(entry);
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const ir = produced.component;

  const output = emitWebComponents(ir);
  assert.match(output, /class \$Element extends HTMLElement \{/);
  assert.match(output, /export \{ \$Element as NativeLocal \};/);
  assert.doesNotMatch(output, /customElements/);
  assert.deepEqual(output.match(/^import .*;$/gm), [
    'import { rootSurfaceLayoutRef } from "@proto.ui/compiler/support/root-surface";',
  ]);
  // The class keeps its local name, so a public name equal to a shell global stays the export only.
  assert.match(
    emitWebComponents(ir, { componentName: 'queueMicrotask' }),
    /class \$Element extends HTMLElement \{[^]*export \{ \$Element as queueMicrotask \};/
  );
  const unit = analyzeComponent(ir, 'web-components');
  assert.equal(webComponentsBlocker(unit), undefined);
  // The single-button shape lowers through the shared native module with its element binding.
  const spec = nativeButtonLocalBinding(unit);
  const file = spec ? lowerLocalModule(unit, spec.bind, { localName: spec.localName }) : undefined;
  const visit = (node) => {
    assert.equal(node.pos, -1, `${ts.SyntaxKind[node.kind]} retains a parsed position`);
    assert.ok(node.flags & ts.NodeFlags.Synthesized, `${ts.SyntaxKind[node.kind]} was parsed`);
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.equal(output, printFile(file), 'the public entrypoint uses the native module path');

  // Static prop-free child composition stays on the native path and constructs the
  // registered child through the same DOM owner as the parent view.
  const source = ir.source;
  const { connections: _connections, ...counterBase } = ir;
  const childText = 'childText';
  const childKey = 'childKey';
  const child = {
    ...counterBase,
    rootSurface: { ...counterBase.rootSurface, resolution: { kind: 'host' } },
    capabilities: [],
    id: 'native-child',
    name: 'NativeChild',
    props: [],
    fields: [],
    signals: [],
    actions: [],
    projections: [],
    behaviors: [
      {
        binding: { id: childText, name: childText, type: 'text', source },
        phase: 'pure',
        dependencies: [],
        body: [
          {
            kind: 'return',
            value: { kind: 'lit', value: { kind: 'text', value: 'child' } },
            source,
          },
        ],
        params: [],
      },
    ],
    view: {
      kind: 'element',
      tag: 'span',
      source,
      children: [{ kind: 'text', value: childText, source }],
    },
    components: [],
  };
  const composed = {
    ...counterBase,
    rootSurface: { ...counterBase.rootSurface, resolution: { kind: 'host' } },
    capabilities: [],
    id: 'native-parent',
    name: 'NativeParent',
    props: [],
    fields: [],
    signals: [],
    actions: [],
    projections: [],
    behaviors: [
      {
        binding: { id: childKey, name: childKey, type: 'text', source },
        phase: 'pure',
        dependencies: [],
        body: [
          {
            kind: 'return',
            value: { kind: 'lit', value: { kind: 'text', value: 'only' } },
            source,
          },
        ],
        params: [],
      },
    ],
    view: {
      kind: 'element',
      tag: 'div',
      source,
      children: [{ kind: 'child', component: child.id, key: childKey, props: [], source }],
    },
    components: [child],
  };
  const composedUnit = analyzeComponent(composed, 'web-components');
  assert.equal(webComponentsBlocker(composedUnit), undefined);
  const composedOutput = emitWebComponents(composed);
  assert.match(composedOutput, /createChild\(NativeChild, "only"\)/);
  assert.match(composedOutput, /\.append\(child/);

  // Every admitted corpus program avoids it too: public inputs, handles, events, tasks,
  // Context, SVG, root slots and controlled inputs.
  const admitted = {
    programs: 0,
    inputs: 0,
    handles: 0,
    events: 0,
    tasks: 0,
    readers: 0,
    providers: 0,
    svg: 0,
    slots: 0,
    controlled: 0,
    rejected: 0,
  };
  for (const [file, text] of readBaseline()) {
    if (!file.endsWith('/ir.json.golden')) continue;
    const program = archivedNativeProgram(text);
    let analyzed;
    try {
      analyzed = analyzeComponent(program, 'web-components');
    } catch {
      continue;
    }
    try {
      emitWebComponents(program, { bindings: externBindings(program, 'web-components') });
    } catch (error) {
      // A public name an element cannot expose, or a reached extern without a Web Components
      // binding, is rejected by the native lowering itself.
      assert.ok(['host-name', 'extern-unbound'].includes(error.code), `${file}: ${error.message}`);
      admitted.rejected++;
      continue;
    }
    admitted.programs++;
    if (program.props.length) admitted.inputs++;
    if (program.actions.length || program.projections.length) admitted.handles++;
    if (program.signals.length) admitted.events++;
    if (program.tasks.length) admitted.tasks++;
    if (program.consumes.length) admitted.readers++;
    if (program.provides.length) admitted.providers++;
    if (JSON.stringify(program.view).includes('"kind":"svg"')) admitted.svg++;
    if (program.view.kind === 'slot') admitted.slots++;
    if (analyzed.bodies.get(program.id).inputPublication.controlled.length) admitted.controlled++;
  }
  for (const [kind, count] of Object.entries(admitted))
    if (kind !== 'rejected') assert.ok(count > 0, `${kind}: ${JSON.stringify(admitted)}`);
  t.diagnostic(JSON.stringify(admitted));

  // Non-button disabled elements stay on the native route with strict typing and zero casts.
  const nonButtonDisabled = {
    ...ir,
    rootSurface: { ...ir.rootSurface, resolution: { kind: 'declared', tag: 'div' } },
  };
  const divUnit = analyzeComponent(nonButtonDisabled, 'web-components');
  assert.equal(webComponentsBlocker(divUnit), undefined);
  const divOutput = emitWebComponents(nonButtonDisabled);
  assert.match(divOutput, /const _root = this\.ownerDocument\.createElement\("div"\);/);
  assert.match(
    divOutput,
    /_root\.setAttribute\("aria-disabled", count >= 4 \? "true" : "false"\);/
  );
  assert.doesNotMatch(divOutput, /_root\.disabled\s*=/);
  visit(lowerLocalModule(divUnit, webComponentsLocalBinding));

  // Control: unsupported capability shapes are rejected with a diagnostic.
  const withCapability = {
    ...ir,
    capabilities: [{ kind: 'preferences', inputs: [], source: ir.source }],
  };

  assert.throws(
    () => emitWebComponents(withCapability),
    (error) =>
      error?.code === 'host-lowering' && /does not lower this component/.test(error.message)
  );
});
