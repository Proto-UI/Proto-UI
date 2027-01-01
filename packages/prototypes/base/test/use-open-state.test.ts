import { describe, expect, it } from 'vitest';
import { definePrototype, type Prototype } from '@proto.ui/core';
import { definePrototype as defineAuthoringPrototype } from '@proto.ui/core/authoring';
import type { RuntimeHost } from '@proto.ui/runtime';
import { executeWithHost } from '@proto.ui/runtime';
import { EXPOSE_STATE_SET_EXPOSES_CAP } from '@proto.ui/module-expose-state';
import { setupOpenState, useOpenState } from '../src/tools';

function createHost(initialRaw: Record<string, unknown> = {}) {
  let raw = { ...initialRaw };
  let exposes: Record<string, any> | null = null;

  const host: RuntimeHost<any> = {
    prototypeName: 'as-open-state-contract',
    getRawProps: () => raw,
    commit(_children, signal) {
      signal?.done();
    },
    schedule(task) {
      task();
    },
    onRuntimeReady(wiring) {
      wiring.attach('expose-state', [
        [EXPOSE_STATE_SET_EXPOSES_CAP, (next: Record<string, unknown>) => (exposes = next)],
      ]);
    },
  };

  return {
    host,
    applyRawProps(next: Record<string, unknown>) {
      raw = { ...next };
    },
    getExposes() {
      return exposes;
    },
  };
}

describe('prototypes/base: useOpenState', () => {
  it('允许组合方单独观察受控输入并自行决定何时同步状态', async () => {
    const proto = defineAuthoringPrototype({
      name: 'test-open-inputs',
      setup(def) {
        const { open, input } = setupOpenState(def);
        def.expose.state('shown', open);
        def.expose.action(
          'accept',
          def.action('accept', (run) => {
            const next = run.get(input);
            if (next.kind === 'present') run.set(open, next.value);
          })
        );
        return (r) => r.slot();
      },
    });
    const ctx = createHost({ open: false, defaultOpen: true });
    const { controller, session } = executeWithHost(proto, ctx.host);
    const exposes = ctx.getExposes()!;
    expect(Object.keys(exposes).sort()).toEqual(['accept', 'shown']);
    expect(exposes.shown.get()).toBe(false);
    ctx.applyRawProps({ open: true });
    controller.applyRawProps({ open: true });
    expect(exposes.shown.get()).toBe(false);
    exposes.accept();
    expect(exposes.shown.get()).toBe(true);
    await session.dispose();
  });

  it('supports uncontrolled defaultOpen initialization and imperative toggle', () => {
    let openHandle: any;
    const P: Prototype = definePrototype({
      name: 'x-as-open-state-0100',
      setup(def) {
        const res = useOpenState();
        openHandle = res.getState?.('open');
        def.lifecycle.onCreated(() => {
          openHandle?.set(false, 'reason: test => close');
        });
        return (r) => r.el('div', 'ok');
      },
    });

    const ctx = createHost({ defaultOpen: true });
    executeWithHost(P as any, ctx.host as any);

    const exposes = ctx.getExposes() as any;
    expect(exposes.open.get()).toBe(false);
  });

  it('保留自定义名称、首次安装的请求回调和同一实例的捕获身份', async () => {
    const requests: [boolean, string][] = [];
    const proto = definePrototype({
      name: 'test-open-state-names',
      setup() {
        const names = {
          prop: 'expanded',
          defaultProp: 'defaultExpanded',
          disabledProp: 'inactive',
          stateKey: 'expanded',
          exposeStateKey: 'shown',
          exposeOpenMethodKey: 'show',
          exposeCloseMethodKey: 'hide',
          exposeToggleMethodKey: 'flip',
        };
        const first = useOpenState({
          ...names,
          requestOpen: (_run, next, reason) => requests.push([next, reason]),
        });
        expect(useOpenState(names)).toBe(first);
        expect(useOpenState()).toBe(first);
      },
    });
    const ctx = createHost({ defaultExpanded: true });
    const { session } = executeWithHost(proto, ctx.host);
    const exposes = ctx.getExposes()!;
    exposes.flip('toggle');
    exposes.show('open');
    exposes.hide('close');
    expect(requests).toEqual([
      [false, 'toggle'],
      [true, 'open'],
      [false, 'close'],
    ]);
    expect(exposes.shown.get()).toBe(true);
    await session.dispose();
  });

  it('supports controlled sync from props updates', () => {
    const P: Prototype = definePrototype({
      name: 'x-as-open-state-0200',
      setup() {
        useOpenState();
        return (r) => r.el('div', 'ok');
      },
    });

    const ctx = createHost({ open: true });
    const { controller } = executeWithHost(P as any, ctx.host as any);

    const exposes = ctx.getExposes() as any;
    expect(exposes.open.get()).toBe(true);

    ctx.applyRawProps({ open: false });
    controller.applyRawProps({ open: false } as any);

    expect(exposes.open.get()).toBe(false);
  });

  it('supports repeated configurable calls without duplicate installation side effects', () => {
    let openHandle: any;
    const P: Prototype = definePrototype({
      name: 'x-as-open-state-0300',
      setup(def) {
        const res = useOpenState();
        useOpenState();
        openHandle = res.getState?.('open');
        def.lifecycle.onCreated(() => {
          openHandle?.set(true, 'reason: test => open');
        });
        return (r) => r.el('div', 'ok');
      },
    });

    const ctx = createHost({ defaultOpen: false });
    executeWithHost(P as any, ctx.host as any);

    const exposes = ctx.getExposes() as any;
    expect(typeof exposes.openDropdown).toBe('function');
    expect(exposes.open.get()).toBe(true);
  });
});
