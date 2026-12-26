import { describe, expect, it, vi } from 'vitest';
import {
  collectPrototypeIds,
  type DemoSpec,
  type DemoRuntimeApi,
  type DemoNode,
} from '../../../../apps/www/src/components/PrototypePreviewer/demo-types';
import { loadPrototypes } from '../../../../apps/www/src/components/PrototypePreviewer/prototype-modules';
import { renderDemo } from '../../../../apps/www/src/components/PrototypePreviewer/demo-renderer';
import shadcnTabsDemo from '../../../../apps/www/src/content/docs/demo_components/tabs/demo-shadcn-tabs.demo';
import newYorkTabsDemo from '../../../../apps/www/src/content/docs/demo_components/tabs/demo-shadcn-tabs-preset-new-york-v4.demo';
import baseDialogDemo from '../../../../apps/www/src/content/docs/zh-cn/demo-base-dialog.demo';
import shadcnDialogDemo from '../../../../apps/www/src/content/docs/zh-cn/demo-shadcn-dialog.demo';
import baseHoverCardDemo from '../../../../apps/www/src/content/docs/zh-cn/demo-base-hover-card.demo';
import baseDropdownDemo from '../../../../apps/www/src/content/docs/zh-cn/demo-base-dropdown-menu.demo';
import baseTextareaDemo from '../../../../apps/www/src/content/docs/zh-cn/demo-base-textarea.demo';

function styleContains(el: Element | null, token: string): boolean {
  return (el?.getAttribute('data-pui-style') ?? '').split(/\s+/).includes(token);
}

async function loadDemoPrototypes(root: DemoSpec['root']) {
  const ids = new Set<string>();
  collectPrototypeIds(root, ids);
  await loadPrototypes([...ids]);
}

async function settle() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function completeTransitions(...elements: Array<HTMLElement | null>): Promise<void> {
  for (const element of elements) {
    const exposes = (element as any)?.getExposes?.();
    const state = exposes?.transitionState?.get?.();
    if (state === 'entering' || state === 'leaving') exposes.controls.complete();
  }
  await settle();
}

