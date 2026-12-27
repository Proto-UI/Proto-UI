import { afterEach, expect, it } from 'vitest';
import { createRuntimeSession } from '@proto.ui/runtime';
import { RULE_META_GET_CAP } from '@proto.ui/module-rule-meta';
import type { RulePort } from '@proto.ui/module-rule';
import { EFFECTS_CAP } from '@proto.ui/module-feedback';
import type { StyleHandle } from '@proto.ui/core';
import { definePrototype, tw } from '../src/authoring';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';

const rootSurface = {
  resolution: { kind: 'host' as const },
  layout: { kind: 'explicit' as const, targets: { 'web-components': 'block' as const } },
};
let sequence = 0;
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

it('replaces one dynamic Root Rule in declaration order, tracks its guard and never creates a template carrier', async () => {
  let setups = 0;
  const Element = AdaptToWebComponent(
    definePrototype({
      name: `dynamic-root-style-${sequence++}`,
      rootSurface,
      setup(def) {
        setups++;
        const props = def.props.define({
          alternate: { type: 'boolean', default: false },
          enabled: { type: 'boolean', default: true },
          override: { type: 'boolean', default: false },
        });
        const style = def.derive('rootStyle', (read) =>
          read.get(props.alternate) ? tw('p-4 bg-red-500') : tw('p-2 bg-blue-500')
        );
        def.rule({ when: () => true, style: tw('block p-1') });
        def.rule({ when: (read) => read.get(props.enabled), style });
        def.rule({ when: (read) => read.get(props.override), style: tw('p-8') });
        def.rule({ when: () => true, style: tw('rounded-none') });
        return () => null;
      },
    })
  );
  const host = new Element();
  document.body.append(host);
  await flush();
  const installedSetups = setups;
  const tokens = () => (host.getAttribute('data-pui-style') ?? '').split(' ');
  expect(tokens()).toEqual(['block', 'p-2', 'bg-blue-500', 'rounded-none']);
  setElementProps(host, { alternate: true });
  await flush();
  expect(tokens()).toEqual(['block', 'p-4', 'bg-red-500', 'rounded-none']);
  setElementProps(host, { enabled: false });
  await flush();
  expect(tokens()).toEqual(['block', 'p-1', 'rounded-none']);
  setElementProps(host, { alternate: false, enabled: false });
  await flush();
  expect(tokens()).toEqual(['block', 'p-1', 'rounded-none']);
  setElementProps(host, { enabled: true, override: true });
  await flush();
  expect(tokens()).toEqual(['block', 'p-8', 'bg-blue-500', 'rounded-none']);
  expect(host.childNodes).toHaveLength(0);
  expect(setups).toBe(installedSetups);
});

it('keeps constant rules after a dynamic rule in source order', async () => {
  const Element = AdaptToWebComponent(
    definePrototype({
      name: `dynamic-root-last-${sequence++}`,
      rootSurface,
      setup(def) {
        const props = def.props.define({ alternate: { type: 'boolean', default: false } });
        const style = def.derive('paint', (read) =>
          read.get(props.alternate) ? tw('p-4') : tw('p-2')
        );
        def.rule({ when: () => true, style });
        def.rule({ when: () => true, style: tw('p-8') });
        return () => null;
      },
    })
  );
  const host = new Element();
  document.body.append(host);
  await flush();
  expect(host.getAttribute('data-pui-style')).toBe('p-8');
  setElementProps(host, { alternate: true });
  await flush();
  expect(host.getAttribute('data-pui-style')).toBe('p-8');
});

it('validates a dynamic token value before publishing its transaction and preserves the previous contribution on failure', async () => {
  const Element = AdaptToWebComponent(
    definePrototype({
      name: `dynamic-root-invalid-${sequence++}`,
      rootSurface,
      setup(def) {
        const invalid = def.state.define<boolean>('invalid', { initialize: () => false });
        const style = def.derive('style', (read) =>
          read.get(invalid) ? tw('disabled:opacity-50') : tw('p-2')
        );
        def.expose.state('invalid', invalid);
        def.expose.action(
          'invalidate',
          def.action('invalidate', (run) => run.set(invalid, true))
        );
        def.rule({ when: () => true, style });
        return () => null;
      },
    })
  );
  const host = new Element();
  document.body.append(host);
  await flush();
  const exposed = host.getExposes() as { invalidate(): unknown; invalid: { get(): boolean } };
  expect(() => exposed.invalidate()).toThrow(/dynamic Root style.*forbidden character/);
  expect(exposed.invalid.get()).toBe(false);
  expect(host.getAttribute('data-pui-style')).toBe('p-2');
});

