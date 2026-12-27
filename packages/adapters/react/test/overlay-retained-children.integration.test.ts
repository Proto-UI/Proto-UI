import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { asOverlay } from '@proto.ui/hooks';
import { asTransition } from '../../../prototypes/base/src/tools';
import { PUI_VIEW_DETACHED_ATTR, PUI_VIEW_PENDING_ATTR } from '@proto.ui/adapter-base';
import { createReactAdapter } from '../src';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('adapter-react: retained presence-bound overlay children', () => {
  it('does not unmount and remount non-portaled retained overlay children on first open', async () => {
    const overlayProto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { react: 'block' } },
      },
      name: 'react-non-portaled-retained-overlay',
      setup(def) {
        const overlay = asOverlay();
        overlay.configure({
          defaultOpen: false,
          portal: false,
          entry: 'manual',
          restore: 'none',
        });
        const transition = asTransition();
        transition.configure({ enterDuration: 0, leaveDuration: 0 });
        overlay.bindPresence({
          enter: () => transition.controls.enter(),
          leave: () => transition.controls.leave(),
          present: transition.isPresent,
        });
        def.expose('actions', {
          open: () => overlay.openOverlay(),
          close: () => overlay.close(),
          isOpen: () => overlay.isOpen(),
        });
        return (r) => r.slot();
      },
    });

    const Overlay = createReactAdapter(React)(overlayProto);
    const counts = { mounted: 0, unmounted: 0 };
    const nodes: HTMLElement[] = [];

    function Child() {
      const ref = React.useRef<HTMLButtonElement | null>(null);
      React.useLayoutEffect(() => {
        counts.mounted += 1;
        if (ref.current) nodes.push(ref.current);
        return () => {
          counts.unmounted += 1;
        };
      }, []);
      return React.createElement('button', { ref, type: 'button' }, 'Retained child');
    }

    const overlayRef = React.createRef<any>();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);

    const settle = async () => {
      await act(async () => {
        await Promise.resolve();
      });
    };

    try {
      await act(async () => {
        root.render(
          React.createElement(Overlay, { ref: overlayRef }, React.createElement(Child, null))
        );
      });
      await settle();

      expect(counts).toEqual({ mounted: 1, unmounted: 0 });
      expect(nodes).toHaveLength(1);
      const initialNode = nodes[0];
      expect(initialNode.closest(`[${PUI_VIEW_DETACHED_ATTR}]`)).not.toBeNull();

      await act(async () => {
        overlayRef.current.getExposes().actions.open();
      });
      await settle();

      expect(overlayRef.current.getExposes().actions.isOpen()).toBe(true);
      expect(counts).toEqual({ mounted: 1, unmounted: 0 });
      expect(nodes).toEqual([initialNode]);
      expect(initialNode.isConnected).toBe(true);
      expect(initialNode.closest(`[${PUI_VIEW_DETACHED_ATTR}]`)).toBeNull();
      expect(initialNode.closest(`[${PUI_VIEW_PENDING_ATTR}]`)).toBeNull();

      await act(async () => {
        overlayRef.current.getExposes().actions.close();
      });
      await settle();
      await act(async () => {
        overlayRef.current.getExposes().actions.open();
      });
      await settle();

      expect(counts).toEqual({ mounted: 1, unmounted: 0 });
      expect(nodes).toEqual([initialNode]);
      expect(initialNode.closest(`[${PUI_VIEW_DETACHED_ATTR}]`)).toBeNull();
      expect(initialNode.closest(`[${PUI_VIEW_PENDING_ATTR}]`)).toBeNull();
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
    expect(counts.unmounted).toBe(1);
  });
});
