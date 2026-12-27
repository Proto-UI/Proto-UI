import { describe, expect, it } from 'vitest';
import {
  createAnatomyFamily,
  defineAsHook,
  definePrototype,
  type AxisInputHandle,
  type AxisInputHost,
  type AxisInputHostBinding,
  type AxisInputSample,
} from '@proto.ui/core';
import { getActiveAsHookContext } from '@proto.ui/core/internal';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
  ANATOMY_ROOT_TARGET_CAP,
} from '@proto.ui/module-anatomy';
import { AXIS_INPUT_HOST_CAP, AXIS_INPUT_RUN_IN_CALLBACK_CAP } from '@proto.ui/module-axis-input';
import { createRuntimeInstance } from '../src';

describe('axis-input terminal disposal through RuntimeModuleOrchestrator', () => {
  it('delivers one cancel(reason=disposed) to all listeners when orchestrator.dispose() sets isDisposed before module hooks', () => {
    const family = createAnatomyFamily('rt-axis-dispose-orch', {
      roles: {
        root: { cardinality: { min: 1, max: 1 } },
      },
    });
    const samplesA: AxisInputSample[] = [];
    const samplesB: AxisInputSample[] = [];
    const bindings: { binding: AxisInputHostBinding; disposed: boolean }[] = [];
    let axisHandle!: AxisInputHandle<any>;

    const declareAxis = defineAsHook({
      name: 'rt-test-axis-input',
      setup() {
        const { facades } = getActiveAsHookContext('rt-test-axis-input');
        const axisFacade = facades['axis-input'] as { declare(): AxisInputHandle<any> };
        const handle = axisFacade.declare();
        axisHandle = handle;
        handle.configure({ anatomy: family, inputRole: 'root', geometryRole: 'root' });
        handle.on((_run, s) => samplesA.push(s));
        handle.on((_run, s) => {
          samplesB.push(s);
          if (s.phase === 'cancel') {
            // Reentrant host sample during terminal disposal must remain blocked.
            bindings[0]?.binding.onSample({
              phase: 'move',
              originIndex: null,
              position: 0.5,
              delta: 0.1,
              totalDelta: 0.3,
            });
          }
        });
      },
    });

    const proto = definePrototype({
      name: 'rt-axis-dispose-proto',
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      setup(def) {
        def.anatomy.claim(family, { role: 'root' });
        declareAxis();
        return (r) => ['ok'];
      },
    });

    const token = {};
    const target = {};
    const host: AxisInputHost = {
      attach(binding) {
        const rec = { binding, disposed: false };
        bindings.push(rec);
        return {
          update(next) {
            rec.binding = next;
          },
          dispose() {
            rec.disposed = true;
          },
        };
      },
    };

    let runInCallback!: (fn: () => void) => void;
    const inst = createRuntimeInstance(proto, {
      onModulesReady: (hub) => {
        const wiring = hub.getWiring();
        wiring.attach('anatomy', [
          [ANATOMY_INSTANCE_TOKEN_CAP, token],
          [ANATOMY_PARENT_CAP, () => null],
          [ANATOMY_GET_PROTO_CAP, () => proto],
          [ANATOMY_ROOT_TARGET_CAP, () => target],
        ]);
        wiring.attach('axis-input', [
          [AXIS_INPUT_HOST_CAP, host],
          [AXIS_INPUT_RUN_IN_CALLBACK_CAP, (fn: () => void) => runInCallback(fn)],
        ]);
      },
    });
    runInCallback = (fn) => inst.callbackScope.run(inst.kernel.run, fn);

    // Mount through the real RuntimeModuleOrchestrator.
    runInCallback(() => axisHandle.sync({ disabled: false }));
    inst.moduleHub.setMountPhase('mounted', 1);
    expect(bindings).toHaveLength(1);

    const startSample: AxisInputSample = {
      phase: 'start',
      originIndex: null,
      position: 0.2,
      delta: 0,
      totalDelta: 0,
    };
    bindings[0]!.binding.onSample(startSample);
    expect(samplesA).toEqual([startSample]);
    expect(samplesB).toEqual([startSample]);

    // Real RuntimeModuleOrchestrator.dispose() sets sys.isDisposed() = true BEFORE calling module hooks.
    inst.moduleHub.dispose();

    expect(bindings[0]!.disposed).toBe(true);
    expect(bindings).toHaveLength(1);
    expect(samplesA).toEqual([startSample, { phase: 'cancel', reason: 'disposed' }]);
    expect(samplesB).toEqual([startSample, { phase: 'cancel', reason: 'disposed' }]);
  });
});
