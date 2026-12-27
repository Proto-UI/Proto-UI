import { expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { asFocusable, asFocusEntry, asTextControl } from '@proto.ui/hooks';
import { declareTextControl } from '@proto.ui/module-text-control';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

it.each(['programmatic', 'native', 'entry'] as const)(
  'keeps the physical text-control root eligible for %s while rejecting closed-owner observation',
  async (kind) => {
    let run: any;
    let request = false;
    let control: HTMLElement;
    const during: Array<{ connected: boolean; active: boolean; focused: boolean }> = [];
    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'declared', tag: 'textarea' },
        layout: { kind: 'explicit', targets: { 'web-components': 'inline-block' } },
      },
      name: `wc-text-root-teardown-${kind}`,
      modules: [
        declareTextControl({ content: 'plain-text', lineMode: 'multiline', engine: 'host' }),
      ],
      setup(def) {
        asTextControl();
        const target = asFocusable();
        const entry = asFocusEntry();
        entry.configure({ strategy: 'self', fallback: 'self' });
        def.expose.state('focused', target.focused);
        def.lifecycle.onCreated((value) => {
          run = value;
        });
        def.expose('view', {
          hide: () => run.lifecycle.setPresent(false),
          show: () => run.lifecycle.setPresent(true),
        });
        def.lifecycle.onUnmounted(() => {
          if (!request) return;
          request = false;
          if (kind === 'programmatic') target.focus();
          else if (kind === 'native') target.focusSelf();
          else entry.focus();
          during.push({
            connected: control.isConnected,
            active: document.activeElement === control,
            focused: target.focused.get(),
          });
        });
        return () => null;
      },
    });
    AdaptToWebComponent(proto);
    const host = document.createElement(proto.name) as any;
    document.body.append(host);
    try {
      await flush();
      control = host.querySelector('textarea');
      expect(control).toBeTruthy();
      request = true;
      host.getExposes().view.hide();
      await flush();
      expect(during).toEqual([
        { connected: true, active: kind === 'programmatic', focused: kind === 'programmatic' },
      ]);
      host.getExposes().view.show();
      await flush();
      expect(document.activeElement).toBe(host.querySelector('textarea'));
      expect(host.getExposes().focused.get()).toBe(true);
    } finally {
      host.remove();
      await flush();
    }
  }
);
