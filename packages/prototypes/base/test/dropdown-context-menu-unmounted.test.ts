import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { definePrototype } from '@proto.ui/core/authoring';
import { asContextMenuRoot } from '@proto.ui/prototypes-base/context-menu/root/proto';
import {
  asContextMenuContent,
  setupContextMenuContent,
} from '@proto.ui/prototypes-base/context-menu/content/proto';
import { asDropdownRoot } from '@proto.ui/prototypes-base/dropdown/root/proto';
import {
  asDropdownContent,
  setupDropdownContent,
} from '@proto.ui/prototypes-base/dropdown/content/proto';
import { describe, expect, it, vi } from 'vitest';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
} from '@proto.ui/module-anatomy';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import { EXPOSE_EVENT_SINK_CAP } from '@proto.ui/module-expose-event';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import { createRuntimeSession } from '@proto.ui/runtime';
import { contextMenuRoot } from '../src/context-menu';
import { CONTEXT_MENU_CONTEXT } from '../src/context-menu/authoring';
import { dropdownRoot } from '../src/dropdown';
import { DROPDOWN_CONTEXT } from '../src/dropdown/authoring';

function mountRootSession<P extends { name: string }>(
  proto: P,
  initialProps: Record<string, unknown>
) {
  const token = { id: `${proto.name}-retained` };
  let rawProps = { ...initialProps };
  let rootExposes: any = null;
  const emitted: Array<{ open: boolean; reason: string | null; focusReason: string | null }> = [];

  const session = createRuntimeSession(proto as any, {
    prototypeName: proto.name,
    getRawProps: () => rawProps,
    commit: (_children, signal) => signal?.done(),
    schedule: (fn) => fn(),
    onRuntimeReady(w) {
      w.attach('anatomy', [
        [ANATOMY_INSTANCE_TOKEN_CAP, token],
        [ANATOMY_PARENT_CAP, () => null],
        [ANATOMY_GET_PROTO_CAP, () => proto],
      ]);
      w.attach('context', [
        [CONTEXT_INSTANCE_TOKEN_CAP, token],
        [CONTEXT_PARENT_CAP, () => null],
      ]);
      w.attach('expose-state', [[EXPOSES_RECORD_SINK_CAP, (next: any) => (rootExposes = next)]]);
      w.attach('expose-event', [
        [
          EXPOSE_EVENT_SINK_CAP,
          (key: string, payload: any) => {
            if (key === 'openChange') {
              emitted.push({
                open: payload.open,
                reason: payload.reason,
                focusReason: payload.focusReason,
              });
            }
          },
        ],
      ]);
    },
  });

  const applyProps = (next: Record<string, unknown>) => {
    rawProps = { ...next };
    session.controller.applyRawProps(rawProps as any);
  };

  const readContext = <T>(key: any): T => {
    let result!: T;
    session.invokeInCallbackScope(() => {
      result = session.kernel.run.context.read(key) as T;
    });
    return result;
  };

  const invoke = <T = void>(fn: () => T): T => {
    let result!: T;
    session.invokeInCallbackScope(() => {
      result = fn();
    });
    return result;
  };

  return {
    session,
    emitted,
    applyProps,
    readContext,
    invoke,
    getExposes: () => rootExposes,
  };
}

