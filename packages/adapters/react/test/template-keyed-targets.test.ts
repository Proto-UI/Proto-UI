import { describe, expect, it, vi } from 'vitest';
import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createAnatomyFamily, definePrototype, tw } from '@proto.ui/core';
import { asOverlay } from '@proto.ui/hooks';
import { asTransition } from '../../../prototypes/base/src/tools';
import { MaterialPaintReservationRegistry } from '../../../modules/feedback/src/material/paint-reservation';
import { createReactAdapter } from '../src';
import { renderTemplateToReact } from '../src/template';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const settle = async (action: () => void) =>
  act(async () => {
    action();
    await new Promise((r) => setTimeout(r, 0));
  });

function makeReservationRegistry(targets: Record<string, HTMLElement>) {
  const family = createAnatomyFamily('react-keyed-reservation', {
    roles: {
      root: { cardinality: { min: 1, max: 1 } },
      ...Object.fromEntries(
        Object.keys(targets).map((role) => [role, { cardinality: { min: 0, max: 1 } }])
      ),
    },
    relations: Object.keys(targets).map((role) => ({
      kind: 'contains' as const,
      parent: 'root',
      child: role,
    })),
  });
  const self = {};
  const partEntries = Object.entries(targets).map(([role, el]) => ({ role, el }));
  const targetListeners: (() => void)[] = [];
  const anatomy = {
    resolveSelfInstance: () => self,
    resolveSelfRole: () => 'root',
    parts: () => partEntries,
    isCurrentPart: () => true,
    resolveAncestorInstance: () => self,
    resolvePartTarget: (part: { el: HTMLElement }) => part.el,
    subscribeOrder: () => () => {},
    subscribeTargets: (_family: unknown, cb: () => void) => {
      targetListeners.push(cb);
      return () => {
        const idx = targetListeners.indexOf(cb);
        if (idx >= 0) targetListeners.splice(idx, 1);
      };
    },
  };
  const registry = new MaterialPaintReservationRegistry(() => anatomy as any);
  return {
    family,
    registry,
    notifyTargets: () => {
      for (const cb of [...targetListeners]) cb();
    },
  };
}

describe('React template keyed paint-reservation and decoration targets', () => {
  it('tears down paint-reservation binding and inline styles when replaced by an ordinary div', async () => {
    const container = document.createElement('div');
    const physicalTarget = document.createElement('div');
    document.body.append(container, physicalTarget);
    const root = createRoot(container);

    const { family, registry, notifyTargets } = makeReservationRegistry({ target: physicalTarget });
    const res = registry.declare({ family, targetRole: 'target' });
    registry.setActive(true);

    const paintRefs = new Map<object, (el: HTMLElement | null) => void>();
    const renderApp = (reserved: boolean) => {
      const tree = reserved
        ? { type: { kind: 'paint-reservation', target: res }, children: ['inside'] }
        : { type: 'div', children: ['plain'] };
      return React.createElement(
        'section',
        {},
        renderTemplateToReact(React, tree as any, { paintRefs })
      );
    };

    try {
      await settle(() => root.render(renderApp(true)));
      const firstDiv = container.querySelector('[data-pui-material-reservation]') as HTMLDivElement;
      expect(firstDiv).not.toBeNull();
      expect(firstDiv.style.boxSizing).toBe('content-box');

      await settle(() => root.render(renderApp(false)));
      expect(container.querySelector('[data-pui-material-reservation]')).toBeNull();
      const plainDiv = container.querySelector('section > div') as HTMLDivElement;
      expect(plainDiv).not.toBeNull();
      expect(plainDiv).not.toBe(firstDiv);
      expect(plainDiv.style.boxSizing).toBe('');
      expect(firstDiv.style.boxSizing).toBe('');

      registry.refresh();
      notifyTargets();
      expect(firstDiv.style.boxSizing).toBe('');
      expect(plainDiv.style.boxSizing).toBe('');
    } finally {
      await settle(() => root.unmount());
      registry.dispose();
      container.remove();
      physicalTarget.remove();
    }
  });

  it('does not hijack consumer span or leak inert/data-pui-style when decoration unmounts alongside slot', async () => {
    const proto = definePrototype({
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
