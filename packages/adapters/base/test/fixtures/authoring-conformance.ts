import { rootSurfacePilotConformance } from './root-surface-pilot-conformance';
import { rootSurfaceConformance } from './root-surface-conformance';
import { describe, expect, it } from 'vitest';
import { definePrototype as legacy, type Prototype } from '@proto.ui/core';
import {
  bindAuthoring,
  bindTaskExtern,
  declareExtern,
  definePrototype,
  delay,
  InputRejection,
  tw,
  type TaskContext,
} from '@proto.ui/core/authoring';
import { taskOperators } from '@proto.ui/core/internal';
import {
  resolveAdapterAuthoringPrototype,
  type AdapterAuthoringOptions,
} from '@proto.ui/adapter-base';

type Target = 'react' | 'vue3' | 'vue2' | 'web-components';
type Props = Record<string, unknown>;
type Options = { authoring?: AdapterAuthoringOptions; rootTag?: string };
export type PilotContent =
  | string
  | readonly PilotContent[]
  | {
      prototype?: Prototype<any, any>;
      tag?: string;
      props?: Record<string, unknown>;
      children?: PilotContent;
    };
export type Mount = (
  proto: Prototype<any, any>,
  options: Options,
  initial: Props,
  content?: PilotContent
) => Promise<{
  root(): HTMLElement;
  exposes(): Record<string, (...args: unknown[]) => unknown>;
  update(props: Props): Promise<void>;
  flush(fn?: () => void): Promise<void>;
  dispose(): Promise<void>;
}>;

function command(target: Target) {
  return declareExtern<[string], string>({
    name: 'adapter.read',
    effect: 'after-state-commit',
    lifetime: 'task',
    async: true,
    targets: [target],
  });
}