describe('DropdownRoot and ContextMenuRoot unmounted imperative open-state guards', () => {
  it('DropdownRoot ignores unmounted openDropdown, close, and toggle without mutating state or context', async () => {
    const h = mountRootSession(dropdownRoot, { defaultOpen: false });
    try {
      await h.session.mount();
      expect(h.getExposes().open.get()).toBe(false);

      await h.session.unmount();
      h.invoke(() => h.getExposes().openDropdown('unmounted.open'));
      expect(h.getExposes().open.get()).toBe(false);
      h.invoke(() => h.getExposes().toggle('unmounted.toggle'));
      expect(h.getExposes().open.get()).toBe(false);
      expect(
        h.invoke(() =>
          h.getExposes().requestOpen({
            open: true,
            reason: 'unmounted.request',
            focusReason: 'programmatic',
          })
        )
      ).toBe(false);

      expect(h.getExposes().open.get()).toBe(false);
      expect(h.readContext<any>(DROPDOWN_CONTEXT)).toMatchObject({
        open: false,
        requestReason: '',
        requestFocusReason: '',
      });
      expect(h.emitted).toEqual([]);

      await h.session.mount();
      h.invoke(() => h.getExposes().openDropdown('remounted.open'));
      expect(h.getExposes().open.get()).toBe(true);
      expect(h.emitted).toEqual([
        { open: true, reason: 'remounted.open', focusReason: 'programmatic' },
      ]);

      await h.session.unmount();
      h.invoke(() => h.getExposes().close('unmounted.close'));
      expect(h.getExposes().open.get()).toBe(true);
      h.invoke(() => h.getExposes().toggle('unmounted.toggle.close'));
      expect(h.getExposes().open.get()).toBe(true);
      expect(h.readContext<any>(DROPDOWN_CONTEXT)).toMatchObject({
        open: true,
        requestReason: 'remounted.open',
      });
      expect(h.emitted).toHaveLength(1);

      await h.session.mount();
      h.invoke(() => h.getExposes().close('remounted.close'));
      expect(h.getExposes().open.get()).toBe(false);
      expect(h.emitted).toEqual([
        { open: true, reason: 'remounted.open', focusReason: 'programmatic' },
        { open: false, reason: 'remounted.close', focusReason: 'programmatic' },
      ]);
    } finally {
      await h.session.dispose();
    }
  });

  it('DropdownRoot ignores unmounted imperative calls in controlled mode without mutating request metadata', async () => {
    const h = mountRootSession(dropdownRoot, { open: false });
    try {
      await h.session.mount();
      await h.session.unmount();

      h.invoke(() => h.getExposes().openDropdown('unmounted.controlled.open'));
      expect(h.emitted).toEqual([]);

      await h.session.mount();
      h.applyProps({ open: false, closeOnItemCommit: false });
      expect(h.readContext<any>(DROPDOWN_CONTEXT)).toMatchObject({
        open: false,
        controlled: true,
        requestReason: '',
        requestFocusReason: '',
      });
      expect(h.emitted).toEqual([]);
    } finally {
      await h.session.dispose();
    }
  });

  it('ContextMenuRoot ignores unmounted openContextMenu, close, and toggle without mutating state or context', async () => {
    const h = mountRootSession(contextMenuRoot, { defaultOpen: false });
    try {
      await h.session.mount();
      expect(h.getExposes().open.get()).toBe(false);
      const initialPointVersion = h.readContext<any>(CONTEXT_MENU_CONTEXT).pointVersion;

      await h.session.unmount();
      h.invoke(() => h.getExposes().openContextMenu('unmounted.open'));
      expect(h.getExposes().open.get()).toBe(false);
      h.invoke(() => h.getExposes().toggle('unmounted.toggle'));
      expect(h.getExposes().open.get()).toBe(false);
      expect(
        h.invoke(() =>
          h.getExposes().requestOpen({
            open: true,
            reason: 'unmounted.request',
            focusReason: 'programmatic',
          })
        )
      ).toBe(false);

      expect(h.getExposes().open.get()).toBe(false);
      expect(h.readContext<any>(CONTEXT_MENU_CONTEXT)).toMatchObject({
        open: false,
        requestReason: '',
        requestFocusReason: '',
        pointVersion: initialPointVersion,
      });
      expect(h.emitted).toEqual([]);

      await h.session.mount();
      h.invoke(() => h.getExposes().openContextMenu('remounted.open'));
      expect(h.getExposes().open.get()).toBe(true);
      expect(h.emitted).toEqual([
        { open: true, reason: 'remounted.open', focusReason: 'programmatic' },
      ]);

      await h.session.unmount();
      h.invoke(() => h.getExposes().close('unmounted.close'));
      expect(h.getExposes().open.get()).toBe(true);
      h.invoke(() => h.getExposes().toggle('unmounted.toggle.close'));
      expect(h.getExposes().open.get()).toBe(true);
      expect(h.readContext<any>(CONTEXT_MENU_CONTEXT)).toMatchObject({
        open: true,
        requestReason: 'remounted.open',
      });
      expect(h.emitted).toHaveLength(1);

      await h.session.mount();
      h.invoke(() => h.getExposes().close('remounted.close'));
      expect(h.getExposes().open.get()).toBe(false);
      expect(h.emitted).toEqual([
        { open: true, reason: 'remounted.open', focusReason: 'programmatic' },
        { open: false, reason: 'remounted.close', focusReason: 'programmatic' },
      ]);
    } finally {
      await h.session.dispose();
    }
  });

  it('ContextMenuRoot ignores unmounted imperative calls in controlled mode without mutating request metadata', async () => {
    const h = mountRootSession(contextMenuRoot, { open: false });
    try {
      await h.session.mount();
      expect(
        h.invoke(() =>
          h.getExposes().requestOpen({
            open: true,
            reason: 'context.menu',
            focusReason: 'pointer',
            x: 50,
            y: 60,
          })
        )
      ).toBe(true);
      const versionBeforeUnmount = h.readContext<any>(CONTEXT_MENU_CONTEXT).pointVersion;
      expect(h.emitted).toEqual([{ open: true, reason: 'context.menu', focusReason: 'pointer' }]);

      await h.session.unmount();
      h.invoke(() => h.getExposes().openContextMenu('unmounted.controlled.open'));
      h.invoke(() => h.getExposes().close('unmounted.controlled.close'));
      expect(h.emitted).toHaveLength(1);

      await h.session.mount();
      h.applyProps({ open: false, closeOnItemCommit: false });
      expect(h.readContext<any>(CONTEXT_MENU_CONTEXT)).toMatchObject({
        open: false,
        controlled: true,
        requestReason: 'context.menu',
        requestFocusReason: 'pointer',
        pointVersion: versionBeforeUnmount,
      });
      expect(h.emitted).toHaveLength(1);
    } finally {
      await h.session.dispose();
    }
  });
});

