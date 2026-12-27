import { describe, expect, it, vi } from 'vitest';
import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { asPrototypeRef, createAnatomyFamily, definePrototype, tw } from '@proto.ui/core';
import { definePrototype as defineAuthored } from '@proto.ui/core/authoring';
import { asOverlay } from '@proto.ui/hooks';
import { asTransition } from '../../../prototypes/base/src/tools';
import { createReactAdapter } from '../src';
import { renderTemplateToReact } from '../src/template';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const settle = async (action: () => void) =>
  act(async () => {
    action();
    await new Promise((r) => setTimeout(r, 0));
  });

describe('React authored children', () => {
  const counter = defineAuthored({
    rootSurface: {
      resolution: { kind: 'host' },
      layout: { kind: 'explicit', targets: { react: 'block' } },
    },
    name: 'react-keyed-counter',
    setup(def) {
      const { label } = def.props.define({ label: { type: 'string' } });
      const count = def.state.define<number>('count', { initialize: () => 0 });
      def.event.on(
        'press.commit',
        def.action('increment', (run) => {
          run.set(count, run.get(count) + 1);
        })
      );
      return (r) => r.el('button', {}, [`${r.get(label)} ${r.get(count)}`]);
    },
  });

  it('moves state with numeric and string keys and resets only the replaced child', async () => {
    const list = defineAuthored({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'react-keyed-list',
      setup(def) {
        const { reverse, replace } = def.props.define({
          reverse: { type: 'boolean', default: false },
          replace: { type: 'boolean', default: false },
        });
        return (r) => {
          const numeric = r.child(counter, {
            key: r.get(replace) ? 2 : 1,
            props: { label: 'number' },
          });
          const text = r.child(counter, { key: '1', props: { label: 'string' } });
          return r.el('div', {}, r.get(reverse) ? [text, numeric] : [numeric, text]);
        };
      },
    });
    const List = createReactAdapter(React)(list);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const render = (reverse: boolean, replace: boolean) =>
      settle(() => root.render(React.createElement(List, { reverse, replace })));
    try {
      await render(false, false);
      const [numeric, text] = container.querySelectorAll('button');
      await settle(() => numeric.click());
      expect(container.textContent).toBe('number 1string 0');

      await render(true, false);
      expect(container.textContent).toBe('string 0number 1');
      expect(container.querySelectorAll('button')[1]).toBe(numeric);
      await settle(() => text.click());
      await render(true, true);
      expect(container.textContent).toBe('string 1number 0');
      expect(container.querySelector('button')).toBe(text);
      expect(numeric.isConnected).toBe(false);
    } finally {
      await settle(() => root.unmount());
      container.remove();
    }
  });

  it('keeps child schema fields separate from React identity, refs, slots and styles', async () => {
    const child = defineAuthored({
      name: 'react-child-fields',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup(def) {
        const fields = def.props.define({
          key: { type: 'string' },
          ref: { type: 'string' },
          children: { type: 'string' },
          className: { type: 'string' },
          style: { type: 'string' },
        });
        return (r) =>
          r.el('output', {}, [
            r.get(fields.key),
            r.get(fields.ref),
            r.get(fields.children),
            r.get(fields.className),
            r.get(fields.style),
            r.slot(),
          ]);
      },
    });
    const parent = defineAuthored({
      name: 'react-child-invocation',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup(def) {
        const { label } = def.props.define({ label: { type: 'string' } });
        return (r) =>
          r.child(child, {
            key: 'stable',
            props: {
              key: r.get(label),
              ref: 'B',
              children: 'C',
              className: 'portable',
              style: 'color: red',
            },
          });
      },
    });
    const Parent = createReactAdapter(React)(parent);
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const render = (label: string) =>
      settle(() => root.render(React.createElement(Parent, { label, className: 'external' })));
    try {
      await render('A');
      const output = host.querySelector('output')!;
      expect(output.textContent).toBe('ABCportablecolor: red');
      expect(output.parentElement!.classList.contains('portable')).toBe(false);
      expect(output.parentElement!.style.color).toBe('');
      expect(host.firstElementChild!.classList.contains('external')).toBe(true);
      await render('D');
      expect(host.querySelector('output')).toBe(output);
      expect(output.textContent).toBe('DBCportablecolor: red');
    } finally {
      await settle(() => root.unmount());
      host.remove();
    }
  });

  it('isolates inherited host options across adaptations and keeps root props and tags local', async () => {
    const mounted = vi.fn();
    let scheduledBy: string | undefined;
    const leaf = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'neutral' },
      },
      name: 'react-options-leaf',
      setup(def) {
        def.props.define({ label: { type: 'string' } });
        def.lifecycle.onMounted((run) => {
          mounted(run.props.get().label, run.meta?.get('theme'), scheduledBy);
        });
        return (r) => r.el('span', 'leaf');
      },
    });
    const branch = defineAuthored({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'neutral' },
      },
      name: 'react-options-branch',
      setup() {
        return (r) => r.child(leaf, { key: 'leaf', props: { label: 'child' } });
      },
    });
    const parent = defineAuthored({
      rootSurface: {
        resolution: { kind: 'declared', tag: 'section' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'react-options-parent',
      setup() {
        return (r) => r.child(branch, { key: 'branch', props: {} });
      },
    });
    const adapt = createReactAdapter(React);
    const mounts: string[] = [];
    const configure = (theme: string) =>
      adapt(parent, {
        rootTag: 'section',
        getProps: () => ({}),
        getMeta: (key) => (key === 'theme' ? theme : undefined),
        schedule(task) {
          scheduledBy = theme;
          try {
            task();
          } finally {
            scheduledBy = undefined;
          }
        },
        diagnostics: {
          onLifecycleEvent(event) {
            if (event.type === 'mount.mounted') mounts.push(theme);
          },
        },
      });
    const Light = configure('light');
    const Dark = configure('dark');
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await settle(() =>
        root.render(
          React.createElement(
            React.Fragment,
            null,
            React.createElement(Light),
            React.createElement(Dark)
          )
        )
      );
      expect(container.querySelectorAll('section > div > div > span')).toHaveLength(2);
      expect(mounted).toHaveBeenCalledWith('child', 'light', 'light');
      expect(mounted).toHaveBeenCalledWith('child', 'dark', 'dark');
      expect(mounts.sort()).toEqual(['dark', 'dark', 'dark', 'light', 'light', 'light']);
    } finally {
      await settle(() => root.unmount());
      container.remove();
    }
  });

  it('passes flat props to a standalone template consumer', () => {
    const type = {
      ...asPrototypeRef(counter),
      invocation: { key: 1, props: { label: 'standalone' } },
    };
    const element = renderTemplateToReact(
      React,
      { type },
      { authoredChild: createReactAdapter(React) }
    );
    expect(element.key).toBe('number:1');
    expect(element.props).toEqual({ label: 'standalone' });
  });

  it('rejects an object key before any user-defined coercion', () => {
    const coerce = vi.fn(() => '1');
    const type = {
      ...asPrototypeRef(counter),
      invocation: { key: { [Symbol.toPrimitive]: coerce }, props: { label: 'invalid' } },
    };
    expect(() =>
      renderTemplateToReact(React, { type }, { authoredChild: createReactAdapter(React) })
    ).toThrow(/child key must be a string or number/);
    expect(coerce).not.toHaveBeenCalled();
  });
});

