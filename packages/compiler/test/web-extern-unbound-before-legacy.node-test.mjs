// Regression: Web targets diagnose unbound non-intrinsic externs via requireExternBinding before
// calling the legacy string emitters, without changing diagnostic priority or intrinsic delay rules.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

test('web targets diagnose sole extern-target misses before the legacy emitter and preserve delay and diagnostic order', async (t) => {
  const legacyUrls = {
    react: new URL('../src/emit/react.ts', import.meta.url).href,
    vue: new URL('../src/emit/vue.ts', import.meta.url).href,
    'web-components': new URL('../src/emit/web-components.ts', import.meta.url).href,
  };
  const targetUrls = {
    react: new URL('../src/targets/react.ts', import.meta.url).href,
    vue: new URL('../src/targets/vue.ts', import.meta.url).href,
    'web-components': new URL('../src/targets/web-components.ts', import.meta.url).href,
  };
  const wired = { react: false, vue: false, 'web-components': false };
  const shims = {
    react:
      'data:text/javascript,' +
      encodeURIComponent(`
        export let calls = 0;
        export function supportsEarlierReact(minimum) {
          if (minimum === undefined) return true;
          const match = /^(\\d+)\\.(\\d+)$/.exec(minimum);
          if (!match) {
            throw new TypeError(
              'minimumReact must be a major.minor release such as "19.2", not ' +
                JSON.stringify(minimum) +
                '.'
            );
          }
          const major = Number(match[1]);
          const minor = Number(match[2]);
          if (major < 18 || (major === 18 && minor < 3)) {
            throw new RangeError(
              'minimumReact ' + minimum + ' is before React 18.3, the earliest supported release.'
            );
          }
          return major < 19 || (major === 19 && minor < 2);
        }
        export function emitReactModule() {
          calls++;
          throw new Error('unexpected legacy react emission');
        }
      `),
    vue:
      'data:text/javascript,' +
      encodeURIComponent(`
        export let calls = 0;
        export function emitVueModule() {
          calls++;
          throw new Error('unexpected legacy vue emission');
        }
      `),
    'web-components':
      'data:text/javascript,' +
      encodeURIComponent(`
        export let calls = 0;
        export function emitWebComponentsModule() {
          calls++;
          throw new Error('unexpected legacy web-components emission');
        }
      `),
  };
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      for (const [id, legacy] of Object.entries(legacyUrls)) {
        if (result.url !== legacy) continue;
        if (context.parentURL === targetUrls[id]) wired[id] = true;
        return { url: shims[id], shortCircuit: true };
      }
      return result;
    },
  });
  t.after(() => hooks.deregister());

  const reactTrap = await import(legacyUrls.react);
  const vueTrap = await import(legacyUrls.vue);
  const wcTrap = await import(legacyUrls['web-components']);
  const { emitReact } = await import('@proto.ui/compiler/targets/react');
  const { emitVue3 } = await import('@proto.ui/compiler/targets/vue3');
  const { emitVue2 } = await import('@proto.ui/compiler/targets/vue2');
  const { emitWebComponents } = await import('@proto.ui/compiler/targets/web-components');
  assert.deepEqual(wired, { react: true, vue: true, 'web-components': true });

  const { CodeWriter } = await import('../src/emit/code-writer.ts');
  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('A retired text generator was reached by the native module path');
    });
  }

  const { PROTO_TARGETS } = await import('../src/ir.ts');
  const { analyzeComponent } = await import('../src/middle.ts');
  const { supportsLocalModule } = await import('../src/emit/typescript-local.ts');
  const { supportsWebComponentsLocal } = await import('../src/hosts/web-components.ts');
  const { ComponentIRDiagnostic } = await import('@proto.ui/compiler/targets/validate');
  const { nativeTaskCounter } = await import('./fixtures/backend-programs.ts');

  const targets = [
    {
      id: 'react',
      emit: emitReact,
      trap: reactTrap,
      re: /unexpected legacy react emission/,
      admits: (unit) => supportsLocalModule(unit, true),
    },
    {
      id: 'vue3',
      emit: emitVue3,
      trap: vueTrap,
      re: /unexpected legacy vue emission/,
      admits: (unit) => supportsLocalModule(unit),
    },
    {
      id: 'vue2',
      emit: emitVue2,
      trap: vueTrap,
      re: /unexpected legacy vue emission/,
      admits: (unit) => supportsLocalModule(unit),
    },
    {
      id: 'web-components',
      emit: emitWebComponents,
      trap: wcTrap,
      re: /unexpected legacy web-components emission/,
      admits: (unit) => supportsWebComponentsLocal(unit),
    },
  ];

  const unboundExternProgram = () => {
    const ir = nativeTaskCounter();
    const { intrinsic: _intrinsic, ...extern } = ir.externs[0];
    ir.externs = [{ ...extern, targets: ['gpui'] }];
    return ir;
  };

  const zeroParamDelayProgram = (delayTargets) => {
    const ir = nativeTaskCounter();
    ir.externs = [
      {
        ...ir.externs[0],
        binding: { ...ir.externs[0].binding, type: 'unit' },
        params: [],
        targets: delayTargets,
      },
    ];
    const load = ir.behaviors.find((fn) => fn.binding.id === 'load');
    load.body = [
      { kind: 'await', extern: 'delay', args: [], source: load.body[0].source },
      ...load.body.slice(1),
    ];
    return ir;
  };

  const oneParamDelayMissingWebTargets = () => {
    const ir = nativeTaskCounter();
    ir.externs = [
      {
        ...ir.externs[0],
        targets: PROTO_TARGETS.map(() => 'gpui'),
      },
    ];
    return ir;
  };

  const missingFirstBindingThenUnboundTarget = () => {
    const ir = nativeTaskCounter();
    const { intrinsic: _intrinsic, ...first } = ir.externs[0];
    ir.externs = [
      { ...first, targets: [...PROTO_TARGETS] },
      {
        binding: { id: 'second', name: 'second', type: 'unit', source: ir.source },
        name: 'native.second',
        params: [],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets: ['gpui'],
      },
    ];
    const load = ir.behaviors.find((fn) => fn.binding.id === 'load');
    load.body = [
      load.body[0],
      { kind: 'await', extern: 'second', args: [], source: load.body[0].source },
      ...load.body.slice(1),
    ];
    return ir;
  };

  const bindings = { 'native.delay': { module: './externs', export: 'delay' } };

  for (const target of targets) {
    // 1. Sole extern-target miss diagnoses extern-unbound before the legacy emitter runs.
    const unbound = unboundExternProgram();
    assert.equal(target.admits(analyzeComponent(unbound, target.id)), false, target.id);
    for (const options of [{}, { bindings }]) {
      const before = target.trap.calls;
      assert.throws(
        () => target.emit(unbound, options),
        (error) =>
          error instanceof ComponentIRDiagnostic &&
          error.code === 'extern-unbound' &&
          error.category === 'extern-unbound' &&
          error.message ===
            `packages/compiler/test/fixtures/backend-programs.ts:0-0: Extern native.delay does not declare target ${target.id}.`,
        `${target.id} sole extern-target miss`
      );
      assert.equal(target.trap.calls, before, `${target.id} reached legacy on extern-unbound`);
    }

    // 2. An earlier reached extern missing its binding still produces the Register message first.
    const twoExterns = missingFirstBindingThenUnboundTarget();
    const beforeTwo = target.trap.calls;
    assert.throws(
      () => target.emit(twoExterns),
      (error) =>
        error instanceof ComponentIRDiagnostic &&
        error.code === 'extern-unbound' &&
        error.category === 'extern-unbound' &&
        error.message ===
          `packages/compiler/test/fixtures/backend-programs.ts:0-0: Register extern "native.delay" for target ${target.id}.`,
      `${target.id} missing binding before missing target`
    );
    assert.equal(target.trap.calls, beforeTwo, `${target.id} reached legacy on missing binding`);

    // 3. One-parameter intrinsic delay does not consult extern.targets and lowers natively.
    const oneParamDelay = oneParamDelayMissingWebTargets();
    assert.equal(target.admits(analyzeComponent(oneParamDelay, target.id)), true, target.id);
    const beforeOneParam = target.trap.calls;
    const emitted = target.emit(oneParamDelay);
    assert.match(emitted, /ownedDelay/, `${target.id} one-parameter delay lowered natively`);
    assert.equal(target.trap.calls, beforeOneParam, `${target.id} one-parameter delay hit legacy`);

    // 4. Zero-parameter intrinsic delay stays excluded by the sibling conjunct (not admitted,
    //    not turned into extern-unbound).
    for (const delayTargets of [PROTO_TARGETS, ['gpui']]) {
      const zeroParamDelay = zeroParamDelayProgram(delayTargets);
      assert.equal(target.admits(analyzeComponent(zeroParamDelay, target.id)), false, target.id);
      const beforeZeroParam = target.trap.calls;
      assert.throws(
        () => target.emit(zeroParamDelay),
        target.re,
        `${target.id} zero-parameter delay stays excluded from native admission`
      );
      assert.equal(
        target.trap.calls,
        beforeZeroParam + 1,
        `${target.id} zero-parameter delay legacy call count`
      );
    }

    // 5. Any additional legacy reason (such as a capability) still enters the legacy emitter.
    const withCapability = {
      ...unboundExternProgram(),
      capabilities: [{ kind: 'preferences', inputs: [], source: unbound.source }],
    };
    const beforeCap = target.trap.calls;
    assert.throws(
      () => target.emit(withCapability, { bindings }),
      target.re,
      `${target.id} capability + unbound extern still enters legacy`
    );
    assert.equal(target.trap.calls, beforeCap + 1, `${target.id} capability legacy call count`);
  }

  // 6. Diagnostic priority stays identical to each legacy host.
  // React validates props before bindTaskExterns, so host-name still beats extern-unbound.
  {
    const ir = unboundExternProgram();
    ir.props = [{ id: 'prop:ref', name: 'ref', type: 'text', source: ir.source }];
    const before = reactTrap.calls;
    assert.throws(
      () => emitReact(ir),
      (error) => error instanceof ComponentIRDiagnostic && error.code === 'host-name',
      'react reserved prop beats extern-unbound'
    );
    assert.equal(reactTrap.calls, before);
  }

  // Vue validates props after bindTaskExterns in legacy, so extern-unbound still beats host-name.
  for (const target of targets.filter((item) => item.id === 'vue3' || item.id === 'vue2')) {
    const ir = unboundExternProgram();
    ir.props = [{ id: 'prop:key', name: 'key', type: 'text', source: ir.source }];
    const before = target.trap.calls;
    assert.throws(
      () => target.emit(ir),
      (error) => error instanceof ComponentIRDiagnostic && error.code === 'extern-unbound',
      `${target.id} extern-unbound beats reserved prop`
    );
    assert.equal(target.trap.calls, before);
  }

  // Duplicate context key export names run in moduleExports before bindTaskExterns on React & Vue.
  for (const target of targets.filter((item) => item.id !== 'web-components')) {
    const ir = unboundExternProgram();
    ir.keys = [
      {
        binding: { id: 'k1', name: 'k1', type: 'text', source: ir.source },
        debugName: 'k1',
        exportName: 'DUP',
      },
      {
        binding: { id: 'k2', name: 'k2', type: 'text', source: ir.source },
        debugName: 'k2',
        exportName: 'DUP',
      },
    ];
    const before = target.trap.calls;
    assert.throws(
      () => target.emit(ir),
      (error) => error instanceof ComponentIRDiagnostic && error.code === 'host-name',
      `${target.id} duplicate context key export beats extern-unbound`
    );
    assert.equal(target.trap.calls, before);
  }

  // Web Components: action/input collision stays on the legacy path (not admitted natively),
  // and an HTMLElement member collision with a sole extern miss still reports extern-unbound first.
  {
    const actionCollision = unboundExternProgram();
    actionCollision.props = [
      { id: 'prop:begin', name: 'begin', type: 'text', source: actionCollision.source },
    ];
    assert.equal(
      supportsWebComponentsLocal(analyzeComponent(actionCollision, 'web-components')),
      false
    );
    const beforeCollision = wcTrap.calls;
    assert.throws(
      () => emitWebComponents(actionCollision),
      /unexpected legacy web-components emission/,
      'web-components action/input collision + missing extern stays on legacy path'
    );
    assert.equal(wcTrap.calls, beforeCollision + 1);

    const domMemberCollision = unboundExternProgram();
    domMemberCollision.props = [
      { id: 'prop:title', name: 'title', type: 'text', source: domMemberCollision.source },
    ];
    assert.equal(
      supportsWebComponentsLocal(analyzeComponent(domMemberCollision, 'web-components')),
      false
    );
    const beforeDomMember = wcTrap.calls;
    assert.throws(
      () => emitWebComponents(domMemberCollision),
      (error) => error instanceof ComponentIRDiagnostic && error.code === 'extern-unbound',
      'web-components extern-unbound beats HTMLElement member collision'
    );
    assert.equal(wcTrap.calls, beforeDomMember);
  }
});