export function authoringConformance(target: Target, mount: Mount) {
  describe(`${target} authoring host`, () => {
    rootSurfaceConformance(target, mount);
    rootSurfacePilotConformance(target, mount);
    it('recovers invalid mount and change inputs and preserves Presence and action results', async () => {
      const rejected: InputRejection[] = [];
      const proto = definePrototype({
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        name: 'authoring-props',
        setup(def) {
          const { n } = def.props.define({
            n: { type: 'number', optional: true, constraints: { min: 0 } },
          });
          const count = def.state.define('count', { initialize: () => 0 });
          def.expose.action(
            'increment',
            def.action('increment', (run) => {
              run.set(count, run.get(count) + 1);
            })
          );
          def.expose.action(
            'read',
            def.action('read', (run) => [run.get(n), run.get(count)])
          );
          return (r) => r.el('span', {}, [r.get(n).kind]);
        },
      });
      const view = await mount(
        proto,
        { authoring: { onInputRejection: (e) => rejected.push(e) } },
        { n: -1 }
      );
      try {
        const api = view.exposes();
        expect(api.read()).toEqual([{ kind: 'omitted' }, 0]);
        expect(rejected).toHaveLength(1);
        expect(rejected[0]).toBeInstanceOf(InputRejection);
        await view.flush(() => {
          expect(api.increment()).toEqual({ status: 'committed', value: undefined });
        });
        await view.update({ n: 0 });
        expect(api.read()).toEqual([{ kind: 'present', value: 0 }, 1]);
        await view.update({ n: -2 });
        expect(rejected).toHaveLength(2);
        expect(api.read()).toEqual([{ kind: 'present', value: 0 }, 1]);
        await view.update({ n: 7 });
        expect(api.read()).toEqual([{ kind: 'present', value: 7 }, 1]);
        await view.update({});
        expect(api.read()).toEqual([{ kind: 'omitted' }, 1]);
      } finally {
        await view.dispose();
      }
    });

    for (const lowered of [false, true]) {
      it(`runs delay and target-restricted externs, reporting ${lowered ? 'lowered' : 'native'} task errors`, async () => {
        const load = command(target);
        const calls: string[] = [];
        const errors: unknown[] = [];
        const failure = new Error('load failed');
        const proto = definePrototype({
          rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
          name: 'authoring-tasks',
          setup(def) {
            const native = async (task: TaskContext) => {
              await task.await(delay, 1);
              await task.await(load, 'ok');
              await task.await(load, 'fail');
            };
            // The transformer replaces the typed async body with this registered generator.
            const generator = taskOperators.body(
              (execution) =>
                function* (task: TaskContext) {
                  yield taskOperators.suspend(execution, task.await(delay, 1));
                  yield taskOperators.suspend(execution, task.await(load, 'ok'));
                  yield taskOperators.suspend(execution, task.await(load, 'fail'));
                }
            );
            const work = def.task(
              'work',
              { policy: 'serial' },
              lowered ? (generator as unknown as typeof native) : native
            );
            def.expose.action(
              'go',
              def.action('go', (run) => run.start(work))
            );
            return () => null;
          },
        });
        const view = await mount(
          proto,
          {
            authoring: {
              bind: bindTaskExtern(load, (_signal, key) => {
                calls.push(key);
                if (key === 'fail') throw failure;
                return key;
              }),
              onTaskError: (e) => errors.push(e),
            },
          },
          {}
        );
        try {
          await view.flush(() => {
            expect(view.exposes().go()).toMatchObject({ status: 'committed' });
          });
          await expect.poll(() => errors.length).toBe(1);
          expect(errors[0]).toBe(failure);
          expect(calls).toEqual(['ok', 'fail']);
        } finally {
          await view.dispose();
        }
      });
    }

    it('inherits bindings across keyed children and keeps explicit and legacy children intact', async () => {
      const other = target === 'react' ? 'vue2' : 'react';
      const own = command(target);
      const external = command(other);
      const calls: string[] = [];
      const errors: unknown[] = [];
      const options = {
        bind: bindTaskExtern(own, (_signal, key) => {
          calls.push(key);
          return key;
        }),
        onTaskError: (e: unknown) => errors.push(e),
      };
      const explicit = {
        target: other,
        bind: bindTaskExtern(external, (_signal, key) => {
          calls.push('explicit:' + key);
          return key;
        }),
        onTaskError: options.onTaskError,
      } as const;
      function makeChild(load: typeof own) {
        return definePrototype({
          rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
          name: 'authoring-leaf',
          setup(def) {
            const { label } = def.props.define({ label: { type: 'string', default: 'root' } });
            const work = def.task('read', { policy: 'serial' }, async (task) =>
              task.await(load, task.get(label))
            );
            def.lifecycle.onCreated(def.action('created', (run) => run.start(work)));
            def.observe(
              label,
              def.action('changed', (run) => run.start(work))
            );
            return (r) => r.el('span', {}, [r.get(label)]);
          },
        });
      }
      const leaf = makeChild(own);
      const child = definePrototype({
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        name: 'authoring-branch',
        setup(def) {
          const { label } = def.props.define({ label: { type: 'string', default: 'branch' } });
          return (r) => r.child(leaf, { key: 'leaf', props: { label: r.get(label) } });
        },
      });
      const pinned = bindAuthoring(makeChild(external), explicit);
      let legacyMounts = 0;
      const old = legacy({
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        name: 'authoring-legacy',
        setup(def) {
          def.lifecycle.onCreated(() => {
            legacyMounts++;
          });
          return (r) => r.el('span', {}, ['legacy']);
        },
      });
      expect(resolveAdapterAuthoringPrototype(old, target, options)).toBe(old);
      expect(resolveAdapterAuthoringPrototype(pinned, target, options)).toBe(pinned);
      const parent = definePrototype({
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        name: 'authoring-parent',
        setup(def) {
          const { label } = def.props.define({ label: { type: 'string', default: 'first' } });
          return (r) =>
            r.el('div', {}, [
              r.child(child, { key: 1, props: { label: r.get(label) } }),
              r.child(pinned, { key: '1', props: { label: 'pinned' } }),
              r.child(old, { key: 'legacy', props: {} }),
            ]);
        },
      });
      for (const proto of [parent, pinned, old]) {
        const view = await mount(proto, { authoring: options }, {});
        try {
          if (proto === parent) {
            await expect.poll(() => calls.slice().sort()).toEqual(['explicit:pinned', 'first']);
            await view.update({ label: 'next' });
            await expect
              .poll(() => calls.slice().sort())
              .toEqual(['explicit:pinned', 'first', 'next']);
            expect(legacyMounts).toBe(1);
          } else if (proto === pinned) {
            await expect.poll(() => calls.at(-1)).toBe('explicit:root');
          } else expect(legacyMounts).toBe(2);
          expect(errors).toEqual([]);
        } finally {
          await view.dispose();
        }
      }
    });

    it('reads document preferences and projects the active style with motion and material', async () => {
      const proto = definePrototype({
        rootSurface: {
          resolution: { kind: 'host' },
          layout: {
            kind: 'explicit',
            targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block' },
          },
        },
        name: 'authoring-view',
        setup(def) {
          const scheme = def.meta.preference('preference.colorScheme');
          const blur = def.meta.preference('styleSupport.backdropBlur4px');
          def.expose.action(
            'blur',
            def.action('blur', (run) => run.get(blur))
          );
          def.view.motion({ scale: 1, response: 0.3, damping: 0.8 });
          def.view.material({ source: { kind: 'in-app-backdrop' } });
          def.rule({ when: (r) => r.get(scheme) === 'dark', style: tw('opacity-90') });
          def.expose.action(
            'scheme',
            def.action('scheme', (run) => run.get(scheme))
          );
          return (r) => r.el('span', {}, ['view']);
        },
      });
      const root = document.documentElement;
      const previous = root.getAttribute('data-theme');
      root.setAttribute('data-theme', 'dark');
      try {
        const view = await mount(proto, {}, {});
        try {
          expect(view.exposes().scheme()).toBe('dark');
          expect(view.exposes().blur()).toBe(
            CSS.supports('backdrop-filter', 'blur(4px)') ? 'supported' : 'unsupported'
          );
          await expect.poll(() => view.root().matches('[data-pui-style~="opacity-90"]')).toBe(true);
          await view.flush(() => root.setAttribute('data-theme', 'light'));
          await expect.poll(() => view.exposes().scheme()).toBe('light');
          await expect
            .poll(() => view.root().matches('[data-pui-style~="opacity-90"]'))
            .toBe(false);
        } finally {
          await view.dispose();
        }
      } finally {
        if (previous === null) root.removeAttribute('data-theme');
        else root.setAttribute('data-theme', previous);
      }
    });
  });
}
