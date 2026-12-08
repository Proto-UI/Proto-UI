import { afterEach, describe, expect, it } from 'vitest';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { createAnatomyFamily, definePrototype, tw } from '@proto.ui/core';
import { asOverlay } from '@proto.ui/hooks';
import { isWebPortalMaterialSuspended, registerWebPortalDestination } from '@proto.ui/adapter-base';
import { createReactAdapter } from '../src';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const settle = async () => {
  await React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

afterEach(() => {
  document.body.replaceChildren();
});

describe('adapter-react: iframe global events, stable paint-reservation ref, and portal rollback', () => {
  it('routes global key.down to ownerDocument.defaultView inside a same-origin iframe', async () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const doc = frame.contentDocument!;
    const win = frame.contentWindow!;
    const container = doc.createElement('div');
    doc.body.append(container);

    const keys: string[] = [];
    const Comp = createReactAdapter({ ...React, createPortal })(
      definePrototype({
        name: 'react-iframe-global-key',
        setup(def) {
          def.event.onGlobal('key.down', (_run, ev: any) => {
            keys.push(ev?.key ?? 'unknown');
          });
          return (r) => r.el('div', {}, ['inside-iframe']);
        },
      })
    );

    const root = createRoot(container);
    try {
      await React.act(async () => {
        root.render(React.createElement(Comp));
      });
      await settle();

      const FrameKeyboardEvent = (win as unknown as typeof globalThis).KeyboardEvent;
      win.dispatchEvent(new FrameKeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle();
      expect(keys).toEqual(['Escape']);
    } finally {
      await React.act(async () => {
        root.unmount();
      });
      frame.remove();
    }
  });

  it('retains paint-reservation ref identity across unrelated parent re-renders', async () => {
    const family = createAnatomyFamily('react-paint-ref-stable', {
      roles: {
        root: { cardinality: { min: 1, max: 1 } },
        target: { cardinality: { min: 1, max: 1 } },
      },
      relations: [{ kind: 'contains', parent: 'root', child: 'target' }],
    });
    let reservedHandle: any;
    const Owner = createReactAdapter({ ...React, createPortal })(
      definePrototype({
        name: 'react-paint-ref-owner',
        setup(def) {
          def.anatomy.claim(family, { role: 'root' });
          def.feedback.style.use(tw('block'));
          reservedHandle = def.feedback.material.reserve({ family, targetRole: 'target' });
          return (r) => r.paintReservation(reservedHandle, r.slot());
        },
      })
    );
    const Target = createReactAdapter({ ...React, createPortal })(
      definePrototype({
        name: 'react-paint-ref-target',
        setup(def) {
          def.anatomy.claim(family, { role: 'target' });
          def.feedback.style.use(tw('block w-full'));
          return (r) => r.slot();
        },
      })
    );

    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      const renderApp = (tick: number) =>
        React.createElement(
          Owner as any,
          { 'data-tick': String(tick) },
          React.createElement(Target as any, null, `tick-${tick}`)
        );

      await React.act(async () => {
        root.render(renderApp(1));
      });
      await settle();

      const wrapper = host.querySelector('[data-pui-material-reservation]') as HTMLElement;
      expect(wrapper).not.toBeNull();
      // Stamp an inline marker via the reservation slot to confirm React never
      // detached/re-attached the reservation lease (which clears style.paddingTop).
      wrapper.style.paddingTop = '12px';

      await React.act(async () => {
        root.render(renderApp(2));
      });
      await settle();

      expect(host.querySelector('[data-pui-material-reservation]')).toBe(wrapper);
      expect(wrapper.style.paddingTop).toBe('12px');
    } finally {
      await React.act(async () => {
        root.unmount();
      });
    }
  });

  it('clears portalProjectionRef when destination.appendChild synchronously detaches the portal mount', async () => {
    const scene = document.createElement('section');
    const home = document.createElement('div');
    const destination = document.createElement('div');
    scene.append(home, destination);
    document.body.append(scene);
    const releaseDest = registerWebPortalDestination(scene, destination);

    let interceptOnce = true;
    const origAppendChild = destination.appendChild.bind(destination);
    destination.appendChild = ((node: Node) => {
      const appended = origAppendChild(node);
      if (interceptOnce) {
        interceptOnce = false;
        // Synchronously detach during appendChild to trigger rollback.
        destination.removeChild(node);
      }
      return appended;
    }) as typeof destination.appendChild;

    const Content = createReactAdapter({ ...React, createPortal })(
      definePrototype({
        name: 'react-portal-rollback-reproject',
        setup(def) {
          const overlay = asOverlay();
          overlay.configure({ defaultOpen: true, portal: true, entry: 'manual', restore: 'none' });
          return (r) => r.el('div', {}, ['portal-body']);
        },
      })
    );

    const root = createRoot(home);
    try {
      await React.act(async () => {
        root.render(React.createElement(Content as any, { 'data-step': '1' }));
      });
      await settle();

      // A subsequent re-render must cleanly re-project into destination without
      // staying stuck on the rolled-back material epoch.
      await React.act(async () => {
        root.render(React.createElement(Content as any, { 'data-step': '2' }));
      });
      await settle();

      const mount = destination.querySelector('[data-pui-portal-mount]') as HTMLElement | null;
      expect(mount).not.toBeNull();
      const host = mount!.firstElementChild as HTMLElement;
      expect(host).not.toBeNull();
      expect(isWebPortalMaterialSuspended(host)).toBe(false);
    } finally {
      releaseDest();
      await React.act(async () => {
        root.unmount();
      });
    }
  });
});