describe('PrototypePreviewer demo-renderer / wc', () => {
  it('keeps the Textarea demo ref on the default WC boundary', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const session = await renderDemo({ runtime: 'wc', demo: baseTextareaDemo as DemoSpec, host });
    try {
      await settle();
      const boundary = host.querySelector('wc-base-textarea-root');
      expect(boundary?.getAttribute('data-demo-ref')).toBe('textarea');
      expect(boundary?.querySelector('textarea')?.name).toBe('protocol-notes');
    } finally {
      await session.destroy();
      host.remove();
    }
  });

  it('projects the Textarea demo classes to the native control in an Adapter slot', async () => {
    // 默认预览使用编译 WC。可替换 Shell 控件的插槽需要 Adapter 的实例订阅。
    const node = baseTextareaDemo.root.children.find(
      (child) => child.ref === 'textarea'
    ) as DemoNode;
    const ids = ['base-textarea-root', 'shadcn-input-shell-control'];
    await loadPrototypes(ids);
    const host = document.createElement('div');
    document.body.appendChild(host);
    let api!: DemoRuntimeApi;
    const session = await renderDemo({
      runtime: 'wc',
      host,
      demo: {
        type: 'demo',
        root: { kind: 'box', ref: 'slot', dynamicChildren: { prototypeIds: ids } },
        setup(context) {
          api = context.api;
        },
      },
    });
    try {
      expect(await api.setChildren!('slot', [{ key: 'editor', node }])).toBe('committed');
      await settle();
      const boundary = host.querySelector<HTMLElement>('[data-demo-ref=textarea]');
      const textarea = boundary?.querySelector('textarea') as HTMLTextAreaElement | null;

      expect(boundary).not.toBeNull();
      expect(boundary?.getAttribute('data-demo-ref')).toBe('textarea');
      expect(boundary?.getAttribute('data-pui-root')).toBe('');
      expect(boundary?.classList.contains('w-full')).toBe(false);
      expect(boundary?.classList.contains('border-2')).toBe(false);
      expect(textarea).not.toBeNull();
      expect(textarea?.getAttribute('part')).toBe('control');
      expect(textarea?.classList.contains('block')).toBe(true);
      expect(textarea?.classList.contains('w-full')).toBe(true);
      expect(textarea?.classList.contains('border-2')).toBe(true);
      expect(textarea?.classList.contains('outline-none')).toBe(true);
    } finally {
      await session.destroy();
      host.remove();
    }
  });

  it('renders the Base Dropdown demo with keyboard focus entry and portaled positioning', async () => {
    vi.useFakeTimers();
    await loadDemoPrototypes(baseDropdownDemo.root as DemoSpec['root']);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const session = await renderDemo({ runtime: 'wc', demo: baseDropdownDemo as any, host });
    await settle();

    try {
      const root = host.querySelector('wc-base-dropdown-root') as any;
      const trigger = host.querySelector('wc-base-dropdown-trigger') as HTMLElement | null;
      const content = host.querySelector('wc-base-dropdown-content') as HTMLElement | null;
      const firstItem = host.querySelector('wc-base-dropdown-item') as HTMLElement | null;
      expect(root?.getExposes().open.get()).toBe(false);

      trigger?.focus();
      trigger?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      await vi.advanceTimersByTimeAsync(0);
      await settle();

      expect(root?.getExposes().open.get()).toBe(true);
      expect(content?.parentElement).toBe(document.body);
      expect(content?.style.position).toBe('fixed');
      expect(document.activeElement).toBe(firstItem);
    } finally {
      await session.destroy();
      host.remove();
      vi.useRealTimers();
    }
  });

  it('passes Hover Card delay props through the demo renderer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    await loadPrototypes([
      'base-hover-card-root',
      'base-hover-card-trigger',
      'base-hover-card-content',
    ]);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const session = await renderDemo({ runtime: 'wc', demo: baseHoverCardDemo as any, host });
    await settle();

    try {
      const root = host.querySelector('wc-base-hover-card-root') as any;
      const trigger = host.querySelector('wc-base-hover-card-trigger') as HTMLElement | null;
      expect(root?.getExposes().open.get()).toBe(false);

      trigger?.focus();
      await vi.advanceTimersByTimeAsync(149);
      expect(root?.getExposes().open.get()).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      expect(root?.getExposes().open.get()).toBe(true);
    } finally {
      await session.destroy();
      host.remove();
      vi.useRealTimers();
    }
  });

  it.each([
    { profile: 'Rhea', demo: shadcnTabsDemo, listHeight: 'h-8', triggerRadius: 'rounded-2xl' },
    { profile: 'New York', demo: newYorkTabsDemo, listHeight: 'h-9', triggerRadius: 'rounded-md' },
  ])(
    'renders $profile shadcn tabs parts with host styles in demo wc mode',
    async ({ demo, listHeight, triggerRadius }) => {
      await loadDemoPrototypes(demo.root);

      const host = document.createElement('div');
      document.body.appendChild(host);

      const session = await renderDemo({
        runtime: 'wc',
        demo: demo as any,
        host,
      });

      await Promise.resolve();
      await Promise.resolve();

      const root = host.querySelector('wc-shadcn-tabs-root') as HTMLElement | null;
      const list = host.querySelector('wc-shadcn-tabs-list') as HTMLElement | null;
      const triggers = Array.from(host.querySelectorAll('wc-shadcn-tabs-trigger')) as HTMLElement[];
      const trigger = triggers[0] ?? null;
      const content = host.querySelector('wc-shadcn-tabs-content') as HTMLElement | null;

      expect(root).not.toBeNull();
      expect(list).not.toBeNull();
      expect(trigger).not.toBeNull();
      expect(content).not.toBeNull();
      expect(styleContains(root, 'flex')).toBe(true);
      expect(styleContains(root, 'gap-2')).toBe(true);
      expect(root?.className).toContain('w-[420px]');
      expect(styleContains(list, 'inline-flex')).toBe(true);
      expect(styleContains(list, 'w-fit')).toBe(true);
      expect(styleContains(list, listHeight)).toBe(true);
      expect(styleContains(trigger, triggerRadius)).toBe(true);
      expect(styleContains(trigger, 'flex-1')).toBe(true);
      expect(triggers[1]?.getAttribute('tabindex')).toBe('-1');
      expect(styleContains(content, 'flex-1')).toBe(true);
      expect(styleContains(content, 'outline-none')).toBe(true);

      trigger?.focus();
      trigger?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
      );
      await settle();

      expect(document.activeElement).toBe(triggers[1]);
      expect(triggers[1]?.getAttribute('aria-selected')).toBe('true');

      await session.destroy();
      host.remove();
    }
  );

  it('moves focus into the base dialog demo when opened', async () => {
    await loadPrototypes([
      'base-dialog-root',
      'base-dialog-trigger',
      'base-dialog-mask',
      'base-dialog-content',
      'base-dialog-title',
      'base-dialog-description',
      'base-dialog-close',
    ]);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const session = await renderDemo({
      runtime: 'wc',
      demo: baseDialogDemo as any,
      host,
    });

    await settle();

    const trigger = host.querySelector('wc-base-dialog-trigger') as HTMLElement | null;
    const content = host.querySelector('wc-base-dialog-content') as HTMLElement | null;
    const mask = host.querySelector('wc-base-dialog-mask') as HTMLElement | null;
    const close = host.querySelector('wc-base-dialog-close') as HTMLElement | null;

    expect(trigger).not.toBeNull();
    expect(content).not.toBeNull();
    expect(close).not.toBeNull();
    expect(content?.hasAttribute('data-pui-view-detached')).toBe(true);

    trigger?.focus();
    trigger?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();

    expect(styleContains(content, 'hidden')).toBe(false);
    expect(document.activeElement).toBe(close);

    close?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    await completeTransitions(mask, content);

    await session.destroy();
    host.remove();
  });

  it('moves focus into the shadcn dialog demo when opened', async () => {
    await loadDemoPrototypes(shadcnDialogDemo.root);

    const host = document.createElement('div');
    document.body.appendChild(host);

    const session = await renderDemo({
      runtime: 'wc',
      demo: shadcnDialogDemo as any,
      host,
    });

    await settle();

    const trigger = host.querySelector('wc-shadcn-dialog-trigger') as HTMLElement | null;
    const triggerButton = trigger?.querySelector('wc-adapter-shadcn-button') as HTMLElement | null;
    const content = host.querySelector('wc-shadcn-dialog-content') as HTMLElement | null;
    const mask = host.querySelector('wc-shadcn-dialog-mask') as HTMLElement | null;
    const close = host.querySelector('wc-shadcn-dialog-close') as HTMLElement | null;
    const closeButton = close?.querySelector('wc-adapter-shadcn-button') as HTMLElement | null;
    const closeIcon = host.querySelector('wc-shadcn-dialog-close-icon') as HTMLElement | null;

    expect(trigger).not.toBeNull();
    expect(triggerButton).not.toBeNull();
    expect(content).not.toBeNull();
    expect(close).not.toBeNull();
    expect(closeButton).not.toBeNull();
    expect(closeIcon).not.toBeNull();
    expect(content?.hasAttribute('data-pui-view-detached')).toBe(true);
    expect(trigger?.hasAttribute('data-pui-style')).toBe(false);
    expect(trigger?.tabIndex).toBe(-1);
    expect(triggerButton?.tabIndex).toBe(0);

    triggerButton?.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, button: 0, isPrimary: true })
    );
    triggerButton?.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, pointerId: 1, button: 0, isPrimary: true })
    );
    triggerButton?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await settle();

    expect(styleContains(content, 'hidden')).toBe(false);

    closeButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    await completeTransitions(mask, content);

    triggerButton?.focus();
    triggerButton?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();

    expect(styleContains(content, 'hidden')).toBe(false);
    expect(document.activeElement).toBe(closeButton);

    closeButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    await completeTransitions(mask, content);

    await session.destroy();
    host.remove();
  });
});