it.each([
  ['context', asContextMenuRoot, asContextMenuContent],
  ['dropdown', asDropdownRoot, asDropdownContent],
] as const)(
  'lets an authored %s menu skin read its owner and content state',
  async (name, rootHook, contentHook) => {
    const owner = definePrototype({
      name: `test-${name}-menu-owner-skin`,
      setup(def) {
        const { open, collectionCount } = rootHook();
        def.expose.state(
          'skinOpen',
          def.derive('skinOpen', (read) => read.get(open))
        );
        def.expose.state(
          'skinCount',
          def.derive('skinCount', (read) => read.get(collectionCount))
        );
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });
    const panel = definePrototype({
      name: `test-${name}-menu-panel-skin`,
      setup(def) {
        const { open } = contentHook();
        def.expose.state(
          'skinOpen',
          def.derive('skinOpen', (read) => read.get(open))
        );
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });
    AdaptToWebComponent(owner);
    AdaptToWebComponent(panel);
    type ElementWithState = HTMLElement & {
      getExposes(): { skinOpen: { get(): boolean }; skinCount?: { get(): number } };
    };
    const root = document.createElement(owner.name) as ElementWithState;
    const content = document.createElement(panel.name) as ElementWithState;
    root.append(content);
    document.body.append(root);
    try {
      for (const open of [false, true, false]) {
        setElementProps(root, { open });
        await vi.waitFor(() => {
          expect(root.getExposes().skinOpen.get()).toBe(open);
          expect(content.getExposes().skinOpen.get()).toBe(open);
        });
      }
      expect(root.getExposes().skinCount?.get()).toBe(0);
    } finally {
      root.remove();
    }
  }
);

it.each([
  ['context', asContextMenuRoot, setupContextMenuContent, 100],
  ['dropdown', asDropdownRoot, setupDropdownContent, 0],
] as const)(
  'uses the authored %s panel timing while allowing an instance to override appear',
  async (name, ownerHook, setupContent, leave) => {
    const owner = definePrototype({
      name: `test-${name}-timed-menu-owner`,
      setup() {
        ownerHook();
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });
    const panel = definePrototype({
      name: `test-${name}-timed-menu-panel`,
      setup(def) {
        const panel = setupContent(def, { enterDuration: 150, leaveDuration: leave, appear: true });
        return (r) => r.el('div', {}, [r.get(panel.side), r.slot()]);
      },
    });
    AdaptToWebComponent(owner);
    AdaptToWebComponent(panel);
    type Panel = HTMLElement & { getExposes(): { transitionState: { get(): string } } };
    vi.useFakeTimers();
    const root = document.createElement(owner.name);
    const content = document.createElement(panel.name) as Panel;
    const control = document.createElement(owner.name);
    const noAppear = document.createElement(panel.name) as Panel;
    setElementProps(root, { open: true });
    setElementProps(control, { open: true });
    setElementProps(noAppear, { appear: false, side: 'left' });
    root.append(content);
    control.append(noAppear);
    document.body.append(root, control);
    try {
      await vi.advanceTimersByTimeAsync(0);
      expect(noAppear.getExposes().transitionState.get()).toBe('entered');
      expect(content.textContent).toContain('bottom');
      expect(noAppear.textContent).toContain('left');
      setElementProps(noAppear, { appear: false, side: 'right' });
      await vi.advanceTimersByTimeAsync(0);
      expect(noAppear.textContent).toContain('right');
      expect(content.textContent).toContain('bottom');
      expect(content.getExposes().transitionState.get()).toBe('entering');
      await vi.advanceTimersByTimeAsync(149);
      expect(content.getExposes().transitionState.get()).toBe('entering');
      await vi.advanceTimersByTimeAsync(1);
      expect(content.getExposes().transitionState.get()).toBe('entered');
      setElementProps(root, { open: false });
      await Promise.resolve();
      expect(content.getExposes().transitionState.get()).toBe('leaving');
      if (leave) {
        await vi.advanceTimersByTimeAsync(leave - 1);
        expect(content.getExposes().transitionState.get()).toBe('leaving');
        await vi.advanceTimersByTimeAsync(1);
      } else {
        await vi.advanceTimersByTimeAsync(0);
      }
      expect(content.getExposes().transitionState.get()).toBe('closed');
    } finally {
      root.remove();
      control.remove();
      vi.useRealTimers();
    }
  }
);