it('does not read inactive style tokens and rejects invalid activation before publishing State', async () => {
  const Element = AdaptToWebComponent(
    definePrototype({
      name: `dynamic-root-lazy-${sequence++}`,
      rootSurface,
      setup(def) {
        const enabled = def.state.define<boolean>('enabled', { initialize: () => false });
        const invalid = def.state.define<boolean>('invalid', { initialize: () => false });
        const style = def.derive('style', (read) =>
          read.get(invalid) ? tw('disabled:opacity-50') : tw('p-2')
        );
        def.expose.state('enabled', enabled);
        def.expose.state('invalid', invalid);
        def.expose.action(
          'change',
          def.action<[boolean, boolean], void>('change', (run, bad, on) => {
            run.set(invalid, bad);
            run.set(enabled, on);
          })
        );
        def.rule({ when: (read) => read.get(enabled), style });
        return () => null;
      },
    })
  );
  const host = new Element();
  document.body.append(host);
  await flush();
  const exposed = host.getExposes() as {
    change(invalid: boolean, enabled: boolean): unknown;
    invalid: { get(): boolean };
    enabled: { get(): boolean };
  };
  expect(() => exposed.change(true, false)).not.toThrow();
  expect(exposed.invalid.get()).toBe(true);
  expect(() => exposed.change(true, true)).toThrow(/dynamic Root style/);
  expect(exposed.enabled.get()).toBe(false);
  expect(host.getAttribute('data-pui-style') ?? '').toBe('');
  exposed.change(false, true);
  await flush();
  expect(host.getAttribute('data-pui-style')).toBe('p-2');
});

it('retains the Rule owner across view detach/remount without writing detached or disposed sinks', async () => {
  let raw = { alternate: false },
    setups = 0;
  const frames: string[][] = [];
  const proto = definePrototype({
    name: 'dynamic-root-lifetime',
    rootSurface,
    setup(def) {
      setups++;
      const props = def.props.define({ alternate: { type: 'boolean', default: false } });
      const style = def.derive('style', (read) =>
        read.get(props.alternate) ? tw('p-4') : tw('p-2')
      );
      def.rule({ when: () => true, style });
      return () => null;
    },
  });
  const session = createRuntimeSession(proto, {
    prototypeName: proto.name,
    getRawProps: () => raw,
    schedule: (task) => task(),
    commit: (_children, signal) => signal?.done(),
    onRuntimeReady(wiring) {
      wiring.attach('feedback', [
        [
          EFFECTS_CAP,
          { queueStyle: (style: StyleHandle) => frames.push([...style.tokens]), requestFlush() {} },
        ],
      ]);
    },
  });
  try {
    await session.mount();
    const count = setups;
    expect(frames.at(-1)).toEqual(['p-2']);
    await session.unmount();
    const detached = frames.length;
    raw = { alternate: true };
    session.controller.applyRawProps(raw);
    expect(frames).toHaveLength(detached);
    await session.mount();
    expect(setups).toBe(count);
    expect(frames.at(-1)).toEqual(['p-4']);
    await session.dispose();
    const disposed = frames.length;
    await flush();
    expect(frames).toHaveLength(disposed);
  } finally {
    await session.dispose();
  }
});

it('samples a changed preference before projecting any dynamic Root frame', async () => {
  let scheme = 'light';
  const frames: string[][] = [];
  const proto = definePrototype({
    name: 'dynamic-root-preference',
    rootSurface,
    setup(def) {
      const color = def.meta.preference('preference.colorScheme');
      const style = def.derive('style', (read) =>
        read.get(color) === 'dark' ? tw('p-4') : tw('p-2')
      );
      def.rule({ when: () => true, style });
      return () => null;
    },
  });
  const session = createRuntimeSession(proto, {
    prototypeName: proto.name,
    getRawProps: () => ({}),
    schedule: (task) => task(),
    commit: (_children, signal) => signal?.done(),
    onRuntimeReady(wiring) {
      wiring.attach('rule-meta', [
        [
          RULE_META_GET_CAP,
          (key: string) =>
            key === 'colorScheme' || key === 'preference.colorScheme' ? scheme : undefined,
        ],
      ]);
      wiring.attach('feedback', [
        [
          EFFECTS_CAP,
          { queueStyle: (style: StyleHandle) => frames.push([...style.tokens]), requestFlush() {} },
        ],
      ]);
    },
  });
  try {
    await session.mount();
    expect(frames.at(-1)).toEqual(['p-2']);
    frames.length = 0;
    scheme = 'dark';
    session.invokeInCallbackScope(() =>
      session.caps.getPort<RulePort<{}>>('rule')!.requestStyleReevaluation()
    );
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.every((frame) => frame.join(' ') === 'p-4')).toBe(true);
  } finally {
    await session.dispose();
  }
});
