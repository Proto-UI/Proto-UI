import { afterEach, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { definePrototype as author, type StateHandle } from '@proto.ui/core/authoring';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  asDialogContent,
  asDialogMask,
  asDialogRoot,
  DIALOG_CONTEXT,
  type DialogContextValue,
} from '../src/dialog';
import { asDrawerMask, asDrawerRoot, DRAWER_CONTEXT } from '../src/drawer';
import { dialogOwner } from '../src/dialog/shared';
import { drawerOwner } from '../src/drawer/shared';

const initial: DialogContextValue = {
  rootId: 'local',
  open: false,
  openFocusReason: null,
  returnFocusReason: null,
  controlled: false,
  disabled: false,
  alert: false,
  a11yLabel: 'Settings',
  requestedOpen: false,
  requestReason: null,
  requestFocusReason: null,
  requestVersion: 0,
};
const flush = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve();
};
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

for (const part of ['content', 'mask'] as const) {
  it(`Dialog ${part} 跟踪同实例上的 Context 变更`, async () => {
    const name = `test-local-dialog-${part}`;
    AdaptToWebComponent(
      definePrototype<{ expanded?: boolean }>({
        name,
        setup(def) {
          def.context.provide(DIALOG_CONTEXT, { ...initial, open: part === 'content' });
          def.props.define({ expanded: { type: 'boolean', empty: 'fallback' } });
          def.props.watch(['expanded'], (run, props) => {
            run.context.update(DIALOG_CONTEXT, {
              ...initial,
              open: part === 'content' || !!props.expanded,
              alert: !!props.expanded,
              a11yLabel: props.expanded ? 'Confirm' : 'Settings',
            });
          });
          if (part === 'content') asDialogContent();
          else asDialogMask();
        },
      })
    );
    const element = document.createElement(name) as HTMLElement & {
      getExposes(): { isPresent: { get(): boolean } };
    };
    const update = async (expanded: boolean) => {
      setElementProps(element, { expanded, enterDuration: 0, leaveDuration: 0 });
      if (!element.isConnected) document.body.append(element);
      await flush();
      if (part === 'content') {
        expect(element.id).toBe('local-content');
        expect(element.getAttribute('role')).toBe(expanded ? 'alertdialog' : 'dialog');
        expect(element.getAttribute('aria-label')).toBe(expanded ? 'Confirm' : 'Settings');
      } else {
        await expect.poll(() => element.getExposes().isPresent.get()).toBe(expanded);
      }
    };
    await update(false);
    await update(true);
    await update(false);
  });
}

it('Dialog Content 优先跟踪本地 provider，Escape 不关闭外层 Root', async () => {
  const rootName = 'test-dialog-outer-owner';
  const contentName = 'test-dialog-local-owner';
  AdaptToWebComponent(
    definePrototype({
      name: rootName,
      setup() {
        asDialogRoot();
        return (r) => r.slot();
      },
    })
  );
  AdaptToWebComponent(
    definePrototype<{ expanded?: boolean }>({
      name: contentName,
      setup(def) {
        def.context.provide(DIALOG_CONTEXT, initial);
        def.props.define({ expanded: { type: 'boolean', empty: 'fallback' } });
        def.props.watch(['expanded'], (run, props) => {
          run.context.update(DIALOG_CONTEXT, { ...initial, open: !!props.expanded });
        });
        asDialogContent();
      },
    })
  );
  const outer = document.createElement(rootName) as HTMLElement & {
    getExposes(): { open: { get(): boolean }; toggle(): void };
  };
  const inner = document.createElement(contentName) as HTMLElement & {
    getExposes(): { open: { get(): boolean }; isPresent: { get(): boolean } };
  };
  const setLocal = (expanded: boolean) =>
    setElementProps(inner, { expanded, enterDuration: 0, leaveDuration: 0 });
  setLocal(false);
  outer.append(inner);
  document.body.append(outer);
  await flush();
  outer.getExposes().toggle();
  await flush();
  expect(inner.getExposes().open.get()).toBe(false);
  setLocal(true);
  await expect.poll(() => inner.getExposes().isPresent.get()).toBe(true);
  expect(inner.id).toBe('local-content');
  outer.getExposes().toggle();
  await flush();
  expect(inner.getExposes().open.get()).toBe(true);
  outer.getExposes().toggle();
  await flush();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await expect.poll(() => inner.getExposes().isPresent.get()).toBe(false);
  expect(inner.getExposes().open.get()).toBe(false);
  expect(outer.getExposes().open.get()).toBe(true);
});

for (const family of ['dialog', 'drawer'] as const) {
  it.each(['close', 'toggle'] as const)(
    `${family} 在 Context 订阅者同步调用 %s 时按请求顺序发布 openChange`,
    async (method) => {
      const name = `test-reentrant-${family}-${method}`;
      const root = () => element.getExposes();
      let lastOpen: boolean | undefined;
      AdaptToWebComponent(
        definePrototype({
          name,
          setup(def) {
            const onOpen = (_run: unknown, owner: DialogContextValue) => {
              lastOpen = owner.open;
              if (owner.open && owner.requestVersion === 1) root()[method]('nested');
            };
            if (family === 'dialog') {
              asDialogRoot();
              def.context.subscribe(DIALOG_CONTEXT, onOpen);
            } else {
              asDrawerRoot();
              def.context.subscribe(DRAWER_CONTEXT, onOpen);
            }
          },
        })
      );
      const element = document.createElement(name) as HTMLElement & {
        getExposes(): {
          open: { get(): boolean };
          toggle(reason: string): void;
          close(reason: string): void;
        };
      };
      const events: boolean[] = [];
      element.addEventListener('openChange', (event) =>
        events.push((event as CustomEvent).detail.open)
      );
      document.body.append(element);
      await flush();
      root().toggle('outer');
      expect(events).toEqual([true, false]);
      expect(root().open.get()).toBe(false);
      expect(lastOpen).toBe(false);
    }
  );

  it(`${family} Mask 原生组合交付可读取的 open 句柄`, async () => {
    const name = `test-authored-${family}-mask`;
    AdaptToWebComponent(
      author({
        name,
        setup(def) {
          const { expanded } = def.props.define({
            expanded: { type: 'boolean', default: false, empty: 'fallback' },
          });
          if (family === 'dialog') {
            def.context.provide(dialogOwner, (read) => ({ ...initial, open: read.get(expanded) }));
          } else {
            def.context.provide(drawerOwner, (read) => ({
              ...initial,
              open: read.get(expanded),
              contentAdmitted: true,
            }));
          }
          const mask = family === 'dialog' ? asDialogMask() : asDrawerMask();
          def.expose.state('maskOpen', mask.stateHandles.open as unknown as StateHandle<boolean>);
          return (r) => r.slot();
        },
      })
    );
    const mask = document.createElement(name) as HTMLElement & {
      getExposes(): { maskOpen: { get(): boolean } };
    };
    document.body.append(mask);
    await flush();
    expect(mask.getExposes().maskOpen.get()).toBe(false);
    setElementProps(mask, { expanded: true });
    await flush();
    expect(mask.getExposes().maskOpen.get()).toBe(true);
  });
}
