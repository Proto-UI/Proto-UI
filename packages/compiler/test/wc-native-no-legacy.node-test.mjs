import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import ts from 'typescript';

test('the local counter compiles for Web Components without the old emitter or CodeWriter', async (t) => {
  const legacy = new URL('../src/emit/web-components.ts', import.meta.url).href;
  const target = new URL('../src/targets/web-components.ts', import.meta.url).href;
  let targetWired = false;
  const shim =
    'data:text/javascript,' +
    encodeURIComponent(`
    export let calls = 0;
    export function emitWebComponentsModule() {
      calls++;
      throw new Error('unexpected legacy Web Components emission');
    }
  `);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      if (result.url === legacy) {
        if (context.parentURL === target) targetWired = true;
        return { url: shim, shortCircuit: true };
      }
      return result;
    },
  });
  t.after(() => hooks.deregister());
  const trap = await import(legacy);
  const { emitWebComponents } = await import('@proto.ui/compiler/targets/web-components');
  assert.ok(targetWired, 'guard intercepts the actual Web Components target import');
  const { CodeWriter } = await import('../src/emit/code-writer.ts');
  for (const method of ['line', 'raw', 'capture', 'toString'])
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired text generator was reached by the native module path');
    });
  const { MANIFEST } = await import('./golden/manifest.mjs');
  const { loadProgram, readBaseline, externBindings } = await import('./golden/harness.mjs');
  const { analyzeComponent } = await import('../src/middle.ts');
  const { printFile } = await import('../src/emit/typescript-ast.ts');
  const { nativeButtonModule, supportsWebComponentsLocal } =
    await import('../src/hosts/web-components.ts');
  // The single-button counter that local-only-web.node-test.mjs runs on every host.
  const entry = MANIFEST.find((item) => item.id === 'override/local-only-web/NativeLocal-d16d9049');
  const produced = await loadProgram(entry);
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const ir = produced.component;

  const output = emitWebComponents(ir);
  assert.equal(trap.calls, 0, 'the admitted counter reached the old emitter');
  assert.match(output, /class \$Element extends HTMLElement \{/);
  assert.match(output, /export \{ \$Element as NativeLocal \};/);
  assert.doesNotMatch(output, /customElements|@proto\.ui\/compiler\/support/);
  // The class keeps its local name, so a public name equal to a shell global stays the export only.
  assert.match(
    emitWebComponents(ir, { componentName: 'queueMicrotask' }),
    /class \$Element extends HTMLElement \{[^]*export \{ \$Element as queueMicrotask \};/
  );
  const unit = analyzeComponent(ir, 'web-components');
  assert.equal(supportsWebComponentsLocal(unit), true);
  // The single-button shape lowers through the shared native module with its element binding.
  const file = nativeButtonModule(unit);
  const visit = (node) => {
    assert.equal(node.pos, -1, `${ts.SyntaxKind[node.kind]} retains a parsed position`);
    assert.ok(node.flags & ts.NodeFlags.Synthesized, `${ts.SyntaxKind[node.kind]} was parsed`);
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.equal(output, printFile(file), 'the public entrypoint uses the native module path');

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
    const program = JSON.parse(text);
    let analyzed;
    try {
      analyzed = analyzeComponent(program, 'web-components');
    } catch {
      continue;
    }
    if (!supportsWebComponentsLocal(analyzed)) continue;
    try {
      emitWebComponents(program, { bindings: externBindings(program, 'web-components') });
    } catch (error) {
      // A public name an element cannot expose, or a reached extern without a Web Components
      // binding, is rejected by the native lowering itself.
      assert.ok(['host-name', 'extern-unbound'].includes(error.code), error.message);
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
  assert.equal(trap.calls, 0, 'an admitted corpus program reached the old emitter');
  for (const [kind, count] of Object.entries(admitted))
    if (kind !== 'rejected') assert.ok(count > 0, `${kind}: ${JSON.stringify(admitted)}`);
  t.diagnostic(JSON.stringify(admitted));

  // Non-button disabled elements stay on the native route with strict typing and zero casts.
  const nonButtonDisabled = {
    ...ir,
    connections: [],
    view: { ...ir.view, tag: 'div', activate: ir.connections[0].fn },
  };
  const divUnit = analyzeComponent(nonButtonDisabled, 'web-components');
  assert.equal(supportsWebComponentsLocal(divUnit), true);
  const divOutput = emitWebComponents(nonButtonDisabled);
  assert.equal(trap.calls, 0, 'non-button disabled local element reached the old emitter');
  assert.match(
    divOutput,
    /const _root: HTMLElement & \{\s*disabled\?: boolean;\s*\} = this\.ownerDocument\.createElement\("div"\);/
  );
  assert.match(divOutput, /_root\.disabled = disabled_2\(count\);/);
  visit(lowerLocalModule(divUnit, webComponentsLocalBinding));

  // Control: the trap is live, and a public input still selects the old emitter.
  const source = ir.source;
  const withInput = {
    ...ir,
    props: [
      {
        id: 'enabled',
        name: 'enabled',
        type: 'bool',
        source,
        default: { kind: 'bool', value: true },
      },
    ],
  };
  assert.equal(supportsWebComponentsLocal(analyzeComponent(withInput, 'web-components')), false);
  assert.throws(() => emitWebComponents(withInput), /unexpected legacy Web Components emission/);
  assert.equal(trap.calls, 1);

  // Control: the trap is live, and a Context key still selects the old emitter.
  const withKey = {
    ...ir,
    keys: [
      {
        binding: { id: 'key', name: 'key', type: 'number', source: ir.source },
        debugName: 'key',
      },
    ],
  };
  assert.equal(supportsWebComponentsLocal(analyzeComponent(withKey, 'web-components')), false);
  assert.throws(() => emitWebComponents(withKey), /unexpected legacy Web Components emission/);
  assert.equal(trap.calls, 2);

  // Control: the trap is live, and a capability still selects the old emitter.
  const withCapability = {
    ...ir,
    capabilities: [{ kind: 'preferences', inputs: [], source: ir.source }],
  };
  assert.equal(
    supportsWebComponentsLocal(analyzeComponent(withCapability, 'web-components')),
    false
  );
  assert.throws(
    () => emitWebComponents(withCapability),
    /unexpected legacy Web Components emission/
  );
  assert.equal(trap.calls, 3);
});