describe('React template keyed decoration targets', () => {
  it('does not hijack consumer span or leak inert/data-pui-style when decoration unmounts alongside slot', async () => {
    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'react-keyed-decoration-overlay',
      setup(def) {
        const transition = asTransition();
        transition.configure({ enterDuration: 0, leaveDuration: 0 });
        const overlay = asOverlay();
        overlay.configure({
          defaultOpen: true,
          portal: false,
          entry: 'manual',
          restore: 'none',
        });
        overlay.bindPresence({
          enter: () => transition.controls.enter(),
          leave: () => transition.controls.leave(),
          present: transition.isPresent,
        });
        const leaf = def.feedback.style.declareDecoration();
        def.feedback.style.to(leaf).use(tw('bg-black opacity-50'));
        def.expose('actions', {
          close: () => overlay.close(),
        });
        return (r) => [r.decoration(leaf), r.slot()];
      },
    });

    const Component = createReactAdapter(React)(proto, { autoUpdateOnPropsChange: false });
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const overlayRef = React.createRef<any>();
    const warnSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      await settle(() =>
        root.render(
          React.createElement(
            Component,
            { ref: overlayRef } as any,
            React.createElement(
              'span',
              { 'data-consumer': '1' },
              React.createElement('input', { defaultValue: 'keep' })
            )
          )
        )
      );

      const decBefore = container.querySelector('[data-pui-owned-decoration]') as HTMLSpanElement;
      const consumerBefore = container.querySelector('[data-consumer="1"]') as HTMLSpanElement;
      const inputBefore = consumerBefore.querySelector('input') as HTMLInputElement;
      expect(decBefore).not.toBeNull();
      expect(consumerBefore).not.toBeNull();
      expect(decBefore.hasAttribute('inert')).toBe(true);
      expect(decBefore.getAttribute('data-pui-style')).toContain('bg-black');

      inputBefore.value = 'user-edited';

      await settle(() => overlayRef.current.getExposes().actions.close());

      const consumerAfter = container.querySelector('[data-consumer="1"]') as HTMLSpanElement;
      const inputAfter = consumerAfter.querySelector('input') as HTMLInputElement;
      expect(container.querySelector('[data-pui-owned-decoration]')).toBeNull();
      expect(consumerAfter).toBe(consumerBefore);
      expect(consumerAfter).not.toBe(decBefore);
      expect(consumerAfter.hasAttribute('inert')).toBe(false);
      expect(consumerAfter.getAttribute('data-pui-style')).toBeNull();
      expect(inputAfter).toBe(inputBefore);
      expect(inputAfter.value).toBe('user-edited');
      expect(warnSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('unique "key" prop'),
        expect.anything()
      );
    } finally {
      warnSpy.mockRestore();
      await settle(() => root.unmount());
      container.remove();
    }
  });
});
